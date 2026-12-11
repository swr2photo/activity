import type { Metadata } from 'next';
import { headers } from 'next/headers';
import Link from 'next/link';
import { BadgeCheck, CircleAlert, Clock3, ShieldX } from 'lucide-react';
import { getSql, isDbConfigured } from '@/lib/db';
import { buildCardHolder, getCardDesign, resolveCardPhotoUrl, verifyCardToken } from '@/lib/eventCard';
import { DEFAULT_CARD_DESIGN } from '@/lib/eventCardDesign';
import { mapApplication, mapForm } from '@/lib/signup';
import { buddyRoleLabel } from '@/lib/signupBuddy';
import { formatThai } from '@/lib/datetime';
import EventCard from '@/components/event/EventCard';
import { buildSpecialHolder, getEventBaseDesign, loadSpecialCard, specialCardDesign, specialPhotoUrls, verifySpecialCardToken } from '@/lib/specialCards';
import ContactLinksBar from '@/components/event/ContactLinksBar';
import CheckinPanel from './CheckinPanel';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'ตรวจสอบบัตรเข้างาน | SCC Event',
  robots: { index: false, follow: false },
};

type Props = { params: Promise<{ token: string }> };

type Verdict =
  | { kind: 'invalid'; message: string }
  | {
      kind: 'ok' | 'void' | 'pending' | 'special';
      message: string;
      token: string;
      eventTitle: string;
      name: string;
      studentId: string | null;
      role: string;
      checkedInAt: string | null;
      card: Awaited<ReturnType<typeof buildCardHolder>>;
      design: typeof DEFAULT_CARD_DESIGN;
    };

async function resolveSpecial(token: string, id: number): Promise<Verdict> {
  const sc = await loadSpecialCard(id);
  if (!sc) return { kind: 'invalid', message: 'ไม่พบบัตรนี้ในระบบ (อาจถูกลบไปแล้ว)' };
  const h = await headers();
  const origin = `${h.get('x-forwarded-proto') ?? 'https'}://${h.get('x-forwarded-host') ?? h.get('host')}`;
  const [base, photos] = await Promise.all([
    getEventBaseDesign(sc.eventKey),
    specialPhotoUrls([sc.card], new Map([[sc.type.id, sc.type]])),
  ]);
  const design = specialCardDesign(base, sc.type);
  const card = buildSpecialHolder(sc.card, sc.type, origin, photos.get(sc.card.id) ?? null);
  const label = sc.type.title && sc.type.title !== sc.type.label ? `${sc.type.label} · ${sc.type.title}` : sc.type.label;
  const common = {
    token,
    eventTitle: design.title || sc.eventKey,
    name: sc.card.name,
    studentId: design.showStudentId ? sc.card.studentId || null : null,
    role: sc.card.position ? `${label} · ${sc.card.position}` : label,
    checkedInAt: sc.card.checkedInAt,
    card,
    design,
  };
  if (sc.card.revoked) return { ...common, kind: 'void', message: `บัตร ${sc.type.label} นี้ถูกยกเลิกแล้ว` };
  return { ...common, kind: sc.type.allowCheckin ? 'ok' : 'special', message: `บัตร ${sc.type.label} ถูกต้อง` };
}

async function resolve(token: string): Promise<Verdict> {
  const specialId = verifySpecialCardToken(token);
  if (specialId) {
    if (!isDbConfigured()) return { kind: 'invalid', message: 'ระบบยังไม่พร้อมใช้งาน' };
    return resolveSpecial(token, specialId);
  }
  const appId = verifyCardToken(token);
  if (!appId) return { kind: 'invalid', message: 'บัตรนี้ไม่ถูกต้อง หรือถูกแก้ไข' };
  if (!isDbConfigured()) return { kind: 'invalid', message: 'ระบบยังไม่พร้อมใช้งาน' };

  const sql = getSql();
  const [appRow] = await sql`select * from signup_applications where id = ${appId}`;
  if (!appRow) return { kind: 'invalid', message: 'ไม่พบบัตรนี้ในระบบ (อาจถูกลบไปแล้ว)' };
  const [formRow] = await sql`select * from signup_forms where id = ${appRow.form_id}`;
  if (!formRow) return { kind: 'invalid', message: 'ไม่พบงานของบัตรนี้' };

  const form = mapForm(formRow);
  const app = mapApplication(appRow);
  const cfg = await getCardDesign(form);
  const design = cfg?.design ?? DEFAULT_CARD_DESIGN;
  const h = await headers();
  const origin = `${h.get('x-forwarded-proto') ?? 'https'}://${h.get('x-forwarded-host') ?? h.get('host')}`;
  const [card, photoUrl] = await Promise.all([
    buildCardHolder(form, app, design, origin),
    resolveCardPhotoUrl(design, app.id, { firebaseUid: appRow.firebase_uid, studentId: app.studentId, email: app.email }),
  ]);
  if (card) card.photoUrl = photoUrl;

  const base = {
    token,
    eventTitle: form.title,
    name: `${app.title ?? ''}${app.firstName} ${app.lastName}`.trim(),
    studentId: app.studentId,
    role: card?.roleLabel || buddyRoleLabel(form.role, form.pairKind),
    checkedInAt: app.checkedInAt,
    card,
    design,
  };
  if (app.status === 'cancelled') return { ...base, kind: 'void', message: 'ผู้ถือบัตรยกเลิกการสมัครแล้ว' };
  if (app.status === 'rejected') return { ...base, kind: 'void', message: 'ใบสมัครนี้ไม่ผ่านการอนุมัติ' };
  if (!app.attending) return { ...base, kind: 'void', message: 'ผู้ถือบัตรแจ้งว่าไม่เข้าร่วมงาน' };
  if (design.requireApproved && app.status !== 'approved') return { ...base, kind: 'pending', message: 'ใบสมัครยังรอการอนุมัติ' };
  return { ...base, kind: 'ok', message: 'บัตรถูกต้อง เข้าร่วมงานได้' };
}

const TONE = {
  ok: { icon: BadgeCheck, cls: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300' },
  special: { icon: BadgeCheck, cls: 'border-violet-500/30 bg-violet-500/10 text-violet-700 dark:text-violet-300' },
  pending: { icon: Clock3, cls: 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300' },
  void: { icon: ShieldX, cls: 'border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300' },
  invalid: { icon: CircleAlert, cls: 'border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300' },
} as const;

export default async function CardVerifyPage({ params }: Props) {
  const { token } = await params;
  let v: Verdict;
  try {
    v = await resolve(decodeURIComponent(token));
  } catch (err) {
    console.error('[card/verify]', err);
    v = { kind: 'invalid', message: 'ตรวจสอบบัตรไม่สำเร็จ ลองใหม่อีกครั้ง' };
  }
  const tone = TONE[v.kind];
  const Icon = tone.icon;

  return (
    <main className="min-h-dvh bg-[var(--page-bg)] px-4 pb-16 pt-10 sm:pt-16 text-foreground">
      <div className="mx-auto flex max-w-md flex-col gap-5">
        <div className={`animate-[status-in_0.5s_var(--ease-out-expo)_backwards] flex items-start gap-3 rounded-2xl border p-4 ${tone.cls}`}>
          <Icon className="mt-0.5 h-6 w-6 shrink-0" />
          <div className="min-w-0">
            <p className="text-base font-bold">{v.message}</p>
            {v.kind !== 'invalid' && (
              <p className="mt-0.5 truncate text-sm opacity-80">
                {v.eventTitle} · {v.role}
              </p>
            )}
          </div>
        </div>

        {v.kind !== 'invalid' && (
          <>
            <div className="rounded-2xl border border-border bg-card p-4 shadow-sm">
              <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
                <dt className="text-muted-foreground">ชื่อ</dt>
                <dd className="font-semibold">{v.name}</dd>
                {v.studentId && (
                  <>
                    <dt className="text-muted-foreground">รหัสนักศึกษา</dt>
                    <dd className="font-mono">{v.studentId}</dd>
                  </>
                )}
                <dt className="text-muted-foreground">เช็กอิน</dt>
                <dd>{v.checkedInAt ? formatThai(new Date(v.checkedInAt), { dateStyle: 'medium', timeStyle: 'short' }) : 'ยังไม่เช็กอิน'}</dd>
                {v.card?.contacts && v.card.contacts.length > 0 && (
                  <>
                    <dt className="text-muted-foreground">ช่องทางติดต่อ</dt>
                    <dd>
                      <ContactLinksBar contacts={v.card.contacts} size="sm" />
                    </dd>
                  </>
                )}
              </dl>
              {v.kind === 'ok' && <CheckinPanel token={v.token} initialCheckedInAt={v.checkedInAt} />}
            </div>
            {v.card && <EventCard design={v.design} holder={v.card} downloadable={Boolean(v.card.band) && v.kind !== 'void'} />}
          </>
        )}

        <Link href="/" className="text-center text-sm text-muted-foreground underline-offset-4 hover:underline">
          กลับหน้าหลัก
        </Link>
      </div>
    </main>
  );
}
