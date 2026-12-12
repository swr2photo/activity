'use client';

/**
 * หน้าพิมพ์บัตร (แอดมิน) — บัตรผู้สมัครของฟอร์ม หรือบัตรพิเศษของงาน
 * ?event=<eventKey>&form=<formId>   บัตรผู้สมัคร
 * ?event=<eventKey>&special=1       บัตรพิเศษ (STAFF ฯลฯ)
 *
 * จัดลงกระดาษ A4 ตามขนาดจริง (มม.) ภาพบัตร ~300 dpi, พิมพ์หน้าเดียวหรือสองหน้า (หลังสลับซ้าย-ขวาให้ตรงกัน), มีเส้นตัด
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { ArrowLeft, CheckSquare, Printer, Scissors, Search, Square, WandSparkles } from 'lucide-react';
import { adminAuth } from '@/lib/firebaseAdminClient';
import { adminFetchJson } from '@/lib/adminApiClient';
import { cn } from '@/lib/utils';
import type { CardDesign, CardHolder } from '@/lib/eventCardDesign';
import { specialCardDesign, specialCardHolder, type SpecialCard, type SpecialCardType } from '@/lib/specialCardDesign';
import { PrintSheet, PRINT_SHEET_CSS, renderCardImage } from '@/components/event/print/PrintSheet';
import { backOrder, paginate, PRINT_SIZES, printScale, sheetGrid, type PrintSizeId } from '@/lib/cardPrint';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Progress } from '@/components/ui/progress';
import { Spinner } from '@/components/ui/spinner';

type Entry = {
  key: string;
  name: string;
  sub: string;
  group: string;
  pending: boolean;
  checkedIn: boolean;
  design: CardDesign;
  holder: CardHolder;
};

type ApplicantResp = {
  form: { id: string; title: string; role: string };
  design: CardDesign;
  enabled: boolean;
  people: Array<{ id: number; name: string; studentId: string | null; status: string; pending: boolean; checkedInAt: string | null; holder: CardHolder }>;
};
type SpecialResp = {
  types: SpecialCardType[];
  baseDesign: CardDesign;
  cards: Array<SpecialCard & { verifyUrl: string; photoUrl: string | null }>;
};

type Sides = 'front' | 'both';
type Filter = 'all' | 'ready' | 'notChecked';

const errMsg = (e: unknown, fb: string) => (e instanceof Error && e.message ? e.message : fb);

export default function PrintCardsClient() {
  const sp = useSearchParams();
  const eventKey = sp.get('event') ?? '';
  const formId = sp.get('form') ?? '';
  const special = sp.get('special') === '1';

  const [user, setUser] = useState<User | null | undefined>(undefined);
  useEffect(() => onAuthStateChanged(adminAuth, setUser), []);

  const [title, setTitle] = useState('');
  const [entries, setEntries] = useState<Entry[] | null>(null);
  const [loadError, setLoadError] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [filter, setFilter] = useState<Filter>('all');
  const [group, setGroup] = useState('all');
  const [q, setQ] = useState('');
  const [size, setSize] = useState<PrintSizeId>('cr80');
  const [sides, setSides] = useState<Sides>('front');
  const [cutMarks, setCutMarks] = useState(true);
  const [images, setImages] = useState<Record<string, string>>({});
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const cache = useRef(new Map<string, string>());

  // ── โหลดข้อมูลบัตร ──
  useEffect(() => {
    if (!user || !eventKey) return;
    let alive = true;
    const base = `/api/admin/events/${encodeURIComponent(eventKey)}`;
    const load = special
      ? adminFetchJson<SpecialResp>(`${base}/special-cards`).then((r): [string, Entry[]] => {
          const types = new Map(r.types.map((t) => [t.id, t]));
          const list = r.cards
            .filter((c) => !c.revoked && types.has(c.typeId))
            .map((c) => {
              const t = types.get(c.typeId)!;
              return {
                key: `s${c.id}`,
                name: c.name,
                sub: [t.label, c.position, c.studentId].filter(Boolean).join(' · '),
                group: t.label,
                pending: false,
                checkedIn: Boolean(c.checkedInAt),
                design: specialCardDesign(r.baseDesign, t),
                holder: specialCardHolder(c, t, { verifyUrl: c.verifyUrl, photoUrl: c.photoUrl }),
              };
            });
          return [`บัตรพิเศษ — ${eventKey}`, list];
        })
      : adminFetchJson<ApplicantResp>(`${base}/card/print?formId=${encodeURIComponent(formId)}`).then((r): [string, Entry[]] => [
          r.form.title,
          r.people.map((p) => ({
            key: `a${p.id}`,
            name: p.name,
            sub: [p.studentId, p.pending ? 'รออนุมัติ' : null, p.checkedInAt ? 'เช็กอินแล้ว' : null].filter(Boolean).join(' · '),
            group: 'all',
            pending: p.pending,
            checkedIn: Boolean(p.checkedInAt),
            design: { ...r.design, view3d: false },
            holder: p.holder,
          })),
        ]);
    load.then(
      ([t, list]) => {
        if (!alive) return;
        setTitle(t);
        setEntries(list);
        setSelected(new Set(list.filter((e) => !e.pending).map((e) => e.key)));
      },
      (e: unknown) => alive && setLoadError(errMsg(e, 'โหลดข้อมูลบัตรไม่สำเร็จ'))
    );
    return () => {
      alive = false;
    };
  }, [eventKey, formId, special, user]);

  // คืนหน่วยความจำรูปเมื่อออกจากหน้า
  useEffect(() => {
    const c = cache.current;
    return () => c.forEach((url) => URL.revokeObjectURL(url));
  }, []);

  const groups = useMemo(() => Array.from(new Set((entries ?? []).map((e) => e.group))).filter((g) => g !== 'all'), [entries]);
  const visible = useMemo(() => {
    const s = q.trim().toLowerCase();
    return (entries ?? []).filter(
      (e) =>
        (filter === 'all' || (filter === 'ready' && !e.pending) || (filter === 'notChecked' && !e.checkedIn)) &&
        (group === 'all' || e.group === group) &&
        (!s || `${e.name} ${e.sub}`.toLowerCase().includes(s))
    );
  }, [entries, filter, group, q]);
  const chosen = useMemo(() => (entries ?? []).filter((e) => selected.has(e.key)), [entries, selected]);

  const grid = sheetGrid(size);
  const scale = printScale(size);
  const pages = paginate(chosen, grid.perPage);
  const sheetCount = pages.length * (sides === 'both' ? 2 : 1);
  const imgKey = (e: Entry, side: 'front' | 'back') => `${e.key}|${side}|${scale}`;
  const ready = chosen.length > 0 && chosen.every((e) => images[imgKey(e, 'front')] && (sides === 'front' || images[imgKey(e, 'back')]));

  // ── สร้างรูปบัตร (ทีละใบ ไม่ให้หน้าเว็บค้าง) ──
  const generate = useCallback(async () => {
    const jobs: Array<{ e: Entry; side: 'front' | 'back' }> = [];
    for (const e of chosen) {
      if (!cache.current.has(imgKey(e, 'front'))) jobs.push({ e, side: 'front' });
      if (sides === 'both' && !cache.current.has(imgKey(e, 'back'))) jobs.push({ e, side: 'back' });
    }
    setProgress({ done: 0, total: jobs.length });
    for (let i = 0; i < jobs.length; i++) {
      const { e, side } = jobs[i];
      try {
        cache.current.set(imgKey(e, side), await renderCardImage(e.design, e.holder, side, scale));
      } catch {
        /* ข้ามใบที่สร้างไม่ได้ */
      }
      setProgress({ done: i + 1, total: jobs.length });
      await new Promise((r) => setTimeout(r, 0));
    }
    setImages(Object.fromEntries(cache.current));
    setProgress(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chosen, scale, sides]);

  const toggle = (key: string) =>
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(key)) n.delete(key);
      else n.add(key);
      return n;
    });

  if (user === undefined) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <Spinner size="lg" />
      </div>
    );
  }
  if (!user) {
    return <p className="p-8 text-center text-sm">กรุณาเข้าสู่ระบบผู้ดูแลก่อน แล้วเปิดหน้านี้อีกครั้ง</p>;
  }
  if (!eventKey || (!special && !formId)) {
    return <p className="p-8 text-center text-sm">ลิงก์ไม่ครบ — เปิดหน้านี้จากปุ่ม “พิมพ์บัตร” ในหน้าแอดมิน</p>;
  }

  const sheet = (cells: Array<Entry | null>, side: 'front' | 'back', key: string) => (
    <PrintSheet
      key={key}
      grid={grid}
      cutMarks={cutMarks}
      cells={cells.map((e) => (e ? { key: e.key, label: e.name, src: images[imgKey(e, side)] } : null))}
    />
  );

  return (
    <div className="min-h-screen bg-slate-100 text-slate-900">
      <style>{PRINT_SHEET_CSS}</style>

      {/* แถบหัว */}
      <header className="sticky top-0 z-10 flex flex-wrap items-center gap-3 border-b border-slate-200 bg-white/95 px-4 py-3 backdrop-blur print:hidden">
        <Link href="/admin" className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-sm font-semibold hover:bg-slate-100">
          <ArrowLeft className="h-4 w-4" /> กลับ
        </Link>
        <h1 className="min-w-0 flex-1 truncate text-lg font-extrabold">
          <Printer className="mr-1.5 inline h-5 w-5 text-indigo-600" />
          พิมพ์บัตร {title && <span className="font-semibold text-slate-500">— {title}</span>}
        </h1>
        <span className="text-sm text-slate-500">
          เลือก {chosen.length} ใบ · {sheetCount} หน้า A4
        </span>
        <Button onClick={() => void generate()} disabled={!chosen.length || Boolean(progress)} variant={ready ? 'outline' : 'default'}>
          <WandSparkles className="h-4 w-4" /> {ready ? 'สร้างใหม่' : 'เตรียมหน้าพิมพ์'}
        </Button>
        <Button onClick={() => window.print()} disabled={!ready || Boolean(progress)}>
          <Printer className="h-4 w-4" /> พิมพ์
        </Button>
      </header>

      {progress && (
        <div className="mx-auto max-w-xl px-4 pt-3 print:hidden">
          <Progress value={(progress.done / Math.max(1, progress.total)) * 100} />
          <p className="mt-1 text-center text-xs text-slate-500">
            กำลังสร้างรูปบัตร {progress.done} / {progress.total} — ความละเอียดประมาณ 300 dpi
          </p>
        </div>
      )}

      <div className="grid gap-4 p-4 lg:grid-cols-[340px_minmax(0,1fr)]">
        {/* ตัวเลือก + รายชื่อ */}
        <aside className="space-y-4 print:hidden">
          <section className="space-y-3 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200">
            <h2 className="text-sm font-bold">ขนาดบัตร</h2>
            <div className="space-y-1.5">
              {(Object.keys(PRINT_SIZES) as PrintSizeId[]).map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setSize(k)}
                  className={cn('w-full rounded-xl border px-3 py-2 text-left', size === k ? 'border-indigo-500 bg-indigo-50' : 'border-slate-200 hover:bg-slate-50')}
                >
                  <span className="flex items-center justify-between text-sm font-bold">
                    {PRINT_SIZES[k].label}
                    <span className="text-xs font-semibold text-slate-500">{sheetGrid(k).perPage} ใบ/หน้า</span>
                  </span>
                  <span className="block text-[11px] text-slate-500">{PRINT_SIZES[k].hint}</span>
                </button>
              ))}
            </div>
            <h2 className="pt-1 text-sm font-bold">การพิมพ์</h2>
            <div className="grid grid-cols-2 gap-1.5">
              {(
                [
                  ['front', 'ด้านหน้าอย่างเดียว'],
                  ['both', 'หน้า + หลัง'],
                ] as const
              ).map(([v, label]) => (
                <button
                  key={v}
                  type="button"
                  onClick={() => setSides(v)}
                  className={cn('rounded-lg border px-2 py-1.5 text-xs font-semibold', sides === v ? 'border-indigo-500 bg-indigo-50 text-indigo-700' : 'border-slate-200 hover:bg-slate-50')}
                >
                  {label}
                </button>
              ))}
            </div>
            {sides === 'both' && (
              <p className="rounded-lg bg-amber-50 px-2.5 py-1.5 text-[11px] text-amber-800">
                ตั้งเครื่องพิมพ์เป็น “พิมพ์สองหน้า — พลิกด้านยาว” ด้านหลังจัดสลับซ้าย-ขวาไว้ให้ตรงกับด้านหน้าแล้ว
              </p>
            )}
            <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold">
              <input type="checkbox" checked={cutMarks} onChange={(e) => setCutMarks(e.target.checked)} />
              <Scissors className="h-3.5 w-3.5" /> แสดงเส้นตัดที่มุมบัตร
            </label>
            <p className="text-[11px] text-slate-500">ในหน้าต่างพิมพ์ ให้เลือกกระดาษ A4, ขนาด 100% (ไม่ย่อให้พอดี) และไม่มีขอบกระดาษ</p>
          </section>

          <section className="space-y-3 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold">เลือกบัตร ({selected.size}/{entries?.length ?? 0})</h2>
              <div className="flex gap-1">
                <Button size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={() => setSelected((s) => new Set([...s, ...visible.map((e) => e.key)]))}>
                  <CheckSquare className="h-3.5 w-3.5" /> ทั้งหมด
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-7 px-2 text-xs"
                  onClick={() =>
                    setSelected((s) => {
                      const n = new Set(s);
                      visible.forEach((e) => n.delete(e.key));
                      return n;
                    })
                  }
                >
                  <Square className="h-3.5 w-3.5" /> ไม่เลือก
                </Button>
              </div>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  ['all', 'ทั้งหมด'],
                  ['ready', 'พร้อมใช้ (ไม่รออนุมัติ)'],
                  ['notChecked', 'ยังไม่เช็กอิน'],
                ] as const
              ).map(([v, label]) => (
                <button
                  key={v}
                  type="button"
                  onClick={() => setFilter(v)}
                  className={cn('rounded-full border px-2.5 py-0.5 text-[11px] font-semibold', filter === v ? 'border-indigo-500 bg-indigo-50 text-indigo-700' : 'border-slate-200')}
                >
                  {label}
                </button>
              ))}
              {groups.length > 1 &&
                ['all', ...groups].map((g) => (
                  <button
                    key={`g-${g}`}
                    type="button"
                    onClick={() => setGroup(g)}
                    className={cn('rounded-full border px-2.5 py-0.5 text-[11px] font-semibold', group === g ? 'border-violet-500 bg-violet-50 text-violet-700' : 'border-slate-200')}
                  >
                    {g === 'all' ? 'ทุกประเภท' : g}
                  </button>
                ))}
            </div>
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="ค้นหาชื่อ / รหัส" className="pl-9" />
            </div>
            {loadError ? (
              <p className="text-sm font-semibold text-rose-600">{loadError}</p>
            ) : !entries ? (
              <div className="flex justify-center py-6">
                <Spinner />
              </div>
            ) : (
              <ul className="max-h-[50vh] space-y-0.5 overflow-y-auto pr-1">
                {visible.map((e) => (
                  <li key={e.key}>
                    <label className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-sm hover:bg-slate-50">
                      <input type="checkbox" checked={selected.has(e.key)} onChange={() => toggle(e.key)} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-semibold">{e.name}</span>
                        {e.sub && <span className="block truncate text-[11px] text-slate-500">{e.sub}</span>}
                      </span>
                    </label>
                  </li>
                ))}
                {visible.length === 0 && <li className="py-4 text-center text-xs text-slate-500">ไม่พบบัตร</li>}
              </ul>
            )}
          </section>
        </aside>

        {/* หน้ากระดาษ */}
        <main className="print-root min-w-0">
          {chosen.length === 0 ? (
            <p className="py-20 text-center text-sm text-slate-500 print:hidden">เลือกบัตรที่ต้องการพิมพ์ทางซ้าย</p>
          ) : (
            <>
              {!ready && !progress && (
                <p className="mb-3 rounded-xl bg-indigo-50 px-3 py-2 text-center text-sm text-indigo-800 print:hidden">
                  กด “เตรียมหน้าพิมพ์” เพื่อสร้างรูปบัตรความละเอียดสูง แล้วจึงกดพิมพ์
                </p>
              )}
              {pages.flatMap((page, pi) => [
                sheet(page, 'front', `f${pi}`),
                ...(sides === 'both' ? [sheet(backOrder(page, grid.cols), 'back', `b${pi}`)] : []),
              ])}
            </>
          )}
        </main>
      </div>
    </div>
  );
}
