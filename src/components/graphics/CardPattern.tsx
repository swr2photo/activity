import React, { useId } from 'react';
import { cn } from '@/lib/utils';

/**
 * ลวดลายบนหัวการ์ด (เส้นขาวโปร่งบาง ๆ วางบนพื้นไล่สี) — เลือกลายตาม seed ให้แต่ละงานต่างกันแต่คงที่ทุกครั้งที่เปิด
 * ลายเดียวต่อการ์ด เน้นฝั่งขวา ไม่มีจุด/กริดเต็มพื้นที่ จึงไม่รกและไม่ทับป้ายด้านซ้าย
 */
export type CardPatternKind = 'orbits' | 'waves' | 'rings' | 'hex' | 'ribbons';

const KINDS: readonly CardPatternKind[] = ['orbits', 'waves', 'rings', 'hex', 'ribbons'];

export function patternFor(seed: string | null | undefined): CardPatternKind {
  let h = 7;
  for (const ch of seed || '') h = (h * 31 + ch.charCodeAt(0)) | 0;
  return KINDS[Math.abs(h) % KINDS.length];
}

const W = 800;
const H = 320;

/** จุดบนวงรีที่หมุนแล้ว (ใช้วางอิเล็กตรอนบนวงโคจร) */
function onEllipse(cx: number, cy: number, rx: number, ry: number, rot: number, phi: number) {
  const t = (rot * Math.PI) / 180;
  const p = (phi * Math.PI) / 180;
  return {
    x: cx + rx * Math.cos(p) * Math.cos(t) - ry * Math.sin(p) * Math.sin(t),
    y: cy + rx * Math.cos(p) * Math.sin(t) + ry * Math.sin(p) * Math.cos(t),
  };
}

/** หกเหลี่ยมยอดแหลม (pointy-top) */
function hexPoints(cx: number, cy: number, r: number) {
  return Array.from({ length: 6 }, (_, i) => {
    const a = ((60 * i - 90) * Math.PI) / 180;
    return `${(cx + r * Math.cos(a)).toFixed(1)},${(cy + r * Math.sin(a)).toFixed(1)}`;
  }).join(' ');
}

function Orbits() {
  const c = { x: 620, y: 128 };
  const orbits = [-20, 40, 100];
  const electrons = [
    onEllipse(c.x, c.y, 212, 68, -20, 205),
    onEllipse(c.x, c.y, 212, 68, 40, 20),
    onEllipse(c.x, c.y, 212, 68, 100, 160),
  ];
  return (
    <>
      <g stroke="#fff" strokeOpacity={0.24} strokeWidth={1.6}>
        {orbits.map((r) => (
          <ellipse key={r} cx={c.x} cy={c.y} rx={212} ry={68} transform={`rotate(${r} ${c.x} ${c.y})`} />
        ))}
      </g>
      <circle cx={92} cy={330} r={150} stroke="#fff" strokeOpacity={0.1} strokeWidth={1.4} />
      <circle cx={c.x} cy={c.y} r={30} fill="#fff" fillOpacity={0.12} />
      <circle cx={c.x} cy={c.y} r={13} fill="#fff" fillOpacity={0.85} />
      {electrons.map((e, i) => (
        <circle key={i} cx={e.x} cy={e.y} r={i === 0 ? 6 : 4.5} fill="#fff" fillOpacity={0.75} />
      ))}
    </>
  );
}

function Waves() {
  const lines = Array.from({ length: 6 }, (_, i) => 136 + i * 30);
  return (
    <>
      <circle cx={664} cy={82} r={44} fill="#fff" fillOpacity={0.12} stroke="#fff" strokeOpacity={0.28} strokeWidth={1.6} />
      <g strokeWidth={1.8}>
        {lines.map((y, i) => (
          <path
            key={y}
            d={`M-40 ${y} C 150 ${y - 56}, 330 ${y + 52}, 520 ${y - 4} S 860 ${y - 58}, 860 ${y - 58}`}
            stroke="#fff"
            strokeOpacity={0.28 - i * 0.035}
          />
        ))}
      </g>
    </>
  );
}

function Rings() {
  const radii = [58, 106, 154, 202, 250, 298, 346];
  const dot = (r: number, deg: number) => {
    const a = (deg * Math.PI) / 180;
    return { x: 770 - r * Math.cos(a), y: 300 - r * Math.sin(a) };
  };
  const dots = [dot(154, 52), dot(250, 28), dot(346, 66)];
  return (
    <>
      <g strokeWidth={1.6}>
        {radii.map((r, i) => (
          <circle
            key={r}
            cx={770}
            cy={300}
            r={r}
            stroke="#fff"
            strokeOpacity={0.3 - i * 0.032}
            strokeDasharray={i === 4 ? '3 10' : undefined}
          />
        ))}
      </g>
      <circle cx={770} cy={300} r={30} fill="#fff" fillOpacity={0.16} />
      {dots.map((d, i) => (
        <circle key={i} cx={d.x} cy={d.y} r={i === 1 ? 6 : 4.5} fill="#fff" fillOpacity={0.7} />
      ))}
    </>
  );
}

function Hex() {
  const r = 48;
  const dx = r * Math.sqrt(3);
  const cells = [
    { x: 560, y: 118 },
    { x: 560 + dx, y: 118 },
    { x: 560 + dx / 2, y: 118 + r * 1.5 },
  ];
  // อะตอมที่ปลายพันธะ (นอกโครงหกเหลี่ยม)
  const top = { x: 560 + dx, y: 118 - r };
  const atoms = [
    { x1: top.x, y1: top.y, x2: top.x + 34, y2: top.y - 30 },
    { x1: 560 - dx / 2, y1: 118 + r / 2, x2: 560 - dx / 2 - 44, y2: 118 + r / 2 + 14 },
  ];
  return (
    <>
      <g stroke="#fff" strokeOpacity={0.32} strokeWidth={2} strokeLinejoin="round">
        {cells.map((c, i) => (
          <polygon key={i} points={hexPoints(c.x, c.y, r)} fill="#fff" fillOpacity={i === 0 ? 0.08 : 0.03} />
        ))}
        {atoms.map((a, i) => (
          <line key={i} x1={a.x1} y1={a.y1} x2={a.x2} y2={a.y2} />
        ))}
      </g>
      <polygon points={hexPoints(120, 290, 130)} stroke="#fff" strokeOpacity={0.1} strokeWidth={1.4} />
      <g fill="#fff">
        {atoms.map((a, i) => (
          <circle key={i} cx={a.x2} cy={a.y2} r={8} fillOpacity={0.7} />
        ))}
        <circle cx={560 + dx / 2} cy={118 + r * 1.5} r={5} fillOpacity={0.55} />
      </g>
    </>
  );
}

function Ribbons() {
  return (
    <>
      <polygon points="470,-20 600,-20 360,340 230,340" fill="#fff" fillOpacity={0.08} />
      <polygon points="630,-20 690,-20 450,340 390,340" fill="#fff" fillOpacity={0.12} />
      <polygon points="720,-20 840,-20 600,340 480,340" fill="#fff" fillOpacity={0.06} />
      <g stroke="#fff" strokeOpacity={0.26} strokeWidth={1.6}>
        <line x1={690} y1={-20} x2={450} y2={340} />
        <line x1={840} y1={-20} x2={600} y2={340} />
      </g>
      <circle cx={700} cy={96} r={7} fill="#fff" fillOpacity={0.75} />
      <circle cx={732} cy={70} r={3.5} fill="#fff" fillOpacity={0.6} />
    </>
  );
}

export default function CardPattern({ kind, className }: { kind: CardPatternKind; className?: string }) {
  const id = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  return (
    <svg
      aria-hidden
      viewBox={`0 0 ${W} ${H}`}
      preserveAspectRatio="xMidYMid slice"
      className={cn('pointer-events-none absolute inset-0 h-full w-full', className)}
    >
      <defs>
        <radialGradient id={`${id}-glow`} cx="84%" cy="14%" r="70%">
          <stop offset="0" stopColor="#fff" stopOpacity="0.3" />
          <stop offset="1" stopColor="#fff" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={`${id}-shade`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0.5" stopColor="#020617" stopOpacity="0" />
          <stop offset="1" stopColor="#020617" stopOpacity="0.18" />
        </linearGradient>
      </defs>
      <rect width={W} height={H} fill={`url(#${id}-glow)`} />
      <g fill="none" strokeLinecap="round">
        {kind === 'orbits' && <Orbits />}
        {kind === 'waves' && <Waves />}
        {kind === 'rings' && <Rings />}
        {kind === 'hex' && <Hex />}
        {kind === 'ribbons' && <Ribbons />}
      </g>
      <rect width={W} height={H} fill={`url(#${id}-shade)`} />
    </svg>
  );
}
