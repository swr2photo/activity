import { NextResponse } from 'next/server';
import { getSql, isDbConfigured } from '@/lib/db';
import { coverUrlOf } from '@/lib/signup';
import { normalizePairKind } from '@/lib/signupBuddy';
import { describeEligibility, publicEligibilityRules } from '@/lib/signupEligibility';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET /api/signup — ฟอร์มที่เปิดรับ + ปิดรับแล้วแต่กิจกรรมยังไม่จบ (แสดงเป็นสีเทา) + ที่จะเปิดเร็ว ๆ นี้ */
export async function GET() {
  if (!isDbConfigured()) return NextResponse.json({ forms: [], upcoming: [] });
  try {
    const sql = getSql();
    const [rows, upcoming] = await Promise.all([
      sql`
        select f.slug, f.title, f.description, f.closes_at, f.capacity, f.eligibility, f.cohort, f.id_prefixes,
               f.form->'eligibilityRules' as eligibility_rules,
               f.form->>'pairKind' as pair_kind,
               f.show_count, f.role, f.accent, f.cover_version, f.event_starts_at, f.event_ends_at, f.event_location,
               (select count(*)::int from signup_applications a
                 where a.form_id = f.id and a.status <> 'cancelled' and a.attending) as active
        from signup_forms f
        where f.is_open
          and (f.opens_at is null or f.opens_at <= now())
          and (
            f.closes_at is null or f.closes_at > now()
            -- ปิดรับแล้วแต่กิจกรรมยังไม่สิ้นสุด → ยังแสดงการ์ด (ฝั่ง client ทำให้เป็นสีเทา)
            or (f.event_ends_at is not null and f.event_ends_at > now())
            -- ไม่มีวันจัดกิจกรรม → แสดงต่ออีก 7 วันหลังปิดรับ
            or (f.event_ends_at is null and f.event_starts_at is null and f.closes_at > now() - interval '7 days')
          )
        order by (f.closes_at is not null and f.closes_at <= now()), f.closes_at nulls last, f.created_at desc
        limit 20
      `,
      // ฟอร์มที่จะเปิดรับ — แสดง “เร็ว ๆ นี้” และให้หน้าเว็บดึงใหม่ตรงเวลาเปิดพอดี
      sql`
        select slug, title, opens_at, role from signup_forms
        where is_open and opens_at > now()
        order by opens_at
        limit 5
      `,
    ]);
    const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : null);
    return NextResponse.json(
      {
        nextOpensAt: iso(upcoming[0]?.opens_at),
        forms: rows.map((r: any) => ({
          slug: r.slug,
          title: r.title,
          description: r.description ? String(r.description).slice(0, 220) : null,
          closesAt: iso(r.closes_at),
          capacity: r.capacity,
          active: r.show_count === false ? null : r.active,
          role: r.role,
          pairKind: normalizePairKind(r.pair_kind),
          accent: r.accent,
          eligibility: r.eligibility,
          cohort: r.cohort,
          idPrefixes: r.id_prefixes ?? [],
          eligibilityRules: publicEligibilityRules(r.eligibility_rules),
          eligibilitySummary: describeEligibility({
            eligibility: r.eligibility,
            cohort: r.cohort,
            idPrefixes: r.id_prefixes ?? [],
            rules: publicEligibilityRules(r.eligibility_rules),
          }),
          eventStartsAt: iso(r.event_starts_at),
          eventEndsAt: iso(r.event_ends_at),
          eventLocation: r.event_location ?? null,
          coverUrl: coverUrlOf(r.slug, r.cover_version != null ? Number(r.cover_version) : null),
        })),
        upcoming: upcoming.map((r: any) => ({ slug: r.slug, title: r.title, opensAt: iso(r.opens_at), role: r.role })),
      },
      { headers: { 'Cache-Control': 'public, max-age=0, s-maxage=30, stale-while-revalidate=60' } }
    );
  } catch (err) {
    console.error('[api/signup]', err);
    return NextResponse.json({ forms: [], upcoming: [] });
  }
}
