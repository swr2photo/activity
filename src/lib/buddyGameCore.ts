/**
 * กติกาเกมพี่ฉลาก/พี่รหัส (ใช้ร่วมกันทั้งเซิร์ฟเวอร์และหน้าแอดมิน — ไม่มีการเข้าถึงฐานข้อมูล)
 * - ค่าตั้ง: เลขคิว CS บนบัตรน้อง, ให้พี่ดูน้องก่อนประกาศผล, เฉลยพี่ที่ไม่มาวันงาน, รายชื่อพี่ที่ไม่ร่วมเล่น
 * - วางแผนปรับสมดุล: กระจายน้องจากพี่ที่มีหลายคนไปให้พี่ที่ยังไม่มี (และย้ายน้องออกจากพี่ที่ไม่ร่วมเล่น)
 */

export type CsOnCard = 'off' | 'published' | 'always';
export type AbsentReveal = 'off' | 'eventEnd' | 'custom';

export type BuddyGameSettings = {
  /** เลขคิว CS บนบัตรเข้างานของน้อง: ไม่แสดง / หลังประกาศผลจับคู่ / ทันทีที่จับคู่ (ก่อนประกาศได้ — ไม่บอกว่าพี่คือใคร) */
  csOnJuniorCard: CsOnCard;
  /** ให้พี่เห็นว่าได้น้องคนไหน ก่อนประกาศผลให้น้อง (น้องยังไม่เห็นคำใบ้) */
  seniorEarlyView: boolean;
  /** พี่ที่ไม่ได้เช็กอินวันงาน: เฉลยชื่อพี่ให้น้องเมื่อ — ไม่เฉลยอัตโนมัติ / จบงาน / เวลาที่ตั้ง */
  absentReveal: AbsentReveal;
  absentRevealAt: string | null;
  /** พี่ที่ไม่ร่วมเล่น (app id) — ไม่ถูกสุ่มให้ และถูกย้ายน้องออกตอนปรับสมดุล */
  excludedSeniors: number[];
  /** ชั้นปี (รหัส 2 หลักแรก) ของพี่ที่ร่วมเล่น เช่น ['68'] — ว่าง = ทุกชั้นปี; พี่ชั้นปีอื่นถือว่าไม่เล่น */
  playingCohorts: string[];
  /** ให้พี่กดยืนยันเล่น/ไม่เล่นเองในหน้างาน — ปิด = ไม่ใช้คำตอบของพี่ (แอดมินเลือกเองทั้งหมด) */
  seniorSelfChoice: boolean;
  /** ปิดรับคำตอบของพี่เมื่อ (null = จนกว่าจะประกาศผล) */
  selfChoiceUntil: string | null;
};

export const DEFAULT_BUDDY_GAME: BuddyGameSettings = {
  csOnJuniorCard: 'published',
  seniorEarlyView: false,
  absentReveal: 'off',
  absentRevealAt: null,
  excludedSeniors: [],
  playingCohorts: [],
  seniorSelfChoice: true,
  selfChoiceUntil: null,
};

export function normalizeBuddyGameSettings(raw: unknown): BuddyGameSettings {
  const d = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const at = typeof d.absentRevealAt === 'string' && !Number.isNaN(Date.parse(d.absentRevealAt)) ? new Date(d.absentRevealAt).toISOString() : null;
  const absent: AbsentReveal = d.absentReveal === 'eventEnd' || d.absentReveal === 'custom' ? d.absentReveal : 'off';
  return {
    csOnJuniorCard: d.csOnJuniorCard === 'off' || d.csOnJuniorCard === 'always' ? d.csOnJuniorCard : 'published',
    seniorEarlyView: d.seniorEarlyView === true,
    absentReveal: absent === 'custom' && !at ? 'off' : absent,
    absentRevealAt: at,
    excludedSeniors: Array.isArray(d.excludedSeniors)
      ? Array.from(new Set(d.excludedSeniors.map(Number).filter((n) => Number.isSafeInteger(n) && n > 0))).slice(0, 2000)
      : [],
    playingCohorts: Array.isArray(d.playingCohorts)
      ? Array.from(new Set(d.playingCohorts.map((c) => String(c).trim()).filter((c) => /^\d{2}$/.test(c)))).sort().slice(0, 20)
      : [],
    seniorSelfChoice: d.seniorSelfChoice !== false,
    selfChoiceUntil:
      typeof d.selfChoiceUntil === 'string' && !Number.isNaN(Date.parse(d.selfChoiceUntil)) ? new Date(d.selfChoiceUntil).toISOString() : null,
  };
}

/** ชั้นปีจากรหัสนักศึกษา (2 หลักแรก) — ไม่มีรหัส = '' */
export const seniorCohort = (studentId: string | null | undefined) =>
  studentId && /^\d{2}/.test(String(studentId)) ? String(studentId).slice(0, 2) : '';

/** พี่คนนี้ร่วมเล่นไหม: ไม่ถูกตั้งว่าไม่เล่น และอยู่ในชั้นปีที่เปิดให้เล่น (ถ้าตั้งไว้) */
export function isSeniorPlaying(s: Pick<BuddyGameSettings, 'excludedSeniors' | 'playingCohorts'>, appId: number, studentId: string | null | undefined) {
  if (s.excludedSeniors.includes(appId)) return false;
  return s.playingCohorts.length === 0 || s.playingCohorts.includes(seniorCohort(studentId));
}

/**
 * ร่วมเล่นจริง = แอดมินให้เล่น (สวิตช์รายคน + ชั้นปี) และพี่ไม่ได้กด "ไม่เล่น" เอง
 * choice: true = ยืนยันเล่น / false = ขอไม่เล่น / null = ยังไม่ตอบ (ถือว่าเล่น)
 * คำตอบของพี่ใช้เฉพาะเมื่อเปิดเมนูให้พี่เลือกเอง
 */
export function isSeniorPlayingWithChoice(
  s: Pick<BuddyGameSettings, 'excludedSeniors' | 'playingCohorts' | 'seniorSelfChoice'>,
  appId: number,
  studentId: string | null | undefined,
  choice: boolean | null | undefined
) {
  if (!isSeniorPlaying(s, appId, studentId)) return false;
  return !(s.seniorSelfChoice && choice === false);
}

/** ทำไมพี่เปลี่ยนคำตอบไม่ได้: off = แอดมินปิดเมนู · admin = แอดมินตั้งให้ไม่เล่น · published = ประกาศผลแล้ว · deadline = เลยเวลาที่ตั้ง */
export type SelfChoiceLock = 'off' | 'admin' | 'published' | 'deadline';

export function selfChoiceLock(
  s: Pick<BuddyGameSettings, 'excludedSeniors' | 'playingCohorts' | 'seniorSelfChoice' | 'selfChoiceUntil'>,
  ctx: { appId: number; studentId: string | null | undefined; published: boolean; now?: number }
): SelfChoiceLock | null {
  if (!s.seniorSelfChoice) return 'off';
  if (!isSeniorPlaying(s, ctx.appId, ctx.studentId)) return 'admin';
  if (ctx.published) return 'published';
  if (s.selfChoiceUntil && (ctx.now ?? Date.now()) > Date.parse(s.selfChoiceUntil)) return 'deadline';
  return null;
}

/** แสดงเลข CS บนบัตรน้องไหม */
export const showCsOnCard = (s: BuddyGameSettings, matched: boolean, published: boolean) =>
  matched && (s.csOnJuniorCard === 'always' || (s.csOnJuniorCard === 'published' && published));

/** เวลาที่เฉลยพี่ที่ไม่มา (null = ไม่เฉลยอัตโนมัติ) */
export function absentRevealTime(s: BuddyGameSettings, eventEndsAt: string | null): number | null {
  if (s.absentReveal === 'custom') return s.absentRevealAt ? Date.parse(s.absentRevealAt) : null;
  if (s.absentReveal === 'eventEnd') return eventEndsAt ? Date.parse(eventEndsAt) : null;
  return null;
}

/* ───────────── ปรับสมดุลการจับคู่ ───────────── */

export type RebalancePair = { matchId: number; juniorAppId: number; seniorAppId: number; found: boolean };
export type RebalanceMove = { matchId: number; juniorAppId: number; fromSenior: number; toSenior: number; reason: 'not_playing' | 'balance' };
export type RebalancePlan = {
  moves: RebalanceMove[];
  /** จำนวนน้องต่อพี่ (ก่อน/หลัง) — key = senior app id (เฉพาะพี่ที่เล่น) */
  before: { zero: number; max: number; min: number };
  after: { zero: number; max: number; min: number };
  /** น้องของพี่ที่ไม่เล่นแต่ย้ายไม่ได้ (เจอกันแล้วและไม่อนุญาตให้ย้ายคู่ที่เจอแล้ว) */
  stuck: number;
};

type Rng = (n: number) => number;

const spread = (counts: Map<number, number>) => {
  const v = [...counts.values()];
  return v.length ? { zero: v.filter((x) => x === 0).length, max: Math.max(...v), min: Math.min(...v) } : { zero: 0, max: 0, min: 0 };
};

/**
 * วางแผนย้ายน้องให้พี่ทุกคนที่เล่นได้น้องใกล้เคียงกัน (ต่างกันไม่เกิน 1)
 * 1) น้องของพี่ที่ไม่เล่น → ย้ายให้พี่ที่มีน้องน้อยที่สุด
 * 2) ย้ายจากพี่ที่มีมากที่สุดไปพี่ที่มีน้อยที่สุดจนสมดุล
 * moveFound = false → ไม่ย้ายคู่ที่เจอกันแล้ว (สแกนบัตรพี่ถูกแล้ว)
 */
export function planRebalance(
  pairs: readonly RebalancePair[],
  playingSeniors: readonly number[],
  { moveFound = false, rng = (n: number) => Math.floor(Math.random() * n) }: { moveFound?: boolean; rng?: Rng } = {}
): RebalancePlan {
  const playing = new Set(playingSeniors);
  const counts = new Map<number, number>(playingSeniors.map((s) => [s, 0]));
  const bySenior = new Map<number, RebalancePair[]>(playingSeniors.map((s) => [s, []]));
  const orphans: RebalancePair[] = [];
  for (const p of pairs) {
    if (playing.has(p.seniorAppId)) {
      counts.set(p.seniorAppId, (counts.get(p.seniorAppId) ?? 0) + 1);
      bySenior.get(p.seniorAppId)!.push(p);
    } else {
      orphans.push(p);
    }
  }
  const before = spread(counts);
  const moves: RebalanceMove[] = [];
  if (!playingSeniors.length) return { moves, before, after: before, stuck: orphans.length };

  const pickRandom = <T,>(list: T[]) => list[rng(list.length)];
  const lowest = () => {
    const min = Math.min(...counts.values());
    return pickRandom([...counts.entries()].filter(([, c]) => c === min).map(([s]) => s));
  };

  // 1) น้องของพี่ที่ไม่เล่น
  let stuck = 0;
  for (const p of orphans) {
    if (p.found && !moveFound) {
      stuck++;
      continue;
    }
    const to = lowest();
    moves.push({ matchId: p.matchId, juniorAppId: p.juniorAppId, fromSenior: p.seniorAppId, toSenior: to, reason: 'not_playing' });
    counts.set(to, counts.get(to)! + 1);
    bySenior.get(to)!.push({ ...p, seniorAppId: to });
  }

  // 2) สมดุล: ย้ายจากพี่ที่มีมากสุด (ที่ยังมีคู่ย้ายได้) ไปพี่ที่มีน้อยสุด
  const locked = new Set<number>();
  for (let guard = 0; guard < pairs.length * 2 + 10; guard++) {
    const low = lowest();
    const candidates = [...counts.entries()].filter(([s]) => !locked.has(s));
    if (!candidates.length) break;
    const max = Math.max(...candidates.map(([, c]) => c));
    if (max - counts.get(low)! <= 1) break;
    const high = pickRandom(candidates.filter(([, c]) => c === max).map(([s]) => s));
    const movable = bySenior.get(high)!.filter((p) => moveFound || !p.found);
    if (!movable.length) {
      locked.add(high);
      continue;
    }
    const p = pickRandom(movable);
    bySenior.set(high, bySenior.get(high)!.filter((x) => x !== p));
    bySenior.get(low)!.push({ ...p, seniorAppId: low });
    counts.set(high, counts.get(high)! - 1);
    counts.set(low, counts.get(low)! + 1);
    // ถ้าน้องคนนี้ถูกย้ายมาแล้วในขั้นที่ 1 → แก้ปลายทางของการย้ายเดิม
    const prev = moves.find((m) => m.matchId === p.matchId);
    if (prev) prev.toSenior = low;
    else moves.push({ matchId: p.matchId, juniorAppId: p.juniorAppId, fromSenior: high, toSenior: low, reason: 'balance' });
  }
  return { moves: moves.filter((m) => m.fromSenior !== m.toSenior), before, after: spread(counts), stuck };
}

/* ───────────── สาขาของพี่ (เช่น ICT) — รหัสนักศึกษา → ชื่อสาขา ───────────── */

/** รหัสนักศึกษา → ชื่อสาขา (เก็บแยกจากค่าตั้งเกม ใช้แสดงในหน้าแอดมินและชีตรวม) */
export type SeniorTracks = Record<string, string>;

const TRACK_MAX = 24;
export const cleanTrackLabel = (raw: unknown) => String(raw ?? '').replace(/\s+/g, ' ').trim().slice(0, TRACK_MAX);

export function normalizeSeniorTracks(raw: unknown): SeniorTracks {
  const out: SeniorTracks = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const id = String(k).trim();
    const label = cleanTrackLabel(v);
    if (/^\d{6,12}$/.test(id) && label) out[id] = label;
  }
  return out;
}

/** ดึงรหัสนักศึกษา (ตัวเลข 10 หลัก) จากข้อความที่วางมา — วางจากชีตทั้งแถวได้ */
export function parseStudentIds(text: string): string[] {
  return Array.from(new Set(String(text ?? '').match(/(?<!\d)\d{10}(?!\d)/g) ?? []));
}

/**
 * ตั้งสาขาให้รายชื่อ: replace = คนที่เคยอยู่สาขานี้แต่ไม่อยู่ในรายชื่อใหม่จะถูกเอาออก
 * label ว่าง = ลบสาขาของรหัสที่ระบุ
 */
export function applySeniorTrack(tracks: SeniorTracks, labelRaw: string, ids: readonly string[], replace: boolean): SeniorTracks {
  const label = cleanTrackLabel(labelRaw);
  const next: SeniorTracks = { ...normalizeSeniorTracks(tracks) };
  if (replace && label) for (const [id, l] of Object.entries(next)) if (l === label) delete next[id];
  for (const id of ids) {
    if (!/^\d{6,12}$/.test(id)) continue;
    if (label) next[id] = label;
    else delete next[id];
  }
  return next;
}

/** นับคนต่อสาขา (เรียงตามจำนวนมากไปน้อย) */
export function countTracks(tracks: SeniorTracks): { label: string; count: number }[] {
  const m = new Map<string, number>();
  for (const l of Object.values(tracks)) m.set(l, (m.get(l) ?? 0) + 1);
  return [...m.entries()].map(([label, count]) => ({ label, count })).sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
}
