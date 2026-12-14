import { NextResponse } from 'next/server';
import { getSql, isDbConfigured } from '@/lib/db';
import { coverUrlOf } from '@/lib/signup';
import { normalizePairKind } from '@/lib/signupBuddy';
import { describeEligibility, publicEligibilityRules } from '@/lib/signupEligibility';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** จำนวนงานที่ผ่านไปแล้วที่ยังแสดงเป็นการ์ดสีเทา (ล่าสุดก่อน ภายใน 1 ปี) */
const PAST_LIMIT = 12;

/**
 * GET /api/signup — ฟอร์มบนหน้า /signup
 * - เปิดรับอยู่ / ปิดรับแล้วแต่กิจกรรมยังไม่จบ / กิจกรรมผ่านไปแล้ว (ฝั่ง client แสดงสองแบบหลังเป็นการ์ดสีเทา)
 * - ที่จะเปิดเร็ว ๆ นี้ (upcoming)
 * "สิ้นสุด" = event_ends_at → event_starts_at + 1 วัน → closes_at + 7 วัน (ตรงกับ signupEndedAt ฝั่ง client)
 */
export async function GET() {
  if (!isDbConfigured()) return NextResponse.json({ forms: [], upcoming: [] });
  try {
    const sql = getSql();
    const [rows, upcoming] = await Promise.all([
      sql`
        with base as (
          select f.*,
                 coalesce(f.event_ends_at, f.event_starts_at + interval '1 day', f.closes_at + interval '7 days') as ended_at
          from signup_forms f
          where f.is_open
            and (f.opens_at is null or f.opens_at <= now())
        ), ranked as (
          select b.*,
                 (b.closes_at is not null and b.closes_at <= now() and b.ended_at <= now()) as is_past
          from base b
        ), picked as (
          select r.*, row_number() over (partition by r.is_past order by
                   case when r.is_past then r.ended_at end desc,
                   r.closes_at nulls last, r.created_at desc) as rn
          from ranked r
          where not r.is_past or r.ended_at > now() - interval '365 days'
        )
        select p.slug, p.title, p.description, p.closes_at, p.capacity, p.eligibility, p.cohort, p.id_prefixes,
               p.form->'eligibilityRules' as eligibility_rules,
               p.form->>'pairKind' as pair_kind,
               p.show_count, p.role, p.accent, p.cover_version, p.event_starts_at, p.event_ends_at, p.event_location, p.event_room,
               (select count(*)::int from signup_applications a
                 where a.form_id = p.id and a.status <> 'cancelled' and a.attending) as active
        from picked p
        where (not p.is_past and p.rn <= 20) or (p.is_past and p.rn <= ${PAST_LIMIT})
        order by p.is_past, p.rn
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
          eventRoom: r.event_room ?? null,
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
