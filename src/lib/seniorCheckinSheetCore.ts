/**
 * โครงสร้างข้อมูล "ชีตสถานะเช็กอินน้องฉลาก (สำหรับพี่ฉลาก)" แบบฟังก์ชันบริสุทธิ์ (ทดสอบได้โดยไม่ต้องต่อ DB/Google)
 *
 * กติกาความปลอดภัย (Spoiler-free):
 * - ไม่แสดงชื่อ รหัสนักศึกษา หรือข้อมูลติดต่อของพี่ฉลากเลย
 * - พี่ฉลากตรวจสถานะน้องของตนเองได้จากรหัส CS (ตามประกาศ) หรือชื่อน้อง (จากชีตส่วนตัว)
 */
import { formatCsNo } from './signupBuddy.ts';

export const SENIOR_CHECKIN_KEY_SUFFIX = ':senior-checkin';

export function seniorCheckinSyncKey(eventKey: string): string {
  const clean = eventKey.trim();
  return clean.endsWith(SENIOR_CHECKIN_KEY_SUFFIX) ? clean : `${clean}${SENIOR_CHECKIN_KEY_SUFFIX}`;
}

export function isSeniorCheckinSyncKey(eventKey: string): boolean {
  return eventKey.endsWith(SENIOR_CHECKIN_KEY_SUFFIX);
}

export type SeniorCheckinJuniorInput = {
  csNo: number | null;
  studentId: string | null;
  title: string | null;
  firstName: string | null;
  lastName: string | null;
  nickname: string | null;
  checkedInAt: string | null;
};

export type SeniorCheckinTabKey = 'summary' | 'absent' | 'present' | 'all';

export type SeniorCheckinTabSpec = {
  key: SeniorCheckinTabKey;
  prefix: string;
  title: string;
  rows: (string | number)[][];
  colCount: number;
  frozenRowCount: number;
};

export type SeniorCheckinWorkbook = {
  updatedAtBkk: string;
  total: number;
  presentCount: number;
  absentCount: number;
  tabs: Record<SeniorCheckinTabKey, SeniorCheckinTabSpec>;
};

export const HOUSE_DEFS = [
  { no: 1, name: 'บ้าน 1 (แดง)', range: 'CS01–CS20', min: 1, max: 20 },
  { no: 2, name: 'บ้าน 2 (น้ำเงิน)', range: 'CS21–CS40', min: 21, max: 40 },
  { no: 3, name: 'บ้าน 3 (เขียว)', range: 'CS41–CS60', min: 41, max: 60 },
  { no: 4, name: 'บ้าน 4 (เหลือง)', range: 'CS61–CS80', min: 61, max: 80 },
  { no: 5, name: 'บ้าน 5 (ส้ม)', range: 'CS81–CS100', min: 81, max: 100 },
  { no: 6, name: 'บ้าน 6 (ม่วง)', range: 'CS101–CS122', min: 101, max: Number.POSITIVE_INFINITY },
] as const;

export function houseForCsNo(csNo: number | null): { no: number; name: string } {
  if (csNo == null || !Number.isFinite(csNo) || csNo < 1) {
    return { no: 0, name: '—' };
  }
  const found = HOUSE_DEFS.find((h) => csNo >= h.min && csNo <= h.max) ?? HOUSE_DEFS[HOUSE_DEFS.length - 1];
  return { no: found.no, name: found.name };
}

export function formatThaiFullName(
  title: string | null | undefined,
  firstName: string | null | undefined,
  lastName: string | null | undefined
): string {
  const t = (title || '').trim();
  const f = (firstName || '').trim();
  const l = (lastName || '').trim();
  if (t && f) return `${t}${f} ${l}`.trim();
  return [t, f, l].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
}

export function formatBkkTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return (
    new Intl.DateTimeFormat('th-TH', {
      timeZone: 'Asia/Bangkok',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).format(d) + ' น.'
  );
}

export function formatBkkDateTime(d: Date): string {
  return (
    new Intl.DateTimeFormat('th-TH', {
      timeZone: 'Asia/Bangkok',
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(d) + ' น.'
  );
}

function pct(part: number, total: number): string {
  if (total <= 0) return '0.0%';
  return `${((part / total) * 100).toFixed(1)}%`;
}

export function buildSeniorCheckinWorkbook(input: {
  juniors: readonly SeniorCheckinJuniorInput[];
  now?: Date;
}): SeniorCheckinWorkbook {
  const now = input.now ?? new Date();
  const updatedAtBkk = formatBkkDateTime(now);

  const sorted = [...input.juniors]
    .sort((a, b) => {
      const ca = a.csNo ?? Number.MAX_SAFE_INTEGER;
      const cb = b.csNo ?? Number.MAX_SAFE_INTEGER;
      if (ca !== cb) return ca - cb;
      return (a.studentId ?? '').localeCompare(b.studentId ?? '');
    })
    .map((j) => {
      const cs = formatCsNo(j.csNo) ?? '—';
      const house = houseForCsNo(j.csNo);
      const checkedIn = Boolean(j.checkedInAt);
      return {
        csNo: j.csNo,
        cs,
        houseNo: house.no,
        houseName: house.name,
        studentId: (j.studentId || '').trim(),
        fullName: formatThaiFullName(j.title, j.firstName, j.lastName),
        nickname: (j.nickname || '').trim(),
        checkedIn,
        timeBkk: checkedIn ? formatBkkTime(j.checkedInAt) : '—',
      };
    });

  const present = sorted.filter((j) => j.checkedIn);
  const absent = sorted.filter((j) => !j.checkedIn);
  const maxCs = sorted.reduce((m, j) => (j.csNo && j.csNo > m ? j.csNo : m), 0);
  const csSpan = maxCs > 0 ? `CS01–${formatCsNo(maxCs)}` : '—';

  const tabAbsentTitle = `ยังไม่เช็กอิน (${absent.length})`;
  const tabPresentTitle = `เช็กอินแล้ว (${present.length})`;
  const tabAllTitle = `ทั้งหมดเรียงตาม CS (${sorted.length})`;

  const summaryRows: (string | number)[][] = [
    ['สถานะเช็กอินน้องฉลาก (สำหรับพี่ฉลาก) — โครงการรับน้องปี 69', '', '', '', '', '', ''],
    [
      `อัปเดตล่าสุด: ${updatedAtBkk} · ซิงก์อัตโนมัติจากระบบเช็กอินหน้างาน (ไม่แสดงชื่อพี่ฉลากเพื่อป้องกันการสปอยล์)`,
      '',
      '',
      '',
      '',
      '',
      '',
    ],
    ['', '', '', '', '', '', ''],
    ['ภาพรวมการเช็กอินน้องฉลาก', 'จำนวน (คน)', 'สัดส่วน', 'หมายเหตุ', '', '', ''],
    ['น้องฉลากทั้งหมด', sorted.length, '100.0%', `รหัส ${csSpan} (6 บ้าน)`, '', '', ''],
    ['✅ เช็กอินแล้ว (มางาน)', present.length, pct(present.length, sorted.length), `ดูรายชื่อทั้งหมดที่แท็บ "${tabPresentTitle}"`, '', '', ''],
    ['❌ ยังไม่เช็กอิน (ยังไม่มา)', absent.length, pct(absent.length, sorted.length), `ดูรายชื่อทั้งหมดที่แท็บ "${tabAbsentTitle}"`, '', '', ''],
    ['', '', '', '', '', '', ''],
    ['สรุปแยกตามบ้าน', 'ช่วงรหัส CS', 'ทั้งหมด', 'เช็กอินแล้ว', 'ยังไม่เช็กอิน', 'อัตราการมา', ''],
  ];

  for (const h of HOUSE_DEFS) {
    const list = sorted.filter((j) => j.houseNo === h.no);
    const cin = list.filter((j) => j.checkedIn).length;
    const cout = list.length - cin;
    const rangeLabel = h.no === 6 && maxCs > 100 ? `CS101–${formatCsNo(maxCs)}` : h.range;
    summaryRows.push([h.name, rangeLabel, list.length, cin, cout, pct(cin, list.length), '']);
  }
  summaryRows.push(['รวมทั้งหมด', csSpan, sorted.length, present.length, absent.length, pct(present.length, sorted.length), '']);
  summaryRows.push(['', '', '', '', '', '', '']);
  summaryRows.push([
    'วิธีดูสำหรับพี่ฉลาก: ใช้รหัส CS ของตัวเอง (จากประกาศ 4 หน้า) หรือค้นหาชื่อน้อง (จากชีตส่วนตัวของพี่) · เฉพาะพี่ฉลากและทีมงานเท่านั้น ห้ามส่งต่อให้น้องฉลาก',
    '',
    '',
    '',
    '',
    '',
    '',
  ]);

  const absentRows: (string | number)[][] = [
    [`รายชื่อน้องฉลากที่ยังไม่เช็กอิน (${absent.length} คน) — อัปเดต ${updatedAtBkk}`, '', '', '', '', '', ''],
    ['ซิงก์อัตโนมัติทันทีเมื่อน้องสแกนเช็กอินหน้างาน (พี่ฉลากเช็กได้จากรหัส CS หรือชื่อน้อง)', '', '', '', '', '', ''],
    ['ลำดับ', 'รหัส CS', 'บ้าน', 'รหัสนักศึกษา', 'ชื่อ–นามสกุลน้อง', 'ชื่อเล่น', 'สถานะ'],
    ...(absent.length > 0
      ? absent.map((j, i) => [i + 1, j.cs, j.houseName, j.studentId, j.fullName, j.nickname, '❌ ยังไม่เช็กอิน'])
      : [['', '—', '—', '—', 'เช็กอินครบทุกคนแล้ว 🎉', '', '✅ ครบแล้ว']]),
  ];

  const presentRows: (string | number)[][] = [
    [`รายชื่อน้องฉลากที่เช็กอินแล้ว (${present.length} คน) — อัปเดต ${updatedAtBkk}`, '', '', '', '', '', '', ''],
    ['เรียงตามรหัส CS เพื่อให้ง่ายต่อการค้นหาของพี่ฉลาก (ซิงก์อัตโนมัติเมื่อมีการเช็กอินเพิ่ม)', '', '', '', '', '', '', ''],
    ['ลำดับ', 'รหัส CS', 'บ้าน', 'รหัสนักศึกษา', 'ชื่อ–นามสกุลน้อง', 'ชื่อเล่น', 'สถานะ', 'เวลาเช็กอิน'],
    ...present.map((j, i) => [i + 1, j.cs, j.houseName, j.studentId, j.fullName, j.nickname, '✅ เช็กอินแล้ว', j.timeBkk]),
  ];

  const allRows: (string | number)[][] = [
    [`รายชื่อน้องฉลากทั้งหมดเรียงตามรหัส CS (${sorted.length} คน) — อัปเดต ${updatedAtBkk}`, '', '', '', '', '', ''],
    [`เช็กอินแล้ว ${present.length} คน · ยังไม่เช็กอิน ${absent.length} คน (แถวสีแดง = ยังไม่เช็กอิน · ซิงก์อัตโนมัติ)`, '', '', '', '', '', ''],
    ['รหัส CS', 'บ้าน', 'สถานะ', 'รหัสนักศึกษา', 'ชื่อ–นามสกุลน้อง', 'ชื่อเล่น', 'เวลาเช็กอิน'],
    ...sorted.map((j) => [j.cs, j.houseName, j.checkedIn ? '✅ เช็กอินแล้ว' : '❌ ยังไม่เช็กอิน', j.studentId, j.fullName, j.nickname, j.timeBkk]),
  ];

  return {
    updatedAtBkk,
    total: sorted.length,
    presentCount: present.length,
    absentCount: absent.length,
    tabs: {
      summary: {
        key: 'summary',
        prefix: 'สรุปเช็กอิน',
        title: 'สรุปเช็กอิน',
        rows: summaryRows,
        colCount: 7,
        frozenRowCount: 0,
      },
      absent: {
        key: 'absent',
        prefix: 'ยังไม่เช็กอิน',
        title: tabAbsentTitle,
        rows: absentRows,
        colCount: 7,
        frozenRowCount: 3,
      },
      present: {
        key: 'present',
        prefix: 'เช็กอินแล้ว',
        title: tabPresentTitle,
        rows: presentRows,
        colCount: 8,
        frozenRowCount: 3,
      },
      all: {
        key: 'all',
        prefix: 'ทั้งหมดเรียงตาม CS',
        title: tabAllTitle,
        rows: allRows,
        colCount: 7,
        frozenRowCount: 3,
      },
    },
  };
}
