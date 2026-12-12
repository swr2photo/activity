/**
 * อัลกอริทึมจับคู่ พี่รหัส ↔ น้องรหัส (pure — ทดสอบได้, ไม่แตะฐานข้อมูล)
 *
 * หลักการ:
 * 1) ยุติธรรม: พี่แต่ละคนได้น้อง ⌊J/S⌋ หรือ ⌈J/S⌉ คน (ต่างกันไม่เกิน 1)
 * 2) สุ่มจริง: Fisher–Yates shuffle ด้วยตัวสุ่มที่ส่งเข้ามา (ฝั่งเซิร์ฟเวอร์ใช้ crypto.randomInt)
 * 3) สายรหัส (code-line): จับคู่คนที่เลขท้ายรหัสเหมือนกันก่อน แล้วค่อยกระจายที่เหลือแบบสุ่ม
 *    เลือกพี่ที่ยังรับได้มากที่สุดก่อน → ไม่มีพี่คนไหนล้นขณะที่คนอื่นยังว่าง
 * ความซับซ้อน O(n log n)
 */

export type MatchPerson = { appId: number; studentId: string | null };
export type MatchStrategy = 'random' | 'code-line';
export type Rng = (maxExclusive: number) => number;

/** รุ่นจากรหัสนักศึกษา = 2 หลักแรก (เช่น 68) — ไม่มีรหัส = '' */
export const cohortOf = (studentId: string | null) =>
  studentId && /^\d{2}/.test(studentId) ? studentId.slice(0, 2) : '';

/** กรองรายชื่อตามรุ่นที่เลือก (null/undefined = ทุกรุ่น) */
export function filterParticipantsByCohorts(
  list: readonly MatchPerson[],
  allowed?: readonly string[] | null
): MatchPerson[] {
  if (!allowed) return list.slice();
  const set = new Set(allowed);
  return list.filter((p) => set.has(cohortOf(p.studentId)));
}

export type MatchResult = {
  pairs: { juniorAppId: number; seniorAppId: number }[];
  stats: {
    juniors: number;
    seniors: number;
    minPerSenior: number;
    maxPerSenior: number;
    sameLine: number; // จำนวนคู่ที่เลขท้ายตรงกัน (เฉพาะ code-line)
    unmatchedSeniors: number;
    /** น้องที่ยังได้พี่ที่ต้องหลีกเลี่ยง (สลับแก้ไม่ได้) — 0 = หลีกเลี่ยงครบ */
    avoidedLeft?: number;
  };
};

/** น้อง → พี่ที่ไม่ควรได้ (เช่น พี่คนเดิมที่น้องรู้แล้ว) */
export type AvoidMap = ReadonlyMap<number, ReadonlySet<number>>;

/**
 * แก้คู่ที่น้องได้พี่ที่ต้องหลีกเลี่ยง ด้วยการสลับพี่กับน้องอีกคน
 * จำนวนน้องต่อพี่ไม่เปลี่ยน · เริ่มหาคู่สลับจากตำแหน่งสุ่ม → ไม่เอนเอียง
 * คืนจำนวนคู่ที่ยังแก้ไม่ได้
 */
export function repairAvoided(pairs: MatchResult['pairs'], avoid: AvoidMap | undefined, rng: Rng): number {
  if (!avoid || avoid.size === 0 || pairs.length < 2) return 0;
  const bad = (j: number, s: number) => avoid.get(j)?.has(s) ?? false;
  const n = pairs.length;
  for (let pass = 0; pass < 3; pass++) {
    let left = 0;
    for (let i = 0; i < n; i++) {
      const p = pairs[i];
      if (!bad(p.juniorAppId, p.seniorAppId)) continue;
      const start = rng(n);
      let fixed = false;
      for (let t = 0; t < n; t++) {
        const q = pairs[(start + t) % n];
        if (q === p || q.seniorAppId === p.seniorAppId) continue;
        if (bad(p.juniorAppId, q.seniorAppId) || bad(q.juniorAppId, p.seniorAppId)) continue;
        const s = p.seniorAppId;
        p.seniorAppId = q.seniorAppId;
        q.seniorAppId = s;
        fixed = true;
        break;
      }
      if (!fixed) left++;
    }
    if (left === 0) return 0;
  }
  return pairs.filter((p) => bad(p.juniorAppId, p.seniorAppId)).length;
}

export const mathRng: Rng = (n) => Math.floor(Math.random() * n);

export function shuffle<T>(arr: readonly T[], rng: Rng): T[] {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = rng(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

const suffixOf = (p: MatchPerson, digits: number) =>
  p.studentId && p.studentId.length >= digits ? p.studentId.slice(-digits) : null;

/** binary max-heap ตาม "ที่ว่างเหลือ" (ถ้าเท่ากันใช้ลำดับสุ่ม tie) */
type Slot = { idx: number; left: number; tie: number };
class SlotHeap {
  private h: Slot[] = [];
  private readonly less: (a: Slot, b: Slot) => boolean;
  constructor(less: (a: Slot, b: Slot) => boolean) {
    this.less = less;
  }
  push(x: { idx: number; left: number; tie: number }) {
    this.h.push(x);
    let i = this.h.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (!this.less(this.h[p], this.h[i])) break;
      [this.h[p], this.h[i]] = [this.h[i], this.h[p]];
      i = p;
    }
  }
  pop() {
    const top = this.h[0];
    const last = this.h.pop()!;
    if (this.h.length && top) {
      this.h[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let m = i;
        if (l < this.h.length && this.less(this.h[m], this.h[l])) m = l;
        if (r < this.h.length && this.less(this.h[m], this.h[r])) m = r;
        if (m === i) break;
        [this.h[m], this.h[i]] = [this.h[i], this.h[m]];
        i = m;
      }
    }
    return top;
  }
  get size() {
    return this.h.length;
  }
}

export function computeMatches(
  juniorsIn: readonly MatchPerson[],
  seniorsIn: readonly MatchPerson[],
  strategy: MatchStrategy,
  opts: { suffixDigits?: number; rng?: Rng; existingCounts?: ReadonlyMap<number, number>; avoid?: AvoidMap } = {}
): MatchResult {
  const rng = opts.rng ?? mathRng;
  const digits = Math.min(6, Math.max(1, opts.suffixDigits ?? 2));
  const J = juniorsIn.length;
  const S = seniorsIn.length;
  if (S === 0 || J === 0) {
    return { pairs: [], stats: { juniors: J, seniors: S, minPerSenior: 0, maxPerSenior: 0, sameLine: 0, unmatchedSeniors: S } };
  }

  const juniors = shuffle(juniorsIn, rng);
  const seniors = shuffle(seniorsIn, rng);
  // จำนวนน้องที่พี่แต่ละคนมีอยู่แล้ว (ใช้ตอนเติมเฉพาะน้องที่ยังไม่มีพี่ เพื่อเติมให้พี่ที่มีน้องน้อยที่สุดก่อน)
  const existing = seniors.map((s) => Math.max(0, Math.floor(opts.existingCounts?.get(s.appId) ?? 0)));
  const cap = new Array<number>(S).fill(0);
  if (existing.every((c) => c === 0)) {
    const base = Math.floor(J / S);
    const extra = J % S;
    // หลังสุ่มลำดับพี่แล้ว: extra คนแรกรับได้ base+1 ที่เหลือ base (สุ่มว่าใครได้เพิ่ม → ยุติธรรม)
    for (let i = 0; i < S; i++) cap[i] = base + (i < extra ? 1 : 0);
  } else {
    // Water-filling: เติมที่ว่างให้กลุ่มพี่ที่มีน้องน้อยที่สุดก่อนทีละระดับ
    const order = seniors.map((_, i) => i).sort((a, b) => existing[a] - existing[b]);
    let rem = J;
    let level = existing[order[0]];
    let width = 1;
    while (rem > 0) {
      while (width < S && existing[order[width]] <= level) width++;
      const nextLevel = width < S ? existing[order[width]] : Infinity;
      const diff = nextLevel - level;
      const fullSteps = diff === Infinity ? Math.floor(rem / width) : Math.min(diff, Math.floor(rem / width));
      if (fullSteps > 0) {
        level += fullSteps;
        rem -= fullSteps * width;
      } else {
        break;
      }
    }
    // สุ่มผู้ได้ +1 ในระดับเดียวกันอย่างยุติธรรม
    const plateau = shuffle(order.slice(0, width), rng);
    const bonusSet = new Set(plateau.slice(0, rem));
    for (let p = 0; p < width; p++) {
      const idx = order[p];
      cap[idx] = Math.max(0, level + (bonusSet.has(idx) ? 1 : 0) - existing[idx]);
    }
  }
  const assigned = new Array<number>(S).fill(0);
  const pairs: MatchResult['pairs'] = [];
  let sameLine = 0;

  const tie = seniors.map(() => rng(1 << 30));
  const byLeft = (a: { left: number; tie: number }, b: { left: number; tie: number }) =>
    a.left !== b.left ? a.left < b.left : a.tie < b.tie;

  if (strategy === 'code-line') {
    // ถังของพี่ตามเลขท้าย → heap ตามที่ว่างเหลือในแต่ละถัง
    const buckets = new Map<string, SlotHeap>();
    seniors.forEach((s, i) => {
      const k = suffixOf(s, digits);
      if (!k || cap[i] === 0) return;
      if (!buckets.has(k)) buckets.set(k, new SlotHeap(byLeft));
      buckets.get(k)!.push({ idx: i, left: cap[i], tie: tie[i] });
    });
    const rest: MatchPerson[] = [];
    for (const j of juniors) {
      const k = suffixOf(j, digits);
      const heap = k ? buckets.get(k) : undefined;
      let placed = false;
      while (heap && heap.size) {
        const top = heap.pop()!;
        if (assigned[top.idx] >= cap[top.idx]) continue;
        assigned[top.idx]++;
        pairs.push({ juniorAppId: j.appId, seniorAppId: seniors[top.idx].appId });
        sameLine++;
        if (assigned[top.idx] < cap[top.idx]) heap.push({ idx: top.idx, left: cap[top.idx] - assigned[top.idx], tie: tie[top.idx] });
        placed = true;
        break;
      }
      if (!placed) rest.push(j);
    }
    // ที่เหลือ: กระจายให้พี่ที่ยังว่างมากที่สุดก่อน
    const global = new SlotHeap(byLeft);
    seniors.forEach((_, i) => assigned[i] < cap[i] && global.push({ idx: i, left: cap[i] - assigned[i], tie: tie[i] }));
    for (const j of rest) {
      const top = global.pop();
      if (!top) break;
      assigned[top.idx]++;
      pairs.push({ juniorAppId: j.appId, seniorAppId: seniors[top.idx].appId });
      if (assigned[top.idx] < cap[top.idx]) global.push({ idx: top.idx, left: cap[top.idx] - assigned[top.idx], tie: tie[top.idx] });
    }
  } else {
    // random: วนแจกตามลำดับพี่ที่สุ่มแล้ว (round-robin) — ได้สัดส่วนเท่ากันพอดี
    let si = 0;
    for (const j of juniors) {
      while (assigned[si % S] >= cap[si % S]) si++;
      const idx = si % S;
      assigned[idx]++;
      pairs.push({ juniorAppId: j.appId, seniorAppId: seniors[idx].appId });
      si++;
    }
  }

  // ไม่ให้น้องได้พี่ที่ต้องหลีกเลี่ยง (สลับพี่ระหว่างน้อง → จำนวนต่อพี่เท่าเดิม)
  let avoidedLeft: number | undefined;
  if (opts.avoid && opts.avoid.size > 0) {
    avoidedLeft = repairAvoided(pairs, opts.avoid, rng);
    if (strategy === 'code-line') {
      const jSuf = new Map(juniors.map((j) => [j.appId, suffixOf(j, digits)]));
      const sSuf = new Map(seniors.map((s) => [s.appId, suffixOf(s, digits)]));
      sameLine = pairs.filter((p) => {
        const k = jSuf.get(p.juniorAppId);
        return k != null && k === sSuf.get(p.seniorAppId);
      }).length;
    }
  }

  const counts = assigned.map((a, i) => existing[i] + a);
  return {
    pairs,
    stats: {
      juniors: J,
      seniors: S,
      minPerSenior: Math.min(...counts),
      maxPerSenior: Math.max(...counts),
      sameLine,
      unmatchedSeniors: counts.filter((c) => c === 0).length,
      ...(avoidedLeft !== undefined ? { avoidedLeft } : {}),
    },
  };
}
