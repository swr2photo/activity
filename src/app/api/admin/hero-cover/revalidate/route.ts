import { NextRequest, NextResponse } from 'next/server';
import { revalidatePath, revalidateTag } from 'next/cache';
import { ApiAuthError, verifyAdminToken } from '@/lib/apiAuth';
import { invalidateSiteGuardCache } from '@/lib/psuNetworkServer';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** POST /api/admin/hero-cover/revalidate — ล้างแคชปกหน้าแรกและการตั้งค่าสาธารณะทันทีหลังแอดมินบันทึก */
export async function POST(req: NextRequest) {
  try {
    await verifyAdminToken(req, { requiredPermission: 'system_settings' });
    invalidateSiteGuardCache();
    revalidateTag('hero-cover', 'max');
    revalidateTag('site-config', 'max');
    revalidatePath('/');
    revalidatePath('/activities');
    revalidatePath('/register');
    revalidatePath('/maintenance');
    revalidatePath('/api/site-config');
    return NextResponse.json({ ok: true });
  } catch (err) {
    if (err instanceof ApiAuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error('[api/admin/hero-cover/revalidate]', err);
    return NextResponse.json({ error: 'เกิดข้อผิดพลาด' }, { status: 500 });
  }
}
