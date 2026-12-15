/**
 * ลำดับเรียกเฉลยพี่–น้องฉลาก + ผังยืนเป็นวงกลม (ฟังก์ชันล้วน ทดสอบได้)
 *
 * กติกาหน้างาน:
 * - พี่ที่ได้น้อง 2 คนขึ้นไป เรียกก่อน (เรียงตามคิว CS ที่น้อยที่สุดของกลุ่ม) แล้วจึงเรียกคู่ปกติตามคิว CS
 * - ผังวงกลม: แต่ละ "จุด" คือแนวรัศมีหนึ่งเส้น — น้องคนแรกยืนวงใน น้องคนที่สองยืนวงถัดออกไป พี่ยืนวงนอกสุด
 *   ทุกคนในจุดเดียวกันยืนตรงแนวเดียวกัน พี่จึงหันมาเจอน้องทุกคนของตัวเองได้ทันที
 * - นับเฉพาะคนที่มาจริง (เปิดได้): น้องที่ยังไม่เช็กอินไม่ถูกเรียก, พี่ที่ไม่มาแยกไว้ (น้องเฉลยตามเวลาที่ตั้ง),
 *   กลุ่มที่น้องมาไม่ครบจะกลายเป็นคู่ปกติเอง — ลำดับและผังคำนวณใหม่ทันที
 */

export type RevealPair = {
  pairId: string;
  csNo: number | null;
  juniorName: string;
  nickname: string | null;
  juniorSid: string | null;
  juniorPresent: boolean;
  seniorKey: string;
  seniorName: string;
  seniorSid: string | null;
  seniorPresent: boolean;
};

export type RevealCall = {
  /** ลำดับเรียก 1, 2, 3 … */
  callNo: number;
  /** จุดยืน (แนวรัศมี) 1 … N */
  slot: number;
  /** วงของน้อง: 0 = วงใน, 1 = วงถัดออกไป … */
  ring: number;
  /** พี่คนนี้ได้น้องหลายคน (เรียกก่อน) */
  shared: boolean;
  pair: RevealPair;
};

export type RevealSlot = {
  slot: number;
  shared: boolean;
  seniorName: string;
  seniorSid: string | null;
  calls: RevealCall[];
};

export type RevealPlan = {
  slots: RevealSlot[];
  calls: RevealCall[];
  /** น้องที่ยังไม่มา (ไม่ถูกเรียก) */
  absentJuniors: RevealPair[];
  /** น้องที่มาแล้วแต่พี่ไม่มา — ไม่อยู่ในวง เฉลยชื่อพี่ตามเวลาที่ตั้ง */
  seniorAbsent: RevealPair[];
  sharedSlots: number;
  singleSlots: number;
  /** จำนวนวงของน้องที่ต้องใช้ (ตามจำนวนน้องสูงสุดต่อพี่) */
  juniorRings: number;
};

const byCs = (a: RevealPair, b: RevealPair) =>
  (a.csNo ?? Number.MAX_SAFE_INTEGER) - (b.csNo ?? Number.MAX_SAFE_INTEGER) ||
  String(a.juniorSid ?? '').localeCompare(String(b.juniorSid ?? ''));

export function buildRevealPlan(pairs: readonly RevealPair[], { presentOnly = false }: { presentOnly?: boolean } = {}): RevealPlan {
  const absentJuniors: RevealPair[] = [];
  const seniorAbsent: RevealPair[] = [];
  const groups = new Map<string, RevealPair[]>();

  for (const p of pairs) {
    if (presentOnly && !p.juniorPresent) {
      absentJuniors.push(p);
      continue;
    }
    if (presentOnly && !p.seniorPresent) {
      seniorAbsent.push(p);
      continue;
    }
    const g = groups.get(p.seniorKey);
    if (g) g.push(p);
    else groups.set(p.seniorKey, [p]);
  }

  const list = [...groups.values()].map((g) => g.sort(byCs));
  const shared = list.filter((g) => g.length >= 2).sort((a, b) => byCs(a[0], b[0]));
  const single = list.filter((g) => g.length === 1).sort((a, b) => byCs(a[0], b[0]));

  const slots: RevealSlot[] = [];
  const calls: RevealCall[] = [];
  let callNo = 0;
  for (const g of [...shared, ...single]) {
    const slot = slots.length + 1;
    const isShared = g.length >= 2;
    const slotCalls = g.map((pair, ring) => {
      const c: RevealCall = { callNo: ++callNo, slot, ring, shared: isShared, pair };
      calls.push(c);
      return c;
    });
    slots.push({ slot, shared: isShared, seniorName: g[0].seniorName, seniorSid: g[0].seniorSid, calls: slotCalls });
  }

  return {
    slots,
    calls,
    absentJuniors: absentJuniors.sort(byCs),
    seniorAbsent: seniorAbsent.sort(byCs),
    sharedSlots: shared.length,
    singleSlots: single.length,
    juniorRings: Math.max(1, ...list.map((g) => g.length)),
  };
}

/** ข้อความตำแหน่งสำหรับเขียน/มาร์กบนป้ายชื่อ เช่น "จุด 3 · วงใน" */
export function ringLabel(ring: number, rings: number): string {
  if (rings <= 1 || ring === 0) return 'วงใน';
  if (ring === rings - 1) return 'วงนอก';
  return `วงที่ ${ring + 1}`;
}

/** มุมของจุดที่ n (เริ่มด้านบน หมุนตามเข็มนาฬิกา) หน่วยเรเดียน */
export function slotAngle(slot: number, total: number): number {
  return -Math.PI / 2 + (2 * Math.PI * (slot - 1)) / Math.max(1, total);
}
