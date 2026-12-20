import { after, NextRequest, NextResponse } from 'next/server';
import { ApiAuthError, verifyAdminToken } from '@/lib/apiAuth';
import { DbNotConfiguredError } from '@/lib/db';
import {
  checkinSummary,
  listCheckinEvents,
  listCheckinRoster,
  scanCheckIn,
  undoCheckIn,
  type CheckinScope,
} from '@/lib/checkin';
import { triggerEventSheetAutoSyncByAppId } from '@/lib/googleSheetsSync';
import { syncSignupCheckinToLinkedActivity } from '@/lib/eventActivityLink';
import { maskIdsInText, maskName, maskStudentId } from '@/lib/pdpaMask';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function readScope(formId: unknown, eventKey: unknown): CheckinScope {
  const f = typeof formId === 'string' && UUID_RE.test(formId) ? formId : null;
  const e = typeof eventKey === 'string' && eventKey.trim() ? eventKey.trim().slice(0, 100) : null;
  return { formId: f, eventKey: f ? null : e };
}

/** โหมดตู้เช็กอิน (จอสาธารณะ): ส่งเฉพาะชื่อ/รหัสที่ปิดบังแล้ว — เครื่องตู้ไม่ได้รับข้อมูลเต็มเลย (PDPA) */
type MaskablePerson = { name: string; studentId: string | null; appId: number };
function maskPerson<T extends MaskablePerson>(p: T): T {
  return { ...p, name: maskName(p.name), studentId: maskStudentId(p.studentId) };
}

const fail = (err: unknown) => {
  if (err instanceof ApiAuthError) {
    return NextResponse.json({ error: 'ไม่มีสิทธิ์สแกนเช็กอิน' }, { status: err.status });
  }
  if (err instanceof DbNotConfiguredError) {
    return NextResponse.json({ error: 'ยังไม่ได้ตั้งค่าฐานข้อมูล' }, { status: 503 });
  }
  console.error('[api/admin/checkin]', err);
  return NextResponse.json({ error: 'เกิดข้อผิดพลาด' }, { status: 500 });
};

/** GET ?formId=|eventKey= — รายการงาน + สถิติ + เช็กอินล่าสุด (&list=1 คืนใบรายชื่อพร้อมรหัสสแกนสำหรับแอดมินพิมพ์บาร์โค้ด) */
export async function GET(req: NextRequest) {
  try {
    await verifyAdminToken(req, { requiredPermission: 'checkin_scan' });
    const sp = req.nextUrl.searchParams;
    const scope = readScope(sp.get('formId'), sp.get('eventKey'));
    if (sp.get('list') === '1' && sp.get('mask') !== '1') {
      const roster = await listCheckinRoster(scope);
      return NextResponse.json({ roster }, { headers: { 'Cache-Control': 'no-store' } });
    }
    const [events, summary] = await Promise.all([listCheckinEvents(), checkinSummary(scope)]);
    if (sp.get('mask') === '1') {
      return NextResponse.json(
        { events, ...summary, recent: summary.recent.map(maskPerson) },
        { headers: { 'Cache-Control': 'no-store' } }
      );
    }
    return NextResponse.json({ events, ...summary });
  } catch (err) {
    return fail(err);
  }
}

/** POST { code, formId?, eventKey?, force? } — สแกนแล้วเช็กอินทันที */
export async function POST(req: NextRequest) {
  try {
    const admin = await verifyAdminToken(req, { requiredPermission: 'checkin_scan' });
    const body = await req.json().catch(() => ({}));
    const code = typeof body?.code === 'string' ? body.code : '';
    if (!code.trim()) return NextResponse.json({ error: 'ไม่มีข้อมูลที่สแกน' }, { status: 400 });
    const result = await scanCheckIn(code, readScope(body?.formId, body?.eventKey), admin, {
      force: body?.force === true && body?.mask !== true,
    });
    // บัตรพิเศษ (appId ติดลบ) ที่ผูกใบสมัครไว้ → ซิงก์ใบสมัครที่ถูกเช็กอินไปพร้อมกัน
    const checkedAppId = (result.person?.appId ?? 0) > 0 ? result.person!.appId : (result.linkedAppId ?? 0);
    if (result.kind === 'ok' && checkedAppId > 0) {
      after(async () => {
        await Promise.all([
          triggerEventSheetAutoSyncByAppId(checkedAppId),
          syncSignupCheckinToLinkedActivity(checkedAppId),
        ]);
      });
    }
    if (body?.mask === true) {
      return NextResponse.json({
        ...result,
        message: maskIdsInText(result.message),
        person: result.person ? maskPerson(result.person) : undefined,
      });
    }
    return NextResponse.json(result);
  } catch (err) {
    return fail(err);
  }
}

/** DELETE { appId } — ยกเลิกการเช็กอิน */
export async function DELETE(req: NextRequest) {
  try {
    const admin = await verifyAdminToken(req, { requiredPermission: 'checkin_scan' });
    const body = await req.json().catch(() => ({}));
    const appId = Number(body?.appId);
    if (!Number.isSafeInteger(appId) || appId === 0) {
      return NextResponse.json({ error: 'ข้อมูลไม่ถูกต้อง' }, { status: 400 });
    }
    // appId ติดลบ = บัตรพิเศษ (STAFF ฯลฯ)
    const ok = await undoCheckIn(appId, admin);
    if (ok && appId > 0) after(() => triggerEventSheetAutoSyncByAppId(appId));
    return NextResponse.json({ ok });
  } catch (err) {
    return fail(err);
  }
}
