'use client';

/**
 * ผังวงกลมเฉลยพี่–น้องฉลาก + ลำดับเรียก
 * - พี่ที่ได้น้อง 2 คนขึ้นไปเรียกก่อน (จุดแรก ๆ ด้านบนของวง) แล้วคู่ปกติตามคิว CS
 * - แต่ละจุดคือแนวเดียวกัน: น้องคนแรกวงใน · น้องคนที่สองวงถัดไป · พี่วงนอกสุด
 * - "นับเฉพาะคนที่มาแล้ว": ใช้สถานะเช็กอินจริงคำนวณลำดับ/ผังใหม่ (น้องไม่มา = ไม่เรียก, พี่ไม่มา = แยกไว้)
 */
import React, { useMemo, useState } from 'react';
import { CircleDot, Download, List, Map as MapIcon, Printer, UserX } from 'lucide-react';
import { enqueueSnackbar } from '@/lib/toast';
import { formatThai } from '@/lib/datetime';
import { formatCsNo } from '@/lib/signupBuddy';
import { code128SvgString } from '@/lib/scan/code128Encode';
import { buildRevealPlan, ringLabel, slotAngle, type RevealCall, type RevealPair, type RevealPlan } from '@/lib/revealPlan';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { cn } from '@/lib/utils';
import { downloadCsv, Group } from './shared';

const JUNIOR = '#e11d48';
const SENIOR = 'hsl(var(--primary))';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const who = (c: RevealCall) => c.pair.nickname || c.pair.juniorName;
const spot = (c: RevealCall, rings: number) => `จุด ${c.slot} · ${ringLabel(c.ring, rings)}`;

function printSheet(title: string, plan: RevealPlan, withSenior: boolean) {
  const w = window.open('', '_blank', 'width=1060,height=1000');
  if (!w) {
    enqueueSnackbar('เบราว์เซอร์บล็อกหน้าต่างพิมพ์ — อนุญาตป๊อปอัปแล้วลองใหม่', { variant: 'warning' });
    return;
  }
  const rings = plan.juniorRings;
  const rows = plan.calls
    .map((c) => {
      const sid = (c.pair.juniorSid ?? '').trim();
      const bc = sid
        ? code128SvgString(sid, { barHeight: 32, quietModules: 10, padY: 2, label: sid, className: 'bc-svg' })
        : '';
      return `<tr class="${c.shared ? 'sh' : ''}"><td class="n">${c.callNo}</td><td class="cs">${esc(formatCsNo(c.pair.csNo) ?? '—')}</td><td class="nick">${esc(c.pair.nickname || '')}</td><td>${esc(c.pair.juniorName)}</td><td class="pos">${c.shared ? '★ ' : ''}${esc(spot(c, rings))}</td>${withSenior ? `<td>${esc(c.pair.seniorName)}</td>` : ''}<td class="bc">${bc || '—'}</td><td class="chk"></td></tr>`;
    })
    .join('');
  w.document.write(`<!doctype html><html lang="th"><head><meta charset="utf-8"><title>${esc(title)}</title>
<style>
  @page{size:A4 portrait;margin:10mm 10mm}
  body{font-family:'Sarabun','Noto Sans Thai',Tahoma,sans-serif;margin:20px;color:#0f172a}
  .bar{display:flex;align-items:center;gap:12px;margin-bottom:12px;padding:8px 12px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;font-size:13px}
  .bar label{display:inline-flex;align-items:center;gap:6px;font-weight:700;cursor:pointer}
  .bar button{margin-left:auto;border:0;border-radius:8px;background:#2563eb;color:#fff;padding:7px 14px;font-family:inherit;font-size:13px;font-weight:700;cursor:pointer}
  h1{font-size:19px;margin:0 0 4px} p{margin:0 0 12px;color:#475569;font-size:12px}
  table{width:100%;border-collapse:collapse;font-size:13px}
  thead{display:table-header-group}
  th,td{border:1px solid #cbd5e1;padding:5px 7px;text-align:left;vertical-align:middle}
  th{background:#f1f5f9;font-size:11px}
  td.n{width:38px;text-align:center;font-weight:700} td.cs{font-weight:800;font-size:15px;width:58px;font-family:ui-monospace,Consolas,monospace}
  td.nick{font-weight:700;width:96px} td.pos{width:136px;font-weight:700} td.chk{width:38px}
  td.bc{width:170px;text-align:center;background:#fff;padding:3px 5px}
  .bc-svg{display:block;margin:0 auto;width:158px;max-width:100%;height:42px}
  tr.sh td{background:#fff7ed} tr.sh td.bc{background:#fff} tr{break-inside:avoid}
  body.hide-bc th.bc-col,body.hide-bc td.bc{display:none}
  @media print{body{margin:0}.no-print{display:none!important}}
</style></head><body>
<div class="bar no-print">
  <label><input type="checkbox" checked onchange="document.body.classList.toggle('hide-bc',!this.checked)"> แสดงบาร์โค้ดเช็กอิน (Code 128)</label>
  <button type="button" onclick="window.print()">พิมพ์ / บันทึก PDF</button>
</div>
<h1>${esc(title)}</h1>
<p>พิมพ์เมื่อ ${esc(formatThai(new Date(), { dateStyle: 'medium', timeStyle: 'short' }))} · เรียก ${plan.calls.length} คน · ★ = พี่ได้น้องหลายคน (เรียกก่อน ยืนแนวเดียวกัน: น้องคนแรกวงใน คนถัดไปวงนอก พี่วงนอกสุด)${withSenior ? ' · <b>มีชื่อพี่ — สำหรับทีมงานเท่านั้น</b>' : ''}</p>
<table><thead><tr><th>ลำดับ</th><th>คิว</th><th>ชื่อเล่น</th><th>ชื่อ-นามสกุล</th><th>ตำแหน่งยืน</th>${withSenior ? '<th>พี่</th>' : ''}<th class="bc-col" style="text-align:center">บาร์โค้ด</th><th>✓</th></tr></thead><tbody>${rows}</tbody></table>
<script>window.onload=function(){window.print()}</script></body></html>`);
  w.document.close();
}

/** ผังวงกลม (SVG) */
function CircleMap({ plan, active, onPick }: { plan: RevealPlan; active: number | null; onPick: (slot: number | null) => void }) {
  const N = plan.slots.length;
  const rings = plan.juniorRings;
  const size = 720;
  const c = size / 2;
  const rSenior = 290;
  const juniorRadii = Array.from({ length: rings }, (_, i) => (rings === 1 ? 190 : 140 + (i * 110) / Math.max(1, rings - 1)));
  const dot = N > 80 ? 4.2 : N > 40 ? 5.5 : 7;
  const labelEvery = N > 60 ? 5 : N > 30 ? 2 : 1;
  // ปัดทศนิยม 2 ตำแหน่ง — ค่าเดียวกันทั้งฝั่งเซิร์ฟเวอร์และเบราว์เซอร์ (กัน hydration ไม่ตรงกัน)
  const r2 = (v: number) => Math.round(v * 100) / 100;
  const pt = (slot: number, r: number) => {
    const a = slotAngle(slot, N);
    return { x: r2(c + r * Math.cos(a)), y: r2(c + r * Math.sin(a)) };
  };
  // ช่วงของกลุ่มที่เรียกก่อน (พี่ได้น้องหลายคน)
  const arc = (() => {
    if (!plan.sharedSlots || !N) return null;
    const half = Math.PI / N;
    const a0 = slotAngle(1, N) - half;
    const a1 = slotAngle(plan.sharedSlots, N) + half;
    const r = rSenior + 22;
    const large = a1 - a0 > Math.PI ? 1 : 0;
    return `M ${r2(c + r * Math.cos(a0))} ${r2(c + r * Math.sin(a0))} A ${r} ${r} 0 ${large} 1 ${r2(c + r * Math.cos(a1))} ${r2(c + r * Math.sin(a1))}`;
  })();

  return (
    <svg viewBox={`0 0 ${size} ${size}`} className="mx-auto block w-full max-w-[600px]" role="img" aria-label="ผังยืนวงกลมสำหรับเฉลย">
      {/* วง */}
      {juniorRadii.map((r, i) => (
        <circle key={`j${i}`} cx={c} cy={c} r={r} fill="none" stroke={JUNIOR} strokeOpacity={0.35} strokeWidth={2} />
      ))}
      <circle cx={c} cy={c} r={rSenior} fill="none" stroke={SENIOR} strokeOpacity={0.45} strokeWidth={2} />
      {arc && <path d={arc} fill="none" stroke="#f59e0b" strokeWidth={8} strokeLinecap="round" strokeOpacity={0.55} />}
      <text x={c} y={c - 10} textAnchor="middle" className="fill-foreground" fontSize={20} fontWeight={800}>
        {plan.calls.length} คน
      </text>
      <text x={c} y={c + 14} textAnchor="middle" className="fill-muted-foreground" fontSize={12}>
        เรียกก่อน {plan.sharedSlots} จุด · ปกติ {plan.singleSlots} จุด
      </text>

      {plan.slots.map((s) => {
        const hot = active === s.slot;
        const outer = pt(s.slot, rSenior);
        const inner = pt(s.slot, juniorRadii[0] - 8);
        const label = pt(s.slot, rSenior + (s.shared ? 40 : 32));
        const showLabel = s.shared || s.slot % labelEvery === 0 || hot;
        return (
          <g key={s.slot} onClick={() => onPick(hot ? null : s.slot)} className="cursor-pointer">
            <title>
              {`จุด ${s.slot}${s.shared ? ' (เรียกก่อน)' : ''} · พี่ ${s.seniorName} · ${s.calls.map((x) => `${formatCsNo(x.pair.csNo) ?? '—'} ${who(x)} (${ringLabel(x.ring, rings)})`).join(', ')}`}
            </title>
            <line x1={inner.x} y1={inner.y} x2={outer.x} y2={outer.y} stroke={hot ? '#f59e0b' : 'currentColor'} strokeOpacity={hot ? 0.9 : s.shared ? 0.22 : 0.08} strokeWidth={hot ? 2.5 : 1} className="text-foreground" />
            {s.calls.map((x) => {
              const q = pt(s.slot, juniorRadii[Math.min(x.ring, rings - 1)]);
              return <circle key={x.pair.pairId} cx={q.x} cy={q.y} r={hot ? dot + 2 : dot} fill={JUNIOR} fillOpacity={s.shared ? 1 : 0.65} stroke="white" strokeWidth={1} />;
            })}
            <circle cx={outer.x} cy={outer.y} r={hot ? dot + 2.5 : dot + 0.5} fill={SENIOR} fillOpacity={s.shared ? 1 : 0.7} stroke="white" strokeWidth={1} />
            {showLabel && (
              <text x={label.x} y={label.y} textAnchor="middle" dominantBaseline="middle" fontSize={N > 60 ? 10 : 12} fontWeight={s.shared || hot ? 800 : 600} className={s.shared || hot ? 'fill-foreground' : 'fill-muted-foreground'}>
                {s.slot}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
}

export default function RevealCircleMap({
  eventKey,
  pairs,
  juniorLabel,
  seniorLabel,
}: {
  eventKey: string;
  pairs: RevealPair[];
  juniorLabel: string;
  seniorLabel: string;
}) {
  const anyCheckedIn = pairs.some((p) => p.juniorPresent || p.seniorPresent);
  const [presentOnly, setPresentOnly] = useState<boolean | null>(null);
  const usePresent = presentOnly ?? anyCheckedIn;
  const [view, setView] = useState<'map' | 'list'>('map');
  const [active, setActive] = useState<number | null>(null);
  const plan = useMemo(() => buildRevealPlan(pairs, { presentOnly: usePresent }), [pairs, usePresent]);
  const rings = plan.juniorRings;
  const activeSlot = active ? plan.slots.find((s) => s.slot === active) ?? null : null;
  const title = `ลำดับเรียกเฉลย${seniorLabel}–${juniorLabel} — ${eventKey}`;

  return (
    <Group
      icon={<CircleDot className="h-5 w-5" />}
      title="ผังวงกลมและลำดับเรียกเฉลย"
      description={`${seniorLabel}ที่ได้${juniorLabel} 2 คนขึ้นไปเรียกก่อน แล้วคู่อื่นตามคิว CS — ยืนแนวเดียวกัน: ${juniorLabel}คนแรกวงใน คนถัดไปวงนอก ${seniorLabel}วงนอกสุด`}
    >
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="inline-flex rounded-xl border border-border p-0.5">
          {(
            [
              { k: 'map', label: 'ผังวงกลม', icon: MapIcon },
              { k: 'list', label: 'ลำดับเรียก', icon: List },
            ] as const
          ).map((t) => (
            <button
              key={t.k}
              type="button"
              onClick={() => setView(t.k)}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-semibold',
                view === t.k ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground'
              )}
            >
              <t.icon className="h-4 w-4" /> {t.label}
            </button>
          ))}
        </div>
        <label className="ml-auto flex cursor-pointer items-center gap-2 rounded-xl border border-border px-3 py-1.5 text-sm">
          <Switch checked={usePresent} onCheckedChange={(v) => setPresentOnly(v)} aria-label="นับเฉพาะคนที่มาแล้ว" />
          <span className="font-semibold">นับเฉพาะคนที่เช็กอินแล้ว</span>
        </label>
      </div>

      <div className="mb-3 grid grid-cols-2 gap-2 text-center sm:grid-cols-4">
        {[
          { label: 'จะเรียกทั้งหมด', value: plan.calls.length },
          { label: `${seniorLabel}ได้น้องหลายคน (เรียกก่อน)`, value: plan.sharedSlots },
          { label: `${juniorLabel}ยังไม่มา`, value: plan.absentJuniors.length },
          { label: `${seniorLabel}ไม่มา (แยกไว้)`, value: plan.seniorAbsent.length },
        ].map((x) => (
          <div key={x.label} className="rounded-xl border border-border p-2.5">
            <p className="text-xl font-extrabold tabular-nums">{x.value}</p>
            <p className="text-[11px] font-semibold leading-tight text-muted-foreground">{x.label}</p>
          </div>
        ))}
      </div>

      {!usePresent && (
        <p className="mb-3 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs font-semibold text-amber-800 dark:text-amber-300">
          ตอนนี้คำนวณจากรายชื่อที่จับคู่ทั้งหมด — วันงานเปิด “นับเฉพาะคนที่เช็กอินแล้ว” เพื่อให้ลำดับและผังตรงกับคนที่มาจริง
        </p>
      )}

      {plan.calls.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border py-8 text-center text-sm text-muted-foreground">
          {usePresent ? 'ยังไม่มีคู่ที่มาครบทั้งพี่และน้อง' : 'ยังไม่มีผลจับคู่'}
        </p>
      ) : view === 'map' ? (
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_260px]">
          <div>
            <CircleMap plan={plan} active={active} onPick={setActive} />
            <div className="mt-2 flex flex-wrap justify-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full" style={{ background: JUNIOR }} /> {juniorLabel} (วงใน → วงนอก)
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-primary" /> {seniorLabel} (วงนอกสุด)
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-1.5 w-4 rounded-full bg-amber-500/70" /> เรียกก่อน
              </span>
            </div>
          </div>
          <div className="rounded-xl border border-border p-3 text-sm">
            {activeSlot ? (
              <>
                <p className="text-xs font-semibold text-muted-foreground">จุด {activeSlot.slot}{activeSlot.shared ? ' · เรียกก่อน' : ''}</p>
                <p className="mt-1 font-bold text-primary">{seniorLabel} {activeSlot.seniorName}</p>
                <ul className="mt-2 space-y-1.5">
                  {activeSlot.calls.map((x) => (
                    <li key={x.pair.pairId} className="flex items-center gap-2">
                      <span className="font-mono text-xs font-extrabold" style={{ color: JUNIOR }}>
                        {formatCsNo(x.pair.csNo) ?? '—'}
                      </span>
                      <span className="min-w-0 flex-1 truncate">{who(x)}</span>
                      <span className="text-xs text-muted-foreground">{ringLabel(x.ring, rings)} · ลำดับ {x.callNo}</span>
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <p className="text-xs text-muted-foreground">แตะจุดบนวงเพื่อดูว่าใครยืนตรงนั้น · จุด 1 อยู่ด้านบน แล้วเรียงตามเข็มนาฬิกา</p>
            )}
          </div>
        </div>
      ) : (
        <div className="max-h-[28rem] overflow-y-auto rounded-xl border border-border">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-muted/90 text-left text-xs text-muted-foreground backdrop-blur">
              <tr>
                <th className="px-3 py-2">ลำดับ</th>
                <th className="px-3 py-2">คิว</th>
                <th className="px-3 py-2">{juniorLabel}</th>
                <th className="px-3 py-2">ตำแหน่งยืน</th>
                <th className="px-3 py-2">{seniorLabel}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {plan.calls.map((x) => (
                <tr key={x.pair.pairId} className={x.shared ? 'bg-amber-500/[0.07]' : undefined}>
                  <td className="px-3 py-1.5 tabular-nums text-muted-foreground">{x.callNo}</td>
                  <td className="px-3 py-1.5 font-mono font-extrabold" style={{ color: JUNIOR }}>
                    {formatCsNo(x.pair.csNo) ?? '—'}
                  </td>
                  <td className="px-3 py-1.5">
                    <span className="font-semibold">{x.pair.nickname || '—'}</span> <span className="text-muted-foreground">{x.pair.juniorName}</span>
                  </td>
                  <td className="px-3 py-1.5 font-semibold">
                    {x.shared && <span title="พี่ได้น้องหลายคน — เรียกก่อน">★ </span>}
                    {spot(x, rings)}
                  </td>
                  <td className="px-3 py-1.5 text-muted-foreground">{x.pair.seniorName}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="mt-3 flex flex-wrap gap-2">
        <Button variant="outline" disabled={!plan.calls.length} onClick={() => printSheet(`ป้ายชื่อ: ลำดับและตำแหน่งยืน — ${eventKey}`, plan, false)}>
          <Printer className="h-4 w-4" /> พิมพ์มาร์กป้ายชื่อ (ไม่มีชื่อพี่)
        </Button>
        <Button variant="outline" disabled={!plan.calls.length} onClick={() => printSheet(title, plan, true)}>
          <Printer className="h-4 w-4" /> พิมพ์ใบเรียกคิว (ทีมงาน)
        </Button>
        <Button
          variant="outline"
          disabled={!plan.calls.length}
          onClick={() =>
            downloadCsv(`ลำดับเฉลย_${eventKey}.csv`, [
              ['ลำดับเรียก', 'คิว CS', 'ชื่อเล่นน้อง', 'ชื่อน้อง', 'รหัสน้อง', 'จุด', 'วง', 'เรียกก่อน', 'พี่', 'รหัสพี่'],
              ...plan.calls.map((x) => [
                String(x.callNo),
                formatCsNo(x.pair.csNo) ?? '',
                x.pair.nickname ?? '',
                x.pair.juniorName,
                x.pair.juniorSid ?? '',
                String(x.slot),
                ringLabel(x.ring, rings),
                x.shared ? 'ใช่' : '',
                x.pair.seniorName,
                x.pair.seniorSid ?? '',
              ]),
            ])
          }
        >
          <Download className="h-4 w-4" /> CSV
        </Button>
      </div>

      {usePresent && (plan.absentJuniors.length > 0 || plan.seniorAbsent.length > 0) && (
        <div className="mt-3 grid gap-2 sm:grid-cols-2">
          {[
            { title: `${juniorLabel}ยังไม่มา — ไม่ถูกเรียก`, rows: plan.absentJuniors },
            { title: `${seniorLabel}ไม่มา — ${juniorLabel}เฉลยตามเวลาที่ตั้ง`, rows: plan.seniorAbsent },
          ]
            .filter((g) => g.rows.length > 0)
            .map((g) => (
              <details key={g.title} className="rounded-xl border border-border p-2.5 text-sm">
                <summary className="flex cursor-pointer items-center gap-1.5 font-semibold">
                  <UserX className="h-4 w-4 text-muted-foreground" /> {g.title} ({g.rows.length})
                </summary>
                <ul className="mt-2 max-h-48 space-y-1 overflow-y-auto text-xs">
                  {g.rows.map((r) => (
                    <li key={r.pairId} className="flex gap-2">
                      <span className="font-mono font-bold">{formatCsNo(r.csNo) ?? '—'}</span>
                      <span className="min-w-0 flex-1 truncate">{r.nickname || r.juniorName}</span>
                      <span className="truncate text-muted-foreground">{r.seniorName}</span>
                    </li>
                  ))}
                </ul>
              </details>
            ))}
        </div>
      )}
    </Group>
  );
}
