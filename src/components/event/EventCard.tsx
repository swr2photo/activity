'use client';

import React, { forwardRef, useMemo, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { Download } from 'lucide-react';
import { CARD_THEMES, ROLE_LABEL, type CardDesign, type CardHolder } from '@/lib/eventCardDesign';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';

const W = 640;
const H = 1000;
const FONT = "'Noto Sans Thai', 'Geist', 'Leelawadee UI', Tahoma, sans-serif";

/** QR เป็น path เดียว (เวกเตอร์ คมชัดทุกขนาด ส่งออก PNG ได้ไม่ติดปัญหารูปซ้อน) */
function qrPath(text: string) {
  const qr = QRCode.create(text, { errorCorrectionLevel: 'M' });
  const n = qr.modules.size;
  let d = '';
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      if (qr.modules.get(x, y)) d += `M${x} ${y}h1v1h-1z`;
    }
  }
  return { d, n };
}

function Emblem({ kind, x, y, s }: { kind: CardDesign['emblem']; x: number; y: number; s: number }) {
  if (kind === 'none') return null;
  return (
    <g transform={`translate(${x} ${y}) scale(${s / 100})`} fill="none" stroke="#fff" strokeWidth={5} strokeLinecap="round" strokeLinejoin="round">
      {kind === 'atom' && (
        <>
          <ellipse cx="50" cy="50" rx="46" ry="17" />
          <ellipse cx="50" cy="50" rx="46" ry="17" transform="rotate(60 50 50)" />
          <ellipse cx="50" cy="50" rx="46" ry="17" transform="rotate(120 50 50)" />
          <circle cx="50" cy="50" r="7" fill="#fff" stroke="none" />
        </>
      )}
      {kind === 'flask' && <path d="M38 8h24M42 8v28L18 82a8 8 0 0 0 7 12h50a8 8 0 0 0 7-12L58 36V8M28 66h44" />}
      {kind === 'star' && <path d="M50 6l13 28 30 3-23 20 7 30-27-16-27 16 7-30L7 37l30-3z" />}
      {kind === 'heart' && <path d="M50 88S10 62 10 34a20 20 0 0 1 40-6 20 20 0 0 1 40 6c0 28-40 54-40 54z" />}
    </g>
  );
}

function Pattern({ kind }: { kind: CardDesign['pattern'] }) {
  if (kind === 'none') return null;
  if (kind === 'grid') {
    return (
      <g stroke="#fff" strokeOpacity={0.09} strokeWidth={1.5}>
        {Array.from({ length: 16 }, (_, i) => (
          <line key={`v${i}`} x1={i * 44} y1={0} x2={i * 44} y2={H} />
        ))}
        {Array.from({ length: 24 }, (_, i) => (
          <line key={`h${i}`} x1={0} y1={i * 44} x2={W} y2={i * 44} />
        ))}
      </g>
    );
  }
  if (kind === 'waves') {
    return (
      <g fill="none" stroke="#fff" strokeOpacity={0.12} strokeWidth={2}>
        {Array.from({ length: 10 }, (_, i) => (
          <path key={i} d={`M-20 ${120 + i * 90} C 140 ${60 + i * 90}, 320 ${190 + i * 90}, 660 ${110 + i * 90}`} />
        ))}
      </g>
    );
  }
  return (
    <g fill="none" stroke="#fff" strokeOpacity={0.13} strokeWidth={2}>
      {[0, 36, 72, 108, 144].map((r) => (
        <ellipse key={r} cx={W - 60} cy={150} rx={300} ry={110} transform={`rotate(${r} ${W - 60} 150)`} />
      ))}
      <circle cx={70} cy={H - 120} r={150} />
      <circle cx={70} cy={H - 120} r={210} strokeDasharray="4 12" />
    </g>
  );
}

/** ตัดข้อความยาวให้พอดีความกว้างโดยประมาณ (SVG ไม่ตัดบรรทัดเอง) */
const fit = (s: string, max: number) => (s.length > max ? `${s.slice(0, max - 1)}…` : s);

type Props = { design: CardDesign; holder: CardHolder; className?: string };

export const EventCardSvg = forwardRef<SVGSVGElement, Props>(function EventCardSvg({ design, holder, className }, ref) {
  const t = CARD_THEMES[design.theme];
  const qr = useMemo(() => qrPath(holder.verifyUrl), [holder.verifyUrl]);
  const id = useMemo(() => `c${Math.abs(hash(holder.serial + design.theme))}`, [holder.serial, design.theme]);
  const nick = holder.nickname ? `“${fit(holder.nickname, 14)}”` : null;
  const contacts = (holder.contacts ?? []).slice(0, 2);
  const sidShown = design.showStudentId && !!holder.studentId;
  // จัดตำแหน่งตามข้อมูลที่มี: ชื่อเล่น/ชื่อ → รหัส → ช่องทางติดต่อ → QR (ย่อ QR เมื่อมีช่องทางติดต่อ)
  const lastTextY = sidShown ? 494 : nick ? (holder.name ? 450 : 398) : 420;
  const contactY0 = lastTextY + 42;
  const qrTop = contacts.length ? contactY0 + (contacts.length - 1) * 36 + 30 : 524;
  const qrSize = Math.min(220, (holder.pairLabel ? 772 : 798) - qrTop);

  return (
    <svg ref={ref} viewBox={`0 0 ${W} ${H}`} xmlns="http://www.w3.org/2000/svg" className={className} role="img" aria-label={`บัตรเข้างานของ ${holder.name}`}>
      <defs>
        <linearGradient id={`${id}-bg`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor={t.from} />
          <stop offset="55%" stopColor={t.via} />
          <stop offset="100%" stopColor={t.to} />
        </linearGradient>
        <radialGradient id={`${id}-glow`} cx="80%" cy="10%" r="70%">
          <stop offset="0%" stopColor="#fff" stopOpacity="0.35" />
          <stop offset="100%" stopColor="#fff" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={`${id}-panel`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#ffffff" stopOpacity="0.97" />
          <stop offset="100%" stopColor="#ffffff" stopOpacity="0.9" />
        </linearGradient>
        <linearGradient id={`${id}-ink`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor={t.from} />
          <stop offset="100%" stopColor={t.to} />
        </linearGradient>
        <clipPath id={`${id}-clip`}>
          <rect width={W} height={H} rx={44} />
        </clipPath>
      </defs>

      <g clipPath={`url(#${id}-clip)`}>
        <rect width={W} height={H} fill={`url(#${id}-bg)`} />
        <rect width={W} height={H} fill={`url(#${id}-glow)`} />
        <Pattern kind={design.pattern} />
        {/* ช่องร้อยสายคล้องบัตร */}
        <rect x={W / 2 - 56} y={30} width={112} height={22} rx={11} fill="#000" fillOpacity={0.28} />

        {/* หัวบัตร */}
        <Emblem kind={design.emblem} x={56} y={96} s={88} />
        <text x={design.emblem === 'none' ? 56 : 162} y={138} fill="#fff" fontFamily={FONT} fontSize={40} fontWeight={800} letterSpacing={2}>
          {fit(design.title, 20)}
        </text>
        <text x={design.emblem === 'none' ? 56 : 162} y={176} fill="#fff" fillOpacity={0.85} fontFamily={FONT} fontSize={24} fontWeight={600}>
          {fit(design.subtitle, 30)}
        </text>

        {/* แผงข้อมูลผู้ถือบัตร */}
        <rect x={40} y={232} width={W - 80} height={600} rx={32} fill={`url(#${id}-panel)`} />
        {design.showRole && (
          <g>
            <rect x={72} y={264} width={150} height={44} rx={22} fill={`url(#${id}-ink)`} />
            <text x={147} y={294} textAnchor="middle" fill="#fff" fontFamily={FONT} fontSize={22} fontWeight={700}>
              {holder.roleLabel || ROLE_LABEL[holder.role]}
            </text>
          </g>
        )}
        {/* ป้ายลำดับชื่อน้อง CS<เลข> มุมขวาบนแผงข้อมูล — เลขเดียวกับที่พี่เห็นในหน้าจับคู่ ใช้เทียบป้ายชื่อวันงาน */}
        {holder.csIndex != null && (() => {
          const csText = `CS${holder.csIndex}`;
          const csW = Math.max(76, 30 + csText.length * 14);
          const csX = W - 72 - csW;
          return (
            <g>
              <rect x={csX} y={264} width={csW} height={44} rx={22} fill={`url(#${id}-ink)`} />
              <text x={csX + csW / 2} y={294} textAnchor="middle" fill="#fff" fontFamily={FONT} fontSize={22} fontWeight={800} letterSpacing={1}>
                {csText}
              </text>
              <text x={W - 72} y={330} textAnchor="end" fill="#64748b" fontFamily={FONT} fontSize={20} fontWeight={600} letterSpacing={1}>
                {holder.serial}
              </text>
            </g>
          );
        })()}
        {holder.csIndex == null && (
          <text x={W - 72} y={294} textAnchor="end" fill="#64748b" fontFamily={FONT} fontSize={20} fontWeight={600} letterSpacing={1}>
            {holder.serial}
          </text>
        )}

        {nick ? (
          <>
            <text x={W / 2} y={398} textAnchor="middle" fill={`url(#${id}-ink)`} fontFamily={FONT} fontSize={72} fontWeight={800}>
              {nick}
            </text>
            {holder.name && (
              <text x={W / 2} y={450} textAnchor="middle" fill="#0f172a" fontFamily={FONT} fontSize={30} fontWeight={700}>
                {fit(holder.name, 26)}
              </text>
            )}
          </>
        ) : holder.name ? (
          <text x={W / 2} y={420} textAnchor="middle" fill="#0f172a" fontFamily={FONT} fontSize={40} fontWeight={800}>
            {fit(holder.name, 22)}
          </text>
        ) : null}
        {design.showStudentId && holder.studentId && (
          <text x={W / 2} y={494} textAnchor="middle" fill="#475569" fontFamily="'Geist Mono', ui-monospace, monospace" fontSize={26} letterSpacing={4}>
            {holder.studentId}
          </text>
        )}

        {/* ช่องทางติดต่อ */}
        {contacts.map((c, i) => (
          <text key={i} x={W / 2} y={contactY0 + i * 36} textAnchor="middle" fontFamily={FONT} fontSize={24}>
            <tspan fill={t.from} fontWeight={800}>{c.label}</tspan>
            <tspan fill="#334155" fontWeight={600} dx={10}>{fit(c.value, 28)}</tspan>
          </text>
        ))}

        {/* QR สำหรับเช็กอินหน้างาน */}
        <g transform={`translate(${(W - qrSize) / 2} ${qrTop})`}>
          <rect x={-14} y={-14} width={qrSize + 28} height={qrSize + 28} rx={20} fill="#fff" stroke={t.from} strokeOpacity={0.25} strokeWidth={2} />
          <path d={qr.d} transform={`scale(${qrSize / qr.n})`} fill="#0f172a" shapeRendering="crispEdges" />
        </g>
        {holder.pairLabel && (
          <text x={W / 2} y={qrTop + qrSize + 50} textAnchor="middle" fill={t.from} fontFamily={FONT} fontSize={22} fontWeight={700}>
            {fit(holder.pairLabel, 34)}
          </text>
        )}

        {/* ท้ายบัตร: วัน เวลา สถานที่ */}
        {design.dateText && (
          <g>
            <g transform="translate(56 866)" fill="none" stroke="#fff" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round">
              <path d="M8 2v4M16 2v4" />
              <rect width="18" height="18" x="3" y="4" rx="2" />
              <path d="M3 10h18" />
            </g>
            <text x={90} y={888} fill="#fff" fontFamily={FONT} fontSize={26} fontWeight={700}>
              {fit(design.dateText, 30)}
            </text>
          </g>
        )}
        {design.location && (
          <g>
            <g transform="translate(57 906) scale(0.9)" fill="none" stroke="#fff" strokeOpacity={0.9} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round">
              <path d="M20 10c0 4.993-5.539 10.193-7.399 11.799a1 1 0 0 1-1.202 0C9.539 20.193 4 14.993 4 10a8 8 0 0 1 16 0" />
              <circle cx="12" cy="10" r="3" />
            </g>
            <text x={90} y={926} fill="#fff" fillOpacity={0.9} fontFamily={FONT} fontSize={22} fontWeight={600}>
              {fit(design.location, 36)}
            </text>
          </g>
        )}
        <text x={56} y={966} fill="#fff" fillOpacity={0.75} fontFamily={FONT} fontSize={18}>
          {fit(design.footerNote, 48)}
        </text>
      </g>
    </svg>
  );
});

function hash(s: string) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (Math.imul(31, h) + s.charCodeAt(i)) | 0;
  return h;
}

/** ส่งออกบัตรเป็น PNG ความละเอียดสูง (ขยาย 2 เท่า) */
async function downloadPng(svg: SVGSVGElement, filename: string) {
  const xml = new XMLSerializer().serializeToString(svg);
  const url = URL.createObjectURL(new Blob([xml], { type: 'image/svg+xml;charset=utf-8' }));
  try {
    const img = new Image();
    img.decoding = 'async';
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('render failed'));
      img.src = url;
    });
    const scale = 2;
    const canvas = document.createElement('canvas');
    canvas.width = W * scale;
    canvas.height = H * scale;
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/png'));
    if (!blob) throw new Error('export failed');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * บัตรแบบโต้ตอบ: เอียงตามนิ้ว/เมาส์แบบ 3 มิติ + แสงโฮโลแกรม (เฉพาะ transform/opacity → ลื่นบนมือถือ)
 */
export default function EventCard({
  design,
  holder,
  className,
  downloadable = true,
}: Props & { downloadable?: boolean }) {
  const svgRef = useRef<SVGSVGElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const [busy, setBusy] = useState(false);

  const onMove = (e: React.PointerEvent) => {
    const el = wrapRef.current;
    if (!el || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const r = el.getBoundingClientRect();
    const px = (e.clientX - r.left) / r.width - 0.5;
    const py = (e.clientY - r.top) / r.height - 0.5;
    el.style.setProperty('--rx', `${(-py * 14).toFixed(2)}deg`);
    el.style.setProperty('--ry', `${(px * 16).toFixed(2)}deg`);
    el.style.setProperty('--gx', `${((px + 0.5) * 100).toFixed(1)}%`);
    el.style.setProperty('--gy', `${((py + 0.5) * 100).toFixed(1)}%`);
  };
  const onLeave = () => {
    const el = wrapRef.current;
    if (!el) return;
    el.style.setProperty('--rx', '0deg');
    el.style.setProperty('--ry', '0deg');
  };

  return (
    <div className={cn('flex flex-col items-center gap-4', className)}>
      <div className="w-full max-w-[340px] animate-[card-in_0.9s_var(--ease-spring)_backwards] [perspective:1100px]">
        <div
          ref={wrapRef}
          onPointerMove={onMove}
          onPointerLeave={onLeave}
          className="group relative rounded-[22px] shadow-[0_30px_60px_-20px_rgba(2,6,23,0.55)] transition-transform duration-300 ease-out will-change-transform [transform:rotateX(var(--rx,0deg))_rotateY(var(--ry,0deg))] [transform-style:preserve-3d]"
        >
          <EventCardSvg ref={svgRef} design={design} holder={holder} className="block h-auto w-full rounded-[22px]" />
          {/* แสงโฮโลแกรมตามมุมเอียง */}
          <div
            aria-hidden
            className="pointer-events-none absolute inset-0 rounded-[22px] opacity-0 mix-blend-overlay transition-opacity duration-300 group-hover:opacity-100"
            style={{
              background:
                'radial-gradient(circle at var(--gx,50%) var(--gy,30%), rgba(255,255,255,0.55), transparent 45%), linear-gradient(115deg, transparent 30%, rgba(255,255,255,0.25) 45%, rgba(120,220,255,0.2) 50%, rgba(255,160,230,0.2) 55%, transparent 70%)',
            }}
          />
        </div>
      </div>
      {downloadable && (
        <Button
          variant="outline"
          disabled={busy}
          className="motion-trigger"
          onClick={async () => {
            if (!svgRef.current) return;
            setBusy(true);
            try {
              await downloadPng(svgRef.current, `บัตร-${holder.serial}.png`);
            } finally {
              setBusy(false);
            }
          }}
        >
          <Download className="mi mi-bounce h-4 w-4" />
          {busy ? 'กำลังสร้างรูป…' : 'บันทึกบัตรเป็นรูปภาพ'}
        </Button>
      )}
    </div>
  );
}
