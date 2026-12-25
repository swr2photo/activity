#!/usr/bin/env node
/**
 * เครื่องมือวัดผลและทดสอบความเข้ากันได้ของ Node.js คู่ขนาน (เช่น v26.14.0 vs v27.0.0-alpha.0.5.0)
 *
 * การใช้งาน:
 *   node scripts/bench-node-versions.mjs                                   # วัดเทียบ + รันชุดทดสอบทั้ง 26 และ 27-alpha อัตโนมัติ
 *   node scripts/bench-node-versions.mjs --versions=26.14.0,27.0.0-alpha.0.5.0
 *   node scripts/bench-node-versions.mjs --bench-only                      # วัดเฉพาะ micro-benchmark
 *   node scripts/bench-node-versions.mjs --test-only --versions=27.0.0-alpha.0.5.0
 *   node scripts/bench-node-versions.mjs --single [--markdown]             # วัดเฉพาะ Node ตัวที่รันอยู่ (ใช้ใน CI)
 */
import crypto from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import v8 from 'node:v8';

const __dirname = dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = resolve(__dirname, '..');
const DEFAULT_VERSIONS = ['26.14.0', '27.0.0-alpha.0.5.0'];

const args = process.argv.slice(2);
const hasFlag = (name) => args.includes(name);
const flagValue = (prefix) => args.find((a) => a.startsWith(`${prefix}=`))?.slice(prefix.length + 1);

function runSingleBenchmark() {
  const results = {};
  const measure = (name, iterations, fn) => {
    // warm-up เล็กน้อยเพื่อให้ JIT เสถียร
    const warm = Math.max(1, Math.min(20, Math.floor(iterations * 0.1)));
    for (let i = 0; i < warm; i++) fn(i);
    const t0 = performance.now();
    for (let i = 0; i < iterations; i++) fn(i);
    const ms = performance.now() - t0;
    results[name] = Number(ms.toFixed(2));
  };

  // 1) JSON serialize/deserialize (API payload ขนาดกลางแบบรายการกิจกรรม)
  const samplePayload = {
    ok: true,
    activities: Array.from({ length: 120 }, (_, i) => ({
      id: `act-${i}`,
      activityCode: `SCI2026-${String(i).padStart(3, '0')}`,
      activityName: `กิจกรรมทดสอบระบบคณะวิทยาศาสตร์ รุ่นที่ ${i}`,
      department: i % 2 === 0 ? 'science_faculty' : 'computer_science',
      isActive: true,
      tags: ['psu', 'science', 'checkin', `batch-${i % 5}`],
      createdAt: '2026-12-26T00:00:00.000Z',
    })),
  };
  measure('json_roundtrip_x400', 400, () => {
    const s = JSON.stringify(samplePayload);
    const parsed = JSON.parse(s);
    if (parsed.activities.length !== 120) throw new Error('json mismatch');
  });

  // 2) structuredClone (Node 27 ปรับ serialization format ภายใน)
  measure('structured_clone_x400', 400, () => {
    const cloned = structuredClone(samplePayload);
    if (cloned.activities.length !== 120) throw new Error('clone mismatch');
  });

  // 3) SHA-256 + RSA-SHA256 verify (คล้ายการตรวจ Firebase JWT & dynamic QR)
  const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });
  const tokenData = Buffer.from('header.payload.'.repeat(20));
  const signature = crypto.sign('RSA-SHA256', tokenData, privateKey);
  measure('rsa_jwt_verify_x200', 200, () => {
    const ok = crypto.verify('RSA-SHA256', tokenData, publicKey, signature);
    if (!ok) throw new Error('verify failed');
  });

  // 4) SHA-256 hashing + Buffer concat (Node 27 นับ Buffer/ArrayBuffer เข้า V8 heap limit)
  const chunks = Array.from({ length: 16 }, (_, i) => Buffer.alloc(4096, i + 1));
  measure('buffer_sha256_x1000', 1000, () => {
    const merged = Buffer.concat(chunks);
    const digest = crypto.createHash('sha256').update(merged).digest('hex');
    if (digest.length !== 64) throw new Error('digest mismatch');
  });

  // 5) URL & Query parsing (middleware / route handlers)
  measure('url_parse_x5000', 5000, (i) => {
    const u = new URL(`https://event.psuscc.club/api/admin/activities?department=science_faculty&code=ACT${i}&page=${i % 10}`);
    if (u.searchParams.get('department') !== 'science_faculty') throw new Error('url mismatch');
  });

  const heapStats = v8.getHeapStatistics();
  const mem = process.memoryUsage();

  return {
    node: process.version,
    v8: process.versions.v8,
    platform: `${process.platform}-${process.arch}`,
    heapLimitMb: Number((heapStats.heap_size_limit / 1048576).toFixed(1)),
    rssMb: Number((mem.rss / 1048576).toFixed(1)),
    benchmarksMs: results,
    totalBenchMs: Number(Object.values(results).reduce((a, b) => a + b, 0).toFixed(2)),
  };
}

function getTestFilesFromPackageJson() {
  const pkg = JSON.parse(readFileSync(join(PROJECT_ROOT, 'package.json'), 'utf8'));
  const cmd = String(pkg.scripts?.test || '');
  return cmd
    .split(/\s+/)
    .filter((tok) => tok.endsWith('.test.ts') || tok.endsWith('.test.js') || tok.endsWith('.test.mjs'));
}

function resolveNodeBin(spec) {
  if (existsSync(spec)) return spec;
  const clean = spec.replace(/^v/, '');
  const roots = [
    process.env.NVM_HOME,
    join(homedir(), 'AppData', 'Local', 'nvm'),
    'C:/nvm4w',
    join(homedir(), '.nvm', 'versions', 'node'),
  ].filter(Boolean);

  for (const root of roots) {
    const candidates = [
      join(root, `v${clean}`, process.platform === 'win32' ? 'node.exe' : 'bin/node'),
      join(root, clean, process.platform === 'win32' ? 'node.exe' : 'bin/node'),
    ];
    for (const c of candidates) {
      if (existsSync(c)) return c;
    }
  }
  return null;
}

function runWorker(nodeBin, { runBench, runTests }) {
  const version = execFileSync(nodeBin, ['-v'], { encoding: 'utf8' }).trim();
  let bench = null;
  let testSummary = null;

  if (runBench) {
    const out = execFileSync(nodeBin, [fileURLToPath(import.meta.url), '--single', '--json'], {
      cwd: PROJECT_ROOT,
      encoding: 'utf8',
    });
    bench = JSON.parse(out);
  }

  if (runTests) {
    const files = getTestFilesFromPackageJson();
    const t0 = performance.now();
    const res = spawnSync(nodeBin, ['--experimental-strip-types', '--test', ...files], {
      cwd: PROJECT_ROOT,
      encoding: 'utf8',
      maxBuffer: 32 * 1024 * 1024,
    });
    const durationMs = Number((performance.now() - t0).toFixed(1));
    const combined = `${res.stdout || ''}\n${res.stderr || ''}`;
    const grab = (label) => {
      const m = new RegExp(`(?:^|\\n)ℹ\\s+${label}\\s+(\\d+)`).exec(combined);
      return m ? Number(m[1]) : null;
    };
    const depWarnings = (combined.match(/DeprecationWarning/g) || []).length;
    testSummary = {
      ok: res.status === 0,
      exitCode: res.status,
      durationMs,
      tests: grab('tests'),
      pass: grab('pass'),
      fail: grab('fail'),
      skipped: grab('skipped'),
      deprecationWarnings: depWarnings,
    };
  }

  return { version, nodeBin, bench, testSummary };
}

function printMarkdownSingle(data) {
  const rows = Object.entries(data.benchmarksMs)
    .map(([k, v]) => `| \`${k}\` | ${v.toFixed(2)} ms |`)
    .join('\n');
  console.log(
    [
      `### Runtime Benchmark — Node ${data.node} (V8 ${data.v8})`,
      `- Platform: \`${data.platform}\` · Heap limit: **${data.heapLimitMb} MB** · RSS: **${data.rssMb} MB**`,
      '',
      '| Benchmark | Time |',
      '|---|---:|',
      rows,
      `| **Total** | **${data.totalBenchMs.toFixed(2)} ms** |`,
      '',
    ].join('\n')
  );
}

if (hasFlag('--single')) {
  const data = runSingleBenchmark();
  if (hasFlag('--json')) {
    console.log(JSON.stringify(data));
  } else if (hasFlag('--markdown')) {
    printMarkdownSingle(data);
  } else {
    console.log(JSON.stringify(data, null, 2));
  }
  process.exit(0);
}

const requested = (flagValue('--versions') || DEFAULT_VERSIONS.join(','))
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

const runBench = !hasFlag('--test-only');
const runTests = !hasFlag('--bench-only');

const resolved = requested.map((spec) => ({ spec, bin: resolveNodeBin(spec) }));
const missing = resolved.filter((r) => !r.bin);
if (missing.length) {
  console.error(
    `ไม่พบ Node.js รุ่นต่อไปนี้ในเครื่อง: ${missing.map((m) => m.spec).join(', ')}\n` +
      'ตรวจสอบด้วย nvm list หรือส่งพาธเต็มผ่าน --versions=...'
  );
  process.exit(1);
}

const runs = [];
for (const { bin } of resolved) {
  runs.push(runWorker(bin, { runBench, runTests }));
}

console.log('\n=== Node.js Side-by-Side Compatibility & Benchmark ===\n');
for (const r of runs) {
  const parts = [`${r.version}`];
  if (r.bench) parts.push(`V8 ${r.bench.v8}`, `heapLimit=${r.bench.heapLimitMb}MB`, `benchTotal=${r.bench.totalBenchMs}ms`);
  if (r.testSummary) {
    parts.push(
      `tests=${r.testSummary.ok ? 'PASS' : 'FAIL'} (${r.testSummary.pass}/${r.testSummary.tests}, skip=${r.testSummary.skipped}) in ${r.testSummary.durationMs}ms`
    );
    if (r.testSummary.deprecationWarnings > 0) {
      parts.push(`deprecationWarnings=${r.testSummary.deprecationWarnings}`);
    }
  }
  console.log(`- ${parts.join(' | ')}`);
}

if (runBench && runs.length >= 2) {
  const base = runs[0].bench;
  console.log('\n--- Micro-benchmark comparison (ms, lower is faster) ---');
  for (const key of Object.keys(base.benchmarksMs)) {
    const cols = runs.map((r, idx) => {
      const val = r.bench.benchmarksMs[key];
      if (idx === 0) return `${r.version}: ${val.toFixed(2)}ms`;
      const pct = ((val - base.benchmarksMs[key]) / base.benchmarksMs[key]) * 100;
      const sign = pct > 0 ? '+' : '';
      return `${r.version}: ${val.toFixed(2)}ms (${sign}${pct.toFixed(1)}%)`;
    });
    console.log(`  ${key.padEnd(24)} ${cols.join('  |  ')}`);
  }
  const baseTotal = base.totalBenchMs;
  const totalCols = runs.map((r, idx) => {
    const val = r.bench.totalBenchMs;
    if (idx === 0) return `${r.version}: ${val.toFixed(2)}ms`;
    const pct = ((val - baseTotal) / baseTotal) * 100;
    const sign = pct > 0 ? '+' : '';
    return `${r.version}: ${val.toFixed(2)}ms (${sign}${pct.toFixed(1)}%)`;
  });
  console.log(`  ${'TOTAL'.padEnd(24)} ${totalCols.join('  |  ')}`);
}

const anyFailed = runs.some((r) => r.testSummary && !r.testSummary.ok);
process.exit(anyFailed ? 1 : 0);
