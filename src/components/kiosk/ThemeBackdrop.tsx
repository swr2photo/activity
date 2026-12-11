'use client';

/**
 * ฉากหลังตามธีม (2D ล้วน, CSS animation): พื้นไล่สีสว่าง + แสงจาง + ของตกแต่งประจำเทศกาล + อนุภาคเบา ๆ
 * - ตำแหน่งสุ่มแบบกำหนดได้ (seeded) จึงตรงกันทั้งฝั่งเซิร์ฟเวอร์/เบราว์เซอร์
 * - ผู้ใช้ที่ปิดการเคลื่อนไหว (prefers-reduced-motion) จะเห็นแค่ของตกแต่งนิ่ง ไม่มีอนุภาค
 */
import React, { useMemo } from 'react';
import type { KioskTheme } from './kioskThemes';

/** สุ่มแบบกำหนดได้ด้วย integer hash (ไม่ใช้ Math.sin ซึ่งให้ทศนิยมท้าย ๆ ต่างกันระหว่างเซิร์ฟเวอร์กับเบราว์เซอร์) */
const rnd = (i: number, k: number) => {
  let h = Math.imul(i + 1, 0x9e3779b1) ^ Math.imul(k + 7, 0x85ebca77);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h ^= h >>> 13;
  return ((h >>> 0) % 1000) / 1000;
};
const r2 = (n: number) => Math.round(n * 100) / 100;

const CSS = `
@keyframes kb-fall { from { transform: translate3d(0,-12vh,0) rotate(0deg); } to { transform: translate3d(0,112vh,0) rotate(var(--spin,240deg)); } }
@keyframes kb-rise { from { transform: translate3d(0,112vh,0) scale(var(--s,1)); opacity: 0; } 8% { opacity: var(--o,.7); } 85% { opacity: var(--o,.7); } to { transform: translate3d(0,-14vh,0) scale(var(--s,1)); opacity: 0; } }
@keyframes kb-sway { from { transform: translateX(calc(var(--sw,18px) * -1)); } to { transform: translateX(var(--sw,18px)); } }
@keyframes kb-twinkle { from { opacity: .15; transform: scale(.8); } to { opacity: .7; transform: scale(1.1); } }
@keyframes kb-swing { from { transform: rotate(-4deg); } to { transform: rotate(4deg); } }
@keyframes kb-burst { 0% { transform: scale(.15); opacity: 0; } 18% { opacity: .95; } 60% { transform: scale(1); opacity: .55; } 100% { transform: scale(1.08); opacity: 0; } }
@keyframes kb-wave { from { transform: translateX(0); } to { transform: translateX(-50%); } }
@keyframes kb-bob { from { transform: translateY(0) rotate(-2deg); } to { transform: translateY(-7px) rotate(2deg); } }
@keyframes kb-glow { from { opacity: .55; } to { opacity: .9; } }
.kb-p { position: absolute; top: 0; will-change: transform; animation-timing-function: linear; animation-iteration-count: infinite; }
.kb-sway { animation: kb-sway ease-in-out infinite alternate; }
@media (prefers-reduced-motion: reduce) {
  .kb-p { display: none; }
  .kb-anim, .kb-sway { animation: none !important; }
}
`;

function Particles({ theme }: { theme: KioskTheme }) {
  const items = useMemo(() => {
    const kind = theme.particle;
    const n = { dots: 22, snow: 28, confetti: 26, petals: 16, hearts: 12, drops: 20, lanterns: 9 }[kind];
    const palette = [theme.accent, theme.accent2, '#f59e0b', '#ec4899', '#10b981'];
    return Array.from({ length: n }, (_, i) => {
      const left = rnd(i, 1) * 100;
      const size = kind === 'lanterns' ? 18 + rnd(i, 2) * 16 : kind === 'hearts' ? 12 + rnd(i, 2) * 14 : 6 + rnd(i, 2) * 10;
      const dur = (kind === 'lanterns' ? 26 : kind === 'hearts' ? 16 : kind === 'drops' ? 7 : kind === 'dots' ? 3 : 13) * (0.7 + rnd(i, 3) * 0.7);
      return {
        i,
        left: r2(left),
        size: r2(size),
        dur: r2(dur),
        delay: r2(-rnd(i, 4) * dur),
        color: palette[i % palette.length],
        sway: r2(10 + rnd(i, 5) * 26),
        top: r2(rnd(i, 6) * 100),
      };
    });
  }, [theme]);

  if (theme.particle === 'dots') {
    return (
      <>
        {items.map((p) => (
          <span
            key={p.i}
            className="kb-anim absolute rounded-full"
            style={{
              left: `${p.left}%`,
              top: `${p.top}%`,
              width: p.size * 0.5,
              height: p.size * 0.5,
              background: p.i % 2 ? theme.accent : theme.accent2,
              opacity: 0.25,
              animation: `kb-twinkle ${p.dur}s ease-in-out ${p.delay}s infinite alternate`,
            }}
          />
        ))}
      </>
    );
  }

  const rising = theme.particle === 'hearts' || theme.particle === 'lanterns';
  return (
    <>
      {items.map((p) => (
        <span
          key={p.i}
          className="kb-p"
          style={
            {
              left: `${p.left}%`,
              animationName: rising ? 'kb-rise' : 'kb-fall',
              animationDuration: `${p.dur}s`,
              animationDelay: `${p.delay}s`,
              '--spin': theme.particle === 'drops' ? '0deg' : `${Math.round(180 + p.sway * 6)}deg`,
              '--o': theme.particle === 'lanterns' ? '0.85' : '0.55',
            } as React.CSSProperties
          }
        >
          <span className="kb-sway block" style={{ animationDuration: `${r2(2.6 + (p.sway % 3))}s`, '--sw': `${p.sway}px` } as React.CSSProperties}>
            <Shape kind={theme.particle} size={p.size} color={p.color} theme={theme} i={p.i} />
          </span>
        </span>
      ))}
    </>
  );
}

function Shape({ kind, size, color, theme, i }: { kind: KioskTheme['particle']; size: number; color: string; theme: KioskTheme; i: number }) {
  switch (kind) {
    case 'snow':
      return (
        <svg width={size + 6} height={size + 6} viewBox="-12 -12 24 24" style={{ filter: 'drop-shadow(0 0 2px rgba(96,130,165,.55))', opacity: 0.95 }}>
          <g stroke="#ffffff" strokeWidth="2.2" strokeLinecap="round">
            {[0, 60, 120].map((r) => (
              <line key={r} x1="0" y1="-10" x2="0" y2="10" transform={`rotate(${r})`} />
            ))}
          </g>
        </svg>
      );
    case 'confetti':
      return <span className="block rounded-[2px]" style={{ width: size * 0.55, height: size, background: color, opacity: 0.8 }} />;
    case 'petals':
      return (
        <svg width={size + 4} height={size + 4} viewBox="-10 -10 20 20" style={{ opacity: 0.8 }}>
          {[0, 72, 144, 216, 288].map((r) => (
            <ellipse key={r} cx="0" cy="-5" rx="3.4" ry="5" fill={i % 3 ? '#f9a8d4' : '#fb7185'} transform={`rotate(${r})`} />
          ))}
          <circle r="2" fill="#fcd34d" />
        </svg>
      );
    case 'hearts':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" style={{ opacity: 0.6 }}>
          <path d="M12 21s-7.5-4.6-9.6-9.2C.9 8.4 3 4.5 6.8 4.5c2.2 0 3.9 1.3 5.2 3 1.3-1.7 3-3 5.2-3 3.8 0 5.9 3.9 4.4 7.3C19.5 16.4 12 21 12 21z" fill={i % 2 ? theme.accent : '#f472b6'} />
        </svg>
      );
    case 'drops':
      return (
        <svg width={size * 0.8} height={size * 1.2} viewBox="0 0 16 24" style={{ opacity: 0.45 }}>
          <path d="M8 1C8 1 1 10 1 15a7 7 0 0 0 14 0C15 10 8 1 8 1z" fill={theme.accent} />
          <ellipse cx="5.5" cy="15" rx="1.6" ry="2.6" fill="#fff" opacity=".7" />
        </svg>
      );
    case 'lanterns':
      return (
        <svg width={size} height={size * 1.25} viewBox="0 0 20 25" style={{ filter: 'drop-shadow(0 0 6px rgba(251,191,36,.75))' }}>
          <path d="M3 2h14l-2 18H5z" fill="#fb923c" />
          <path d="M5 20h10l-1 3H6z" fill="#f59e0b" />
          <ellipse cx="10" cy="17" rx="3" ry="2" fill="#fde68a" opacity=".9" />
        </svg>
      );
    default:
      return null;
  }
}

/* ───────────── ของตกแต่งประจำธีม (นิ่ง/ขยับเล็กน้อย) ───────────── */

function Ornaments({ theme }: { theme: KioskTheme }) {
  switch (theme.id) {
    case 'christmas':
      return (
        <>
          {/* พวงมาลัยสนด้านบน */}
          <svg className="absolute inset-x-0 top-0 h-16 w-full" viewBox="0 0 1200 64" preserveAspectRatio="none" aria-hidden>
            <path d="M0 8 Q150 46 300 8 T600 8 T900 8 T1200 8" fill="none" stroke="#1f7a4d" strokeWidth="7" strokeLinecap="round" opacity=".75" />
            <path d="M0 8 Q150 46 300 8 T600 8 T900 8 T1200 8" fill="none" stroke="#2f9e63" strokeWidth="2.5" strokeDasharray="2 9" opacity=".9" />
          </svg>
          {[8, 21, 37, 50, 63, 79, 92].map((x, i) => (
            <span
              key={x}
              className="kb-anim absolute top-6 block origin-top"
              style={{ left: `${x}%`, animation: `kb-swing ${3 + (i % 3)}s ease-in-out ${-i}s infinite alternate` }}
            >
              <span className="mx-auto block h-3 w-px bg-[#8a6d3b]/50" />
              <span
                className="block h-4 w-4 rounded-full"
                style={{ background: i % 2 ? '#c0262d' : '#d4a017', boxShadow: 'inset -2px -2px 3px rgba(0,0,0,.18), inset 2px 2px 3px rgba(255,255,255,.5)' }}
              />
            </span>
          ))}
          {/* ต้นสน + พื้นหิมะ */}
          <svg className="absolute bottom-0 left-0 h-40 w-40 opacity-80 sm:h-52 sm:w-52" viewBox="0 0 120 120" aria-hidden>
            <path d="M40 10 L62 44 H52 L72 74 H58 L80 104 H0 L22 74 H8 L28 44 H18 Z" fill="#1f7a4d" />
            <rect x="35" y="104" width="10" height="12" fill="#7c5a3a" />
            <path d="M88 46 L104 70 H97 L111 92 H65 L79 70 H72 Z" fill="#2f9e63" opacity=".85" />
          </svg>
          <svg className="absolute bottom-0 right-0 h-36 w-36 -scale-x-100 opacity-75 sm:h-48 sm:w-48" viewBox="0 0 120 120" aria-hidden>
            <path d="M40 10 L62 44 H52 L72 74 H58 L80 104 H0 L22 74 H8 L28 44 H18 Z" fill="#1f7a4d" />
            <rect x="35" y="104" width="10" height="12" fill="#7c5a3a" />
          </svg>
          <div className="absolute inset-x-0 bottom-0 h-8 rounded-t-[50%] bg-white/80" />
        </>
      );
    case 'newyear': {
      const now = new Date();
      const year = now.getMonth() === 11 ? now.getFullYear() + 1 : now.getFullYear();
      return (
        <>
          {[
            { x: '10%', y: '16%', s: 150, c: theme.accent, d: 0 },
            { x: '86%', y: '12%', s: 120, c: theme.accent2, d: -1.6 },
            { x: '78%', y: '70%', s: 170, c: '#ec4899', d: -3.1 },
          ].map((f, i) => (
            <svg
              key={i}
              className="kb-anim absolute -translate-x-1/2 -translate-y-1/2"
              style={{ left: f.x, top: f.y, width: f.s, height: f.s, animation: `kb-burst 4.6s ease-out ${f.d}s infinite` }}
              viewBox="-50 -50 100 100"
              aria-hidden
            >
              {Array.from({ length: 14 }, (_, k) => (
                <line key={k} x1="0" y1="-16" x2="0" y2="-44" stroke={f.c} strokeWidth="2.4" strokeLinecap="round" transform={`rotate(${(k * 360) / 14})`} opacity=".8" />
              ))}
              {Array.from({ length: 14 }, (_, k) => (
                <circle key={k} cx="0" cy="-48" r="2.2" fill={f.c} transform={`rotate(${(k * 360) / 14 + 12})`} />
              ))}
            </svg>
          ))}
          <p
            className="absolute bottom-[-0.12em] right-4 select-none font-black leading-none tracking-tighter"
            style={{ fontSize: 'min(26vw,320px)', color: theme.accent, opacity: 0.07 }}
            aria-hidden
          >
            {year}
          </p>
        </>
      );
    }
    case 'cny':
      return (
        <>
          {['6%', '88%'].map((x, i) => (
            <span
              key={x}
              className="kb-anim absolute top-0 block origin-top"
              style={{ left: x, animation: `kb-swing ${3.4 + i}s ease-in-out ${-i}s infinite alternate` }}
              aria-hidden
            >
              <span className="mx-auto block h-10 w-px bg-[#7a1a12]/50" />
              <svg width="64" height="86" viewBox="0 0 64 86">
                <rect x="22" y="0" width="20" height="6" rx="2" fill="#c9971c" />
                <ellipse cx="32" cy="34" rx="30" ry="27" fill="#c8102e" />
                <path d="M32 7v54M14 12c-6 12-6 32 0 44M50 12c6 12 6 32 0 44" stroke="#9b0c22" strokeWidth="1.6" fill="none" opacity=".7" />
                <rect x="22" y="60" width="20" height="6" rx="2" fill="#c9971c" />
                <path d="M28 66v18M32 66v20M36 66v18" stroke="#c9971c" strokeWidth="2" />
              </svg>
            </span>
          ))}
        </>
      );
    case 'valentine':
      return (
        <svg className="absolute -bottom-10 -left-10 h-64 w-64 opacity-[0.07]" viewBox="0 0 24 24" aria-hidden>
          <path d="M12 21s-7.5-4.6-9.6-9.2C.9 8.4 3 4.5 6.8 4.5c2.2 0 3.9 1.3 5.2 3 1.3-1.7 3-3 5.2-3 3.8 0 5.9 3.9 4.4 7.3C19.5 16.4 12 21 12 21z" fill={theme.accent} />
        </svg>
      );
    case 'songkran':
      return (
        <>
          <Waves colors={[`${theme.accent}26`, `${theme.accent}40`]} />
          <svg className="absolute left-4 top-4 h-20 w-20 opacity-80" viewBox="-12 -12 24 24" aria-hidden>
            {[0, 72, 144, 216, 288].map((r) => (
              <ellipse key={r} cx="0" cy="-6" rx="4" ry="6.5" fill="#fff7ed" stroke="#fdba74" strokeWidth=".6" transform={`rotate(${r})`} />
            ))}
            <circle r="2.4" fill="#fbbf24" />
          </svg>
        </>
      );
    case 'loykrathong':
      return (
        <>
          <span
            className="kb-anim absolute right-[8%] top-[7%] block h-24 w-24 rounded-full sm:h-32 sm:w-32"
            style={{
              background: 'radial-gradient(circle at 40% 38%, #fffbeb, #fde68a 62%, #fbbf24)',
              boxShadow: '0 0 60px 18px rgba(253,224,71,.35)',
              animation: 'kb-glow 4s ease-in-out infinite alternate',
            }}
            aria-hidden
          />
          <Waves colors={['rgba(109,40,217,.10)', 'rgba(56,130,190,.16)']} />
          {['14%', '46%', '74%'].map((x, i) => (
            <span
              key={x}
              className="kb-anim absolute bottom-6 block"
              style={{ left: x, animation: `kb-bob ${2.6 + i * 0.5}s ease-in-out ${-i}s infinite alternate` }}
              aria-hidden
            >
              <svg width="58" height="40" viewBox="0 0 58 40">
                <path d="M4 26h50l-6 10H10z" fill="#4d9a5b" />
                {[10, 20, 29, 38, 48].map((cx, k) => (
                  <path key={cx} d={`M${cx - 6} 27 Q${cx} ${k % 2 ? 8 : 12} ${cx + 6} 27z`} fill={k % 2 ? '#f9a8d4' : '#fbcfe8'} />
                ))}
                <rect x="28" y="6" width="2" height="12" fill="#fde68a" />
                <ellipse cx="29" cy="5" rx="2.4" ry="3.4" fill="#fbbf24" opacity=".95" />
              </svg>
            </span>
          ))}
        </>
      );
    default:
      return (
        <>
          <svg className="absolute -right-24 -top-24 h-80 w-80 opacity-[0.12]" viewBox="0 0 200 200" aria-hidden>
            {[40, 62, 84].map((r) => (
              <circle key={r} cx="100" cy="100" r={r} fill="none" stroke={theme.accent} strokeWidth="1.5" />
            ))}
          </svg>
          <svg className="absolute bottom-6 left-6 h-40 w-40 opacity-[0.16]" viewBox="0 0 100 100" aria-hidden>
            {Array.from({ length: 36 }, (_, k) => (
              <circle key={k} cx={8 + (k % 6) * 17} cy={8 + Math.floor(k / 6) * 17} r="1.8" fill={theme.accent2} />
            ))}
          </svg>
        </>
      );
  }
}

function Waves({ colors }: { colors: [string, string] }) {
  return (
    <div className="absolute inset-x-0 bottom-0 h-24 overflow-hidden" aria-hidden>
      {colors.map((c, i) => (
        <svg
          key={i}
          className="kb-anim absolute bottom-0 h-full w-[200%]"
          style={{ animation: `kb-wave ${16 + i * 7}s linear infinite`, bottom: i * -10 }}
          viewBox="0 0 1200 100"
          preserveAspectRatio="none"
        >
          <path d="M0 50 Q75 20 150 50 T300 50 T450 50 T600 50 T750 50 T900 50 T1050 50 T1200 50 V100 H0Z" fill={c} />
        </svg>
      ))}
    </div>
  );
}

export default function ThemeBackdrop({ theme, image, className }: { theme: KioskTheme; image?: string | null; className?: string }) {
  return (
    <div className={className ?? 'pointer-events-none absolute inset-0 overflow-hidden'} style={{ background: theme.bg }} aria-hidden>
      <style>{CSS}</style>
      {image && (
        <>
          <div className="absolute inset-0 bg-cover bg-center" style={{ backgroundImage: `url(${JSON.stringify(image)})` }} />
          <div className="absolute inset-0 bg-white/45" />
        </>
      )}
      <div className="absolute -left-[10%] -top-[20%] h-[70vh] w-[60vw] rounded-full blur-3xl" style={{ background: theme.glowA }} />
      <div className="absolute -bottom-[25%] -right-[10%] h-[70vh] w-[60vw] rounded-full blur-3xl" style={{ background: theme.glowB }} />
      <Ornaments theme={theme} />
      <Particles theme={theme} />
    </div>
  );
}
