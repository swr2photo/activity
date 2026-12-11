/**
 * สิทธิ์ทำแบบประเมินหลังกิจกรรม (ใช้ได้ทั้งฝั่งเซิร์ฟเวอร์และหน้าเว็บ)
 * ตามค่าที่แอดมินตั้งใน surveyConfig.sessionEligibility ของกิจกรรมที่มีหลายรอบ:
 *   any      = เช็กอินอย่างน้อย 1 รอบ (ค่าเริ่มต้น)
 *   all      = ต้องเช็กอินครบทุกรอบ
 *   specific = ต้องเช็กอินรอบที่เลือกไว้ใน requiredSessionIds
 */

export type SessionLite = { id?: unknown; name?: unknown };
type Named = { id: string; name: string };

const named = (sessions: readonly SessionLite[] | null | undefined): Named[] =>
  (sessions ?? [])
    .map((s, i) => ({ id: String(s?.id ?? ''), name: String(s?.name ?? '').trim() || `รอบที่ ${i + 1}` }))
    .filter((s) => s.id);

/** รอบที่ต้องเช็กอินก่อนทำแบบประเมิน ตามเงื่อนไขของแอดมิน */
export function requiredSurveySessions(sessions: readonly SessionLite[] | null | undefined, surveyConfig: unknown): Named[] {
  const cfg = (surveyConfig && typeof surveyConfig === 'object' ? surveyConfig : {}) as Record<string, unknown>;
  const all = named(sessions);
  if (cfg.sessionEligibility === 'all') return all;
  if (cfg.sessionEligibility === 'specific') {
    const ids = new Set(Array.isArray(cfg.requiredSessionIds) ? cfg.requiredSessionIds.map(String) : []);
    return all.filter((s) => ids.has(s.id));
  }
  return [];
}

/** รอบที่ต้องเช็กอินแต่ยังไม่ได้เช็กอิน */
export function missingSessions(required: readonly Named[], checkedIn: readonly unknown[] | null | undefined): Named[] {
  const done = new Set((checkedIn ?? []).map((x) => String(x)));
  return required.filter((s) => !done.has(s.id));
}

/** ข้อความแจ้งเมื่อยังเช็กอินไม่ครบ */
export function missingSessionsMessage(missing: Array<{ name: string }>): string {
  const names = missing.map((m) => m.name);
  const shown = names.slice(0, 3).join(', ') + (names.length > 3 ? ` และอีก ${names.length - 3} รอบ` : '');
  return `ต้องเช็กอินกิจกรรมย่อยให้ครบตามที่กำหนดก่อนจึงจะทำแบบประเมินได้ (ยังขาด: ${shown})`;
}
