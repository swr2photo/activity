/**
 * ตัวช่วยกลางสำหรับระบบพี่รหัส/พี่ฉลาก, การดึงชื่อเล่น/ช่องทางติดต่อ และช่วงเวลากรอกคำใบ้แบบแยก
 * ฟังก์ชันบริสุทธิ์ — ใช้ร่วมกันได้ทั้งฝั่งเซิร์ฟเวอร์ หน้าเว็บ และ unit tests
 */
import { guessNicknameQuestionId, type CardContact } from './eventCardDesign.ts';
import { parseContactsFromAnswer } from './contactLinks.ts';
import { formatAnswerForDisplay, type SurveyAnswerValue, type SurveyQuestion } from './surveyModel.ts';

export type PairKind = 'code' | 'raffle';

export type PairLabels = {
  senior: string;
  junior: string;
  pair: string;
};

export function normalizePairKind(raw: unknown): PairKind {
  return raw === 'raffle' ? 'raffle' : 'code';
}

export function pairLabels(kind?: PairKind | null): PairLabels {
  if (kind === 'raffle') {
    return { senior: 'พี่ฉลาก', junior: 'น้องฉลาก', pair: 'สายฉลาก' };
  }
  return { senior: 'พี่รหัส', junior: 'น้องรหัส', pair: 'สายรหัส' };
}

export function buddyRoleLabel(role: 'participant' | 'junior' | 'senior', pairKind?: PairKind | null): string {
  if (role === 'participant') return 'ผู้เข้าร่วม';
  const labels = pairLabels(pairKind);
  return role === 'senior' ? labels.senior : labels.junior;
}

/** ช่วงเวลากรอกคำใบ้ของพี่ฉลาก/พี่รหัส (ตั้งแยกจากเวลารับสมัครได้ + จำกัดชั้นปีที่กรอกคำใบ้ได้) */
/**
 * เลขคิวเฉลยของน้อง (ทั้งงาน) เช่น CS01, CS02 … — วันงานเรียกน้องขึ้นเฉลยตามคิวนี้
 * เรียงตามรหัสนักศึกษาของน้องทุกคนที่จับคู่แล้วในงาน (ดู getEventCsNumbers ฝั่งเซิร์ฟเวอร์)
 */
export function formatCsNo(n: number | null | undefined): string | null {
  if (n == null || !Number.isFinite(n) || n < 1) return null;
  return `CS${String(Math.floor(n)).padStart(2, '0')}`;
}

/** จัดลำดับคิว: เรียงตามรหัสนักศึกษา (ไม่มีรหัสไว้ท้าย) แล้วตามเลขใบสมัคร → Map<appId, เลขคิว> */
export function assignCsNumbers(juniors: Array<{ appId: number; studentId: string | null }>): Map<number, number> {
  const sorted = [...juniors].sort((a, b) => {
    const sa = a.studentId ?? '';
    const sb = b.studentId ?? '';
    if (!sa !== !sb) return sa ? -1 : 1;
    return sa.localeCompare(sb) || a.appId - b.appId;
  });
  return new Map(sorted.map((j, i) => [j.appId, i + 1]));
}

/**
 * เลข CS เมื่อแอดมินล็อกไว้แล้ว (เขียนลงป้ายชื่อไปแล้ว ห้ามเลื่อน)
 * - น้องที่ล็อกไว้ใช้เลขเดิมเสมอ
 * - น้องที่จับคู่เพิ่มทีหลังได้เลขต่อท้ายเลขสูงสุดที่ล็อกไว้ (เรียงตามรหัสนักศึกษา)
 * - น้องที่หลุดจากการจับคู่ไม่ถูกแทนที่ (เว้นเลขไว้ ป้ายของคนอื่นยังถูกต้อง)
 */
export function mergeCsLocks(
  juniors: Array<{ appId: number; studentId: string | null }>,
  locks: ReadonlyMap<number, number>
): Map<number, number> {
  if (!locks.size) return assignCsNumbers(juniors);
  const out = new Map<number, number>();
  const fresh: Array<{ appId: number; studentId: string | null }> = [];
  for (const j of juniors) {
    const n = locks.get(j.appId);
    if (n) out.set(j.appId, n);
    else fresh.push(j);
  }
  let next = Math.max(0, ...locks.values()) + 1;
  for (const [appId] of [...assignCsNumbers(fresh)].sort((a, b) => a[1] - b[1])) out.set(appId, next++);
  return out;
}

export type ClueWindow = {
  /** true = แยกช่วงเวลากรอกคำใบ้ออกจากการลงทะเบียน (กรอกได้แม้ฟอร์มรับสมัครปิดไปแล้ว) */
  separate: boolean;
  /** เปิด/ปิดส่วนคำใบ้ด้วยมือเมื่อ separate = true */
  isOpen: boolean;
  opensAt: string | null;
  closesAt: string | null;
  /** จำกัดรหัสรุ่นที่ให้กรอกคำใบ้ เช่น ["68"] = เฉพาะปี 2 ([] = ทุกชั้นปีในฟอร์ม) */
  allowedPrefixes: string[];
};

export const DEFAULT_CLUE_WINDOW: ClueWindow = {
  separate: false,
  isOpen: false,
  opensAt: null,
  closesAt: null,
  allowedPrefixes: [],
};

const toIsoOrNull = (v: unknown): string | null => {
  if (v === null || v === undefined || v === '') return null;
  const d = new Date(String(v));
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
};

export function normalizeClueWindow(raw: unknown): ClueWindow {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const allowedPrefixes = Array.isArray(o.allowedPrefixes)
    ? Array.from(
        new Set(
          o.allowedPrefixes
            .map((x) => String(x ?? '').trim())
            .filter((x) => /^\d{1,6}$/.test(x))
        )
      ).slice(0, 12)
    : [];
  return {
    separate: o.separate === true,
    isOpen: o.isOpen === true,
    opensAt: toIsoOrNull(o.opensAt),
    closesAt: toIsoOrNull(o.closesAt),
    allowedPrefixes,
  };
}

export function hasCustomClueWindow(w: ClueWindow): boolean {
  return w.separate || w.isOpen || Boolean(w.opensAt) || Boolean(w.closesAt) || w.allowedPrefixes.length > 0;
}

/** ตรวจว่ารหัสนักศึกษานี้อยู่ในชั้นปีที่กำหนดให้กรอกคำใบ้หรือไม่ (allowedPrefixes ว่าง = ทุกชั้นปี) */
export function canStudentSubmitClues(
  clueWindow: Pick<ClueWindow, 'allowedPrefixes'> | null | undefined,
  studentId: string | null | undefined
): boolean {
  const prefixes = clueWindow?.allowedPrefixes;
  if (!prefixes || prefixes.length === 0) return true;
  const sid = String(studentId ?? '').trim();
  if (!sid) return false;
  return prefixes.some((p) => sid.startsWith(p));
}

export type ClueWindowStatus = 'none' | 'with_form' | 'upcoming' | 'open' | 'closed' | 'not_applicable';

/** คำนวณสถานะหน้าต่างกรอกคำใบ้ ณ เวลานั้น */
export function computeClueWindowStatus(
  clueWindow: ClueWindow | null | undefined,
  clueQuestionIds: readonly string[],
  now = Date.now(),
  studentId?: string | null
): ClueWindowStatus {
  if (!clueQuestionIds.length) return 'none';
  if (studentId !== undefined && !canStudentSubmitClues(clueWindow, studentId)) return 'not_applicable';
  if (!clueWindow?.separate) return 'with_form';
  if (!clueWindow.isOpen) return 'closed';
  if (clueWindow.opensAt && now < Date.parse(clueWindow.opensAt)) return 'upcoming';
  if (clueWindow.closesAt && now > Date.parse(clueWindow.closesAt)) return 'closed';
  return 'open';
}

const CONTACT_QUESTION_RE =
  /instagram|\big\b|ไอจี|\bline\b|ไลน์|facebook|\bfb\b|เฟซ|เฟส|tiktok|ติ๊กต็อก|ช่องทาง|ติดต่อ|โทร|\bphone\b|\btel\b|contact|social|discord|twitter|\bx\b/i;

/**
 * ดึงชื่อเล่นและช่องทางการติดต่อจากคำตอบของใบสมัคร (อิงตามคำถามของฟอร์มนั้น)
 * ข้ามคำถามคำใบ้ (excludeIds) เพื่อไม่ให้ข้อมูลคำใบ้หลุดมาเป็นช่องทางติดต่อ
 */
export function extractPersonExtras(
  questions: readonly SurveyQuestion[],
  answers: Record<string, SurveyAnswerValue> | null | undefined,
  otherAnswers: Record<string, string> | null | undefined,
  excludeIds: readonly string[] = []
): { nickname: string | null; contacts: CardContact[] } {
  const ans = answers || {};
  const other = otherAnswers || {};
  const excluded = new Set(excludeIds);

  const nickQid = guessNicknameQuestionId(questions.filter((q) => !excluded.has(q.id)));
  const nickQ = nickQid ? questions.find((q) => q.id === nickQid) : undefined;
  const nickname = nickQ ? formatAnswerForDisplay(nickQ, ans[nickQ.id], other[nickQ.id]).trim() || null : null;

  const contacts: CardContact[] = [];
  const seen = new Set<string>();
  for (const q of questions) {
    if (excluded.has(q.id) || q.id === nickQid) continue;
    if (q.type !== 'text' && q.type !== 'textarea' && q.type !== 'tel' && q.type !== 'email') continue;
    if (q.type === 'text' || q.type === 'textarea') {
      if (!CONTACT_QUESTION_RE.test(q.question)) continue;
    }
    const raw = formatAnswerForDisplay(q, ans[q.id], other[q.id]).trim();
    if (!raw) continue;
    const parsed = parseContactsFromAnswer(q.question, raw);
    for (const c of parsed) {
      const key = `${c.platform}:${c.copyValue.toLowerCase()}`;
      if (seen.has(key)) continue;
      seen.add(key);
      contacts.push({
        label: c.label,
        value: c.value,
        platform: c.platform,
        href: c.href,
        copyValue: c.copyValue,
      });
      if (contacts.length >= 6) break;
    }
    if (contacts.length >= 6) break;
  }

  return { nickname, contacts };
}

/**
 * สร้างข้อมูลจำลองผลจับคู่ + ช่องทางติดต่อ (IG / Facebook / LINE / โทร) สำหรับทดสอบดู UI เท่านั้น
 * ไม่บันทึกลงฐานข้อมูลและไม่กระทบชีตรวม
 */
export function buildDemoMatch(
  role: 'junior' | 'senior',
  pairKind: PairKind = 'raffle',
  demoPhotoUrl: string | null = null
) {
  const toCardContacts = (question: string, raw: string): CardContact[] =>
    parseContactsFromAnswer(question, raw).map((c) => ({
      label: c.label,
      value: c.value,
      platform: c.platform,
      href: c.href,
      copyValue: c.copyValue,
    }));

  if (role === 'senior') {
    return {
      role: 'senior' as const,
      pairKind,
      published: true,
      isDemo: true,
      juniors: [
        {
          name: 'นางสาวฟ้าใส ตัวอย่าง',
          studentId: '6910219001',
          nickname: 'ฟ้า',
          photoUrl: demoPhotoUrl,
          contacts: toCardContacts('instagram user', 'IG: doralaikon_th'),
          // ตัวอย่าง: น้องคนแรกเช็กอินแล้ว คนอื่นยังไม่มา
          checkedInAt: new Date(Date.now() - 25 * 60_000).toISOString(),
        },
        {
          name: 'นายธนกฤต ทดสอบ',
          studentId: '6910219002',
          nickname: 'กฤต',
          photoUrl: null,
          contacts: toCardContacts('ช่องทางการติดต่อ เช่น instagram facebook', 'FB: https://www.facebook.com/psuscc'),
        },
        {
          name: 'นางสาวมินตรา สมมุติ',
          studentId: '6910219003',
          nickname: 'มิน',
          photoUrl: null,
          contacts: toCardContacts(
            'ช่องทางการติดต่อ เช่น instagram facebook',
            'FB: มินตรา สมมุติ, Line ID: mintra_demo, เบอร์: 0812345678'
          ),
        },
      ],
    };
  }

  return {
    role: 'junior' as const,
    pairKind,
    published: true,
    isDemo: true,
    revealAt: null,
    senior: {
      name: 'นายวีรชาติ แก้วขำ',
      studentId: '6710210317',
      nickname: 'เกม',
      photoUrl: demoPhotoUrl,
      contacts: toCardContacts('ช่องทางการติดต่อ เช่น instagram facebook', 'IG: doralaikon_th, FB: Weerachat Kaewkham'),
      clues: [
        { question: 'คำใบ้น้องฉลาก', answer: 'อยู่ปี 3 สาขาวิทยาการคอมพิวเตอร์ ชอบเขียนเว็บและถ่ายรูป' },
        { question: 'จุดสังเกตในวันงาน', answer: 'มักถือกล้องหรือแล็ปท็อปอยู่แถวโต๊ะลงทะเบียน' },
      ],
    },
  };
}
