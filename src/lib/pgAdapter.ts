/**
 * ตัวเชื่อมต่อ PostgreSQL ผ่าน TCP (`pg` Pool) แบบ tagged-template
 * รองรับ:
 * - tagged template: `await sql\`select * from t where id = ${id}\`` (และ `sql.unsafe(...)`)
 * - parameterized query: `await sql.query('select ... where id = $1', [id])`
 * - non-interactive transaction: `await sql.transaction([sql\`...\`, sql.query(...)])` และแบบ callback
 *   (แต่ละคำสั่งเป็น lazy promise จะยังไม่รันจนกว่าจะถูก await หรือส่งเข้า `sql.transaction`)
 * - ลองใหม่เมื่อการเชื่อมต่อหลุดชั่วคราวตามกติกาใน `dbRetry.ts` (คำสั่งเขียนลองใหม่เฉพาะตอนต่อไม่ติดตั้งแต่ต้น)
 */
import { Pool, type PoolClient, type PoolConfig, type QueryResult } from 'pg';
import { errorCodes, isReadOnlySql, shouldRetry } from './dbRetry.ts';

const PG_MID_FLIGHT_CODES = new Set(['57P01', '57P02', '57P03', '08000', '08003', '08006', '08P01']);

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** แปลงค่า sslmode จาก URL ให้ตรงกับ config ของ pg.Pool */
export function pgSslFromUrl(url: string): PoolConfig['ssl'] {
  try {
    const mode = new URL(url).searchParams.get('sslmode')?.toLowerCase();
    if (!mode || mode === 'disable') return false;
    if (mode === 'no-verify' || mode === 'allow' || mode === 'prefer') return { rejectUnauthorized: false };
    // require / verify-ca / verify-full
    return { rejectUnauthorized: true };
  } catch {
    return false;
  }
}

/** ตัด sslmode ออกจาก URL หลังแปลงเป็น option `ssl` แล้ว เพื่อไม่ให้ pg-connection-string มาทับค่า */
function cleanConnectionString(url: string): string {
  try {
    const u = new URL(url);
    u.searchParams.delete('sslmode');
    return u.toString();
  } catch {
    return url;
  }
}

class UnsafeFragment {
  readonly raw: string;
  constructor(raw: string) {
    this.raw = raw;
  }
}

export interface PgQuerySpec {
  text: string;
  values: unknown[];
  opts?: { arrayMode?: boolean; fullResults?: boolean };
}

/** แปลง template literal (พร้อมรองรับ `sql.unsafe`) เป็น SQL แบบ $1, $2, ... */
export function buildParameterizedQuery(strings: TemplateStringsArray, params: unknown[]): { text: string; values: unknown[] } {
  let text = strings[0] ?? '';
  const values: unknown[] = [];
  for (let i = 0; i < params.length; i++) {
    const val = params[i];
    if (val instanceof UnsafeFragment) {
      text += val.raw;
    } else {
      values.push(val);
      text += `$${values.length}`;
    }
    text += strings[i + 1] ?? '';
  }
  return { text, values };
}

function isTransientPgError(err: unknown, readOnly: boolean): boolean {
  if (shouldRetry({ error: err }, readOnly) === 'retry') return true;
  if (!readOnly) return false;
  const codes = errorCodes(err);
  if (codes.some((c) => PG_MID_FLIGHT_CODES.has(c))) return true;
  const msg = err instanceof Error ? err.message : '';
  return /Connection terminated unexpectedly|Client has encountered a connection error/i.test(msg);
}

function isBrokenConnectionError(err: unknown): boolean {
  const codes = errorCodes(err);
  if (codes.some((c) => PG_MID_FLIGHT_CODES.has(c) || c === 'ECONNRESET' || c === 'EPIPE' || c === 'ETIMEDOUT')) return true;
  const msg = err instanceof Error ? err.message : '';
  return /Connection terminated|Client has encountered a connection error|socket/i.test(msg);
}

function formatResult(res: QueryResult, opts?: { arrayMode?: boolean; fullResults?: boolean }): unknown {
  if (opts?.fullResults) {
    return {
      command: res.command,
      rowCount: res.rowCount,
      rows: res.rows,
      fields: res.fields,
      rowAsArray: Boolean(opts.arrayMode),
    };
  }
  return res.rows;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type PgSqlRow = Record<string, any>;

/**
 * Lazy promise ที่เข้ากันได้กับ Promise มาตรฐาน:
 * ยังไม่ยิง SQL จนกว่าจะถูก await / .then() — จึงส่งหลายคำสั่งเข้า `sql.transaction([...])` ได้โดยไม่รันซ้ำ
 */
class PgQueryPromise<T = PgSqlRow[]> implements Promise<T> {
  readonly [Symbol.toStringTag] = 'Promise';
  readonly queryData: PgQuerySpec;
  readonly #run: () => Promise<T>;
  #started: Promise<T> | null = null;

  constructor(spec: PgQuerySpec, run: () => Promise<T>) {
    this.queryData = spec;
    this.#run = run;
  }

  #exec(): Promise<T> {
    if (!this.#started) this.#started = this.#run();
    return this.#started;
  }

  then<TResult1 = T, TResult2 = never>(
    onfulfilled?: ((value: T) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null
  ): Promise<TResult1 | TResult2> {
    return this.#exec().then(onfulfilled, onrejected);
  }

  catch<TResult = never>(onrejected?: ((reason: unknown) => TResult | PromiseLike<TResult>) | null): Promise<T | TResult> {
    return this.#exec().catch(onrejected);
  }

  finally(onfinally?: (() => void) | null): Promise<T> {
    return this.#exec().finally(onfinally);
  }
}

export interface PgAdapterOptions {
  /** จำนวน connection สูงสุดใน pool (ค่าเริ่มต้น 5 — เหลือพื้นที่ในขีดจำกัด 15 สายของฐานตอน restart แบบสลับคอนเทนเนอร์) */
  max?: number;
  retries?: number;
  baseDelayMs?: number;
  log?: (msg: string) => void;
  /** ส่ง pool เองสำหรับ unit test */
  pool?: Pick<Pool, 'query' | 'connect' | 'end'>;
}

function beginStatement(opts?: { isolationLevel?: string; readOnly?: boolean; deferrable?: boolean }): string {
  const parts = ['BEGIN'];
  if (opts?.isolationLevel) {
    const allowed = new Set(['ReadUncommitted', 'ReadCommitted', 'RepeatableRead', 'Serializable']);
    if (!allowed.has(opts.isolationLevel)) throw new Error(`Invalid isolationLevel: ${opts.isolationLevel}`);
    const map: Record<string, string> = {
      ReadUncommitted: 'READ UNCOMMITTED',
      ReadCommitted: 'READ COMMITTED',
      RepeatableRead: 'REPEATABLE READ',
      Serializable: 'SERIALIZABLE',
    };
    parts.push(`ISOLATION LEVEL ${map[opts.isolationLevel]}`);
  }
  if (opts?.readOnly === true) parts.push('READ ONLY');
  else if (opts?.readOnly === false) parts.push('READ WRITE');
  if (opts?.deferrable === true) parts.push('DEFERRABLE');
  else if (opts?.deferrable === false) parts.push('NOT DEFERRABLE');
  return parts.join(' ');
}

export interface PgSqlTx {
  (strings: TemplateStringsArray, ...params: unknown[]): PgQueryPromise<PgSqlRow[]>;
  query: (
    text: string,
    params?: unknown[],
    opts?: { arrayMode?: boolean; fullResults?: boolean }
  ) => PgQueryPromise<PgSqlRow[]>;
  unsafe: (rawSQL: string) => UnsafeFragment;
}

export interface PgSqlClient extends PgSqlTx {
  transaction: (
    queriesOrFn:
      | Array<{ queryData: PgQuerySpec }>
      | ((tx: PgSqlTx) => Array<{ queryData: PgQuerySpec }>),
    opts?: {
      arrayMode?: boolean;
      fullResults?: boolean;
      isolationLevel?: string;
      readOnly?: boolean;
      deferrable?: boolean;
    }
  ) => Promise<PgSqlRow[][]>;
  /** ปิด pool (สำหรับ test หรือ graceful shutdown) */
  end: () => Promise<void>;
}

export function createPgSql(url: string, options: PgAdapterOptions = {}): PgSqlClient {
  const retries = options.retries ?? 2;
  const baseDelayMs = options.baseDelayMs ?? 150;
  const log = options.log ?? ((m: string) => console.warn(m));

  const pool =
    options.pool ??
    (() => {
      const p = new Pool({
        connectionString: cleanConnectionString(url),
        ssl: pgSslFromUrl(url),
        max: options.max ?? 5,
        idleTimeoutMillis: 30_000,
        connectionTimeoutMillis: 10_000,
        allowExitOnIdle: true,
      });
      // กันโปรเซส Node ล่มถ้า Postgres รีสตาร์ตระหว่างที่มี idle connection ค้างอยู่ใน pool
      p.on('error', (err) => log(`[db] Postgres pool idle error: ${err.message}`));
      return p;
    })();

  async function withRetry<T>(readOnly: boolean, work: () => Promise<T>): Promise<T> {
    for (let attempt = 0; ; attempt++) {
      try {
        return await work();
      } catch (err) {
        if (attempt >= retries || !isTransientPgError(err, readOnly)) throw err;
        log(`[db] การเชื่อมต่อ Postgres หลุด (${errorCodes(err).join('/') || (err instanceof Error ? err.message : 'error')}) — ลองใหม่ครั้งที่ ${attempt + 1}`);
        await sleep(baseDelayMs * 3 ** attempt + Math.random() * 50);
      }
    }
  }

  function runSingle(spec: PgQuerySpec): Promise<unknown> {
    const readOnly = isReadOnlySql(spec.text);
    const queryConfig = {
      text: spec.text,
      values: spec.values,
      ...(spec.opts?.arrayMode ? { rowMode: 'array' as const } : {}),
    };
    return withRetry(readOnly, async () => {
      const res = await (pool.query as (cfg: unknown) => Promise<QueryResult>)(queryConfig);
      return formatResult(res, spec.opts);
    });
  }

  const unsafe = (rawSQL: string) => new UnsafeFragment(rawSQL);

  function query(text: string, params: unknown[] = [], opts?: { arrayMode?: boolean; fullResults?: boolean }) {
    const spec: PgQuerySpec = { text, values: params, opts };
    return new PgQueryPromise(spec, () => runSingle(spec));
  }

  function sqlTag(strings: TemplateStringsArray, ...params: unknown[]) {
    const { text, values } = buildParameterizedQuery(strings, params);
    const spec: PgQuerySpec = { text, values };
    return new PgQueryPromise(spec, () => runSingle(spec));
  }

  async function transaction(
    queriesOrFn:
      | Array<{ queryData: PgQuerySpec }>
      | ((tx: { (strings: TemplateStringsArray, ...params: unknown[]): PgQueryPromise<unknown>; query: typeof query; unsafe: typeof unsafe }) => Array<{ queryData: PgQuerySpec }>),
    opts?: { arrayMode?: boolean; fullResults?: boolean; isolationLevel?: string; readOnly?: boolean; deferrable?: boolean }
  ): Promise<unknown[]> {
    const txBuilder = Object.assign(
      (strings: TemplateStringsArray, ...params: unknown[]) => sqlTag(strings, ...params),
      { query, unsafe }
    );
    const list = typeof queriesOrFn === 'function' ? queriesOrFn(txBuilder) : queriesOrFn;
    if (!Array.isArray(list)) throw new Error('transaction() expects an array of queries or a function returning an array');
    const specs = list.map((item) => {
      if (!item || typeof item !== 'object' || !('queryData' in item)) {
        throw new Error('All items passed to transaction() must be queries created by sql`...` or sql.query(...)');
      }
      return item.queryData;
    });
    if (specs.length === 0) return [];

    const readOnly = opts?.readOnly === true || specs.every((s) => isReadOnlySql(s.text));
    const beginSql = beginStatement(opts);

    return withRetry(readOnly, async () => {
      const client = (await pool.connect()) as PoolClient;
      let broken = false;
      try {
        await client.query(beginSql);
        const results: unknown[] = [];
        for (const spec of specs) {
          const mergedOpts = {
            arrayMode: opts?.arrayMode ?? spec.opts?.arrayMode,
            fullResults: opts?.fullResults ?? spec.opts?.fullResults,
          };
          const res = await client.query({
            text: spec.text,
            values: spec.values,
            ...(mergedOpts.arrayMode ? { rowMode: 'array' as const } : {}),
          });
          results.push(formatResult(res, mergedOpts));
        }
        await client.query('COMMIT');
        return results;
      } catch (err) {
        broken = isBrokenConnectionError(err);
        if (!broken) {
          await client.query('ROLLBACK').catch(() => {
            broken = true;
          });
        }
        throw err;
      } finally {
        client.release(broken);
      }
    });
  }

  return Object.assign(sqlTag, {
    query,
    unsafe,
    transaction,
    end: () => pool.end(),
  }) as unknown as PgSqlClient;
}
