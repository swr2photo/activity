'use client';

import React, { useId } from 'react';
import { cn } from '@/lib/utils';

export type MascotMood =
  | 'info'
  | 'default'
  | 'success'
  | 'warning'
  | 'error'
  | 'loading'
  | 'search'
  | 'calendar'
  | 'inbox'
  | 'sleep'
  | 'lost'
  | 'locked'
  | 'maintenance';

type SccMascotProps = {
  mood?: MascotMood;
  /** full = เต็มตัวพร้อมพร็อพประกอบ, bust = ซูมใกล้เน้นหน้าการ์ตูนสำหรับกล่องแจ้งเตือน/แถบสถานะขนาดกะทัดรัด */
  variant?: 'full' | 'bust';
  className?: string;
  animate?: boolean;
};

type Palette = {
  accent: string;
  accentLight: string;
  glow: string;
  eye: string;
  cheek: string;
};

const PALETTE: Record<MascotMood, Palette> = {
  default: {
    accent: '#0b63ce',
    accentLight: '#38bdf8',
    glow: 'rgba(14, 165, 233, 0.22)',
    eye: '#38bdf8',
    cheek: '#7dd3fc',
  },
  info: {
    accent: '#0b63ce',
    accentLight: '#38bdf8',
    glow: 'rgba(14, 165, 233, 0.24)',
    eye: '#38bdf8',
    cheek: '#7dd3fc',
  },
  success: {
    accent: '#059669',
    accentLight: '#34d399',
    glow: 'rgba(16, 185, 129, 0.24)',
    eye: '#34d399',
    cheek: '#fda4af',
  },
  warning: {
    accent: '#d97706',
    accentLight: '#fbbf24',
    glow: 'rgba(245, 158, 11, 0.24)',
    eye: '#fbbf24',
    cheek: '#fdba74',
  },
  error: {
    accent: '#e11d48',
    accentLight: '#fb7185',
    glow: 'rgba(244, 63, 94, 0.24)',
    eye: '#fb7185',
    cheek: '#fda4af',
  },
  loading: {
    accent: '#0b63ce',
    accentLight: '#22d3ee',
    glow: 'rgba(14, 165, 233, 0.24)',
    eye: '#38bdf8',
    cheek: '#7dd3fc',
  },
  search: {
    accent: '#0284c7',
    accentLight: '#38bdf8',
    glow: 'rgba(14, 165, 233, 0.22)',
    eye: '#38bdf8',
    cheek: '#bae6fd',
  },
  calendar: {
    accent: '#0b63ce',
    accentLight: '#14b8a6',
    glow: 'rgba(20, 184, 166, 0.22)',
    eye: '#2dd4bf',
    cheek: '#fda4af',
  },
  inbox: {
    accent: '#3b82f6',
    accentLight: '#7dd3fc',
    glow: 'rgba(59, 130, 246, 0.2)',
    eye: '#7dd3fc',
    cheek: '#fbcfe8',
  },
  sleep: {
    accent: '#6366f1',
    accentLight: '#93c5fd',
    glow: 'rgba(99, 102, 241, 0.2)',
    eye: '#93c5fd',
    cheek: '#f9a8d4',
  },
  lost: {
    accent: '#0284c7',
    accentLight: '#6366f1',
    glow: 'rgba(99, 102, 241, 0.22)',
    eye: '#38bdf8',
    cheek: '#c4b5fd',
  },
  locked: {
    accent: '#7c3aed',
    accentLight: '#a78bfa',
    glow: 'rgba(139, 92, 246, 0.24)',
    eye: '#c4b5fd',
    cheek: '#f9a8d4',
  },
  maintenance: {
    accent: '#d97706',
    accentLight: '#fbbf24',
    glow: 'rgba(245, 158, 11, 0.22)',
    eye: '#38bdf8',
    cheek: '#fde68a',
  },
};

/**
 * น้อง SCC Bot — การ์ตูนมาสคอตประจำเว็บ SCC Event (ได้แรงบันดาลใจจากโลโก้ชุมนุมคอมพิวเตอร์ ม.อ.)
 * แสดงอารมณ์และท่าทางตามสถานะการแจ้งเตือนต่าง ๆ (error, warning, success, info, search, sleep ฯลฯ)
 */
export default function SccMascot({
  mood = 'info',
  variant = 'full',
  className,
  animate = true,
}: SccMascotProps) {
  const uid = useId().replace(/:/g, '');
  const p = PALETTE[mood] ?? PALETTE.info;
  const isBust = variant === 'bust';
  const viewBox = isBust ? '12 8 96 86' : '0 0 120 120';

  const shellId = `${uid}-shell`;
  const visorId = `${uid}-visor`;
  const accentId = `${uid}-accent`;
  const glowId = `${uid}-glow`;

  const motionClass = !animate
    ? ''
    : mood === 'error'
      ? 'mascot-tilt'
      : 'mascot-bob';

  return (
    <svg
      viewBox={viewBox}
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className={cn('shrink-0 select-none', className)}
    >
      <defs>
        <radialGradient id={glowId} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor={p.glow} />
          <stop offset="72%" stopColor={p.glow} stopOpacity="0.18" />
          <stop offset="100%" stopColor={p.glow} stopOpacity="0" />
        </radialGradient>
        <linearGradient id={shellId} x1="30" y1="26" x2="92" y2="96" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#ffffff" />
          <stop offset="58%" stopColor="#eef5fd" />
          <stop offset="100%" stopColor="#d4e4f7" />
        </linearGradient>
        <linearGradient id={visorId} x1="38" y1="40" x2="84" y2="74" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#0f1b33" />
          <stop offset="100%" stopColor="#1c2f4f" />
        </linearGradient>
        <linearGradient id={accentId} x1="20" y1="14" x2="98" y2="96" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={p.accentLight} />
          <stop offset="100%" stopColor={p.accent} />
        </linearGradient>
      </defs>

      {/* แสงออร่าพื้นหลังตามอารมณ์ */}
      <circle cx="60" cy={isBust ? 54 : 62} r={isBust ? 42 : 52} fill={`url(#${glowId})`} />

      {/* เงาใต้ตัว (เฉพาะเต็มตัว) */}
      {!isBust && <ellipse cx="60" cy="111" rx="26" ry="4.2" fill="#0f172a" opacity="0.1" />}

      {/* กลุ่มตัวการ์ตูน */}
      <g className={motionClass}>
        {/* ====== ลำตัวและแขน (โหมดเต็มตัว) ====== */}
        {!isBust && (
          <g>
            {/* แขนซ้าย */}
            {mood === 'success' ? (
              <path
                d="M42 86 C32 82 26 74 24 64"
                stroke={`url(#${shellId})`}
                strokeWidth="9.5"
                strokeLinecap="round"
              />
            ) : mood === 'warning' ? (
              <path
                d="M42 86 C33 83 28 77 27 69"
                stroke={`url(#${shellId})`}
                strokeWidth="9.5"
                strokeLinecap="round"
              />
            ) : (
              <path
                d="M42 86 C34 89 30 94 31 99"
                stroke={`url(#${shellId})`}
                strokeWidth="9"
                strokeLinecap="round"
              />
            )}
            {/* ขอบแขนซ้าย */}
            {mood === 'success' ? (
              <path
                d="M42 86 C32 82 26 74 24 64"
                stroke="#94b3d8"
                strokeOpacity="0.45"
                strokeWidth="9.5"
                strokeLinecap="round"
                fill="none"
              />
            ) : null}

            {/* แขนขวา */}
            {mood === 'success' ? (
              <path
                d="M78 86 C88 82 94 74 96 64"
                stroke={`url(#${shellId})`}
                strokeWidth="9.5"
                strokeLinecap="round"
              />
            ) : (
              <path
                d="M78 86 C86 89 90 94 89 99"
                stroke={`url(#${shellId})`}
                strokeWidth="9"
                strokeLinecap="round"
              />
            )}

            {/* ลำตัวแคปซูล + ลายวงจรสื่อถึงโลโก้ PSU SCC */}
            <rect
              x="41"
              y="77"
              width="38"
              height="27"
              rx="13.5"
              fill={`url(#${shellId})`}
              stroke="#a8c2e0"
              strokeWidth="1.6"
            />
            {/* ขาจิ๋ว */}
            <rect x="48" y="99" width="8.5" height="8" rx="4.2" fill={`url(#${accentId})`} />
            <rect x="63.5" y="99" width="8.5" height="8" rx="4.2" fill={`url(#${accentId})`} />

            {/* ลายเส้นวงจร 3 ขาบนหน้าอก (เอกลักษณ์โลโก้ PSU SCC) */}
            <g stroke={p.accent} strokeWidth="1.6" strokeLinecap="round" opacity="0.65">
              <line x1="53" y1="101" x2="53" y2="93" />
              <line x1="60" y1="101" x2="60" y2="89.5" />
              <line x1="67" y1="101" x2="67" y2="93" />
            </g>
            <circle cx="53" cy="92.5" r="2" fill={p.accentLight} />
            <circle cx="60" cy="89" r="2.4" fill={p.accent} />
            <circle cx="67" cy="92.5" r="2" fill={p.accentLight} />
          </g>
        )}

        {/* โชว์ไหล่เล็กน้อยในโหมด bust */}
        {isBust && (
          <path
            d="M42 88 C42 79 49 76 60 76 C71 76 78 79 78 88 L78 96 L42 96 Z"
            fill={`url(#${shellId})`}
            stroke="#a8c2e0"
            strokeWidth="1.6"
          />
        )}

        {/* ====== หูฟัง/พอดด้านข้าง ====== */}
        <rect
          x="21.5"
          y="49"
          width="9.5"
          height="19"
          rx="4.75"
          fill={`url(#${accentId})`}
        />
        <circle cx="26.2" cy="58.5" r="2.1" fill="#ffffff" opacity="0.85" />
        <rect
          x="89"
          y="49"
          width="9.5"
          height="19"
          rx="4.75"
          fill={`url(#${accentId})`}
        />
        <circle cx="93.8" cy="58.5" r="2.1" fill="#ffffff" opacity="0.85" />

        {/* ====== เสาอากาศ + หงอนลูกศรขึ้น (สื่อถึงโลโก้ PSU SCC) หรือหมวกนิรภัย ====== */}
        {mood === 'maintenance' ? (
          <g>
            {/* หมวกช่างสีเหลืองสด */}
            <path
              d="M34 40 C35 23 47 16 60 16 C73 16 85 23 86 40 Z"
              fill="#fbbf24"
              stroke="#d97706"
              strokeWidth="1.8"
            />
            <path d="M54 17 L66 17 L64 36 L56 36 Z" fill="#fef3c7" opacity="0.7" />
            <rect x="29" y="37" width="62" height="6.5" rx="3.2" fill="#f59e0b" stroke="#b45309" strokeWidth="1.4" />
          </g>
        ) : (
          <g>
            {/* สัญลักษณ์ลูกศรกราฟขึ้นเล็ก ๆ เหนือหัว (เอกลักษณ์โลโก้ SCC) */}
            <path
              d="M44 33 L51 24 L56 28 L64 19"
              stroke={`url(#${accentId})`}
              strokeWidth="3.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path
              d="M59.5 19 H64.5 V24"
              stroke={`url(#${accentId})`}
              strokeWidth="3.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            {/* เสาอากาศลูกบอลเรืองแสง */}
            <path
              d="M71 32 C72 25 75 22 79 20"
              stroke="#94b3d8"
              strokeWidth="2.8"
              strokeLinecap="round"
            />
            <circle cx="80.5" cy="18.5" r="5" fill={`url(#${accentId})`} />
            <circle cx="79" cy="17" r="1.5" fill="#ffffff" opacity="0.85" />
            {mood === 'loading' && (
              <circle
                cx="80.5"
                cy="18.5"
                r="9"
                stroke={p.accentLight}
                strokeWidth="1.8"
                strokeDasharray="6 6"
                className={animate ? 'animate-spin-slow' : ''}
                style={{ transformOrigin: '80.5px 18.5px' }}
              />
            )}
          </g>
        )}

        {/* ====== ส่วนหัวการ์ตูนทรงมน 3 มิติ ====== */}
        <rect
          x="27.5"
          y="30"
          width="65"
          height="51"
          rx="23.5"
          fill={`url(#${shellId})`}
          stroke="#a8c2e0"
          strokeWidth="1.8"
        />
        {/* ไฮไลต์เงาสะท้อนด้านบนหัว */}
        <path
          d="M40 36.5 Q60 32 80 36.5"
          stroke="#ffffff"
          strokeWidth="3"
          strokeLinecap="round"
          opacity="0.9"
        />

        {/* ====== หน้าจอ Visor สีกรมท่าเข้ม ====== */}
        <rect
          x="35.5"
          y="40.5"
          width="49"
          height="32.5"
          rx="14"
          fill={`url(#${visorId})`}
        />
        {/* แสงสะท้อนกระจกบน Visor */}
        <path
          d="M42 45.5 Q51 42.8 60 44.5"
          stroke="#ffffff"
          strokeWidth="2.2"
          strokeLinecap="round"
          opacity="0.22"
        />

        {/* ====== สีหน้าและแววตาตามอารมณ์ ====== */}
        {(mood === 'info' || mood === 'default' || mood === 'calendar') && (
          <g>
            {/* แก้มชมพู/ฟ้าอ่อน */}
            <ellipse cx="44" cy="63" rx="3.4" ry="2" fill={p.cheek} opacity="0.45" />
            <ellipse cx="76" cy="63" rx="3.4" ry="2" fill={p.cheek} opacity="0.45" />
            {/* ตาเรืองแสงทรงรีแบบโลโก้ SCC */}
            <g className={animate ? 'mascot-blink' : ''}>
              <rect x="46" y="49.5" width="7.5" height="11.5" rx="3.75" fill={p.eye} />
              <rect x="66.5" y="49.5" width="7.5" height="11.5" rx="3.75" fill={p.eye} />
              <circle cx="48.5" cy="52.6" r="1.5" fill="#ffffff" />
              <circle cx="69" cy="52.6" r="1.5" fill="#ffffff" />
            </g>
            {/* รอยยิ้มเป็นมิตร */}
            <path
              d="M55.5 64 Q60 67.8 64.5 64"
              stroke={p.eye}
              strokeWidth="2.2"
              strokeLinecap="round"
            />
          </g>
        )}

        {mood === 'success' && (
          <g>
            <ellipse cx="43.5" cy="62.5" rx="4" ry="2.3" fill="#fb7185" opacity="0.55" />
            <ellipse cx="76.5" cy="62.5" rx="4" ry="2.3" fill="#fb7185" opacity="0.55" />
            {/* ตายิ้มโค้งดีใจ */}
            <path d="M44.5 57.5 Q49.8 50.5 55 57.5" stroke={p.eye} strokeWidth="3.2" strokeLinecap="round" />
            <path d="M65 57.5 Q70.2 50.5 75.5 57.5" stroke={p.eye} strokeWidth="3.2" strokeLinecap="round" />
            {/* ปากยิ้มกว้าง */}
            <path d="M54 62.5 Q60 69.5 66 62.5 Z" fill={p.eye} />
          </g>
        )}

        {mood === 'error' && (
          <g>
            <ellipse cx="43.5" cy="63" rx="3.6" ry="2" fill="#fda4af" opacity="0.45" />
            <ellipse cx="76.5" cy="63" rx="3.6" ry="2" fill="#fda4af" opacity="0.45" />
            {/* ตา > < มึน/ตกใจน่ารัก */}
            <path d="M45.5 51.5 L53 55.8 L45.5 60" stroke={p.eye} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
            <path d="M74.5 51.5 L67 55.8 L74.5 60" stroke={p.eye} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
            {/* ปากหยักงง ๆ */}
            <path
              d="M53.5 65.5 Q56.8 62.8 60 65.5 Q63.2 68.2 66.5 65.5"
              stroke={p.eye}
              strokeWidth="2.2"
              strokeLinecap="round"
            />
            {/* หยดเหงื่อสีฟ้าข้างแก้ม */}
            <path
              d="M86 38 C86 38 90 43.2 90 45.8 C90 48 88.2 49.6 86 49.6 C83.8 49.6 82 48 82 45.8 C82 43.2 86 38 86 38 Z"
              fill="#38bdf8"
              stroke="#ffffff"
              strokeWidth="1.2"
            />
          </g>
        )}

        {mood === 'warning' && (
          <g>
            {/* คิ้วยกตกใจ */}
            <path d="M45 48.5 L53.5 46.8" stroke={p.eye} strokeWidth="2" strokeLinecap="round" opacity="0.85" />
            <path d="M75 48.5 L66.5 46.8" stroke={p.eye} strokeWidth="2" strokeLinecap="round" opacity="0.85" />
            {/* ตาโต */}
            <circle cx="49.5" cy="56" r="4.8" fill={p.eye} />
            <circle cx="70.5" cy="56" r="4.8" fill={p.eye} />
            <circle cx="48.2" cy="54.5" r="1.7" fill="#ffffff" />
            <circle cx="69.2" cy="54.5" r="1.7" fill="#ffffff" />
            {/* ปากจู๋ตกใจ */}
            <circle cx="60" cy="65.2" r="2.7" stroke={p.eye} strokeWidth="2.1" />
          </g>
        )}

        {mood === 'loading' && (
          <g>
            {/* ตาตั้งใจทำงาน */}
            <rect x="46.5" y="51" width="7" height="8" rx="3.5" fill={p.eye} />
            <rect x="66.5" y="51" width="7" height="8" rx="3.5" fill={p.eye} />
            {/* จุดโหลด 3 จุดเรืองแสง */}
            <circle cx="52.5" cy="65.5" r="2" fill="#7dd3fc" className={animate ? 'animate-blink' : ''} />
            <circle cx="60" cy="65.5" r="2" fill="#38bdf8" className={animate ? 'animate-blink [animation-delay:250ms]' : ''} />
            <circle cx="67.5" cy="65.5" r="2" fill="#2dd4bf" className={animate ? 'animate-blink [animation-delay:500ms]' : ''} />
          </g>
        )}

        {mood === 'search' && (
          <g>
            {/* ตาโตข้างเล็กข้างแบบสงสัย */}
            <circle cx="50" cy="55.5" r="5" fill={p.eye} />
            <circle cx="51.4" cy="54.2" r="1.7" fill="#ffffff" />
            <circle cx="70.5" cy="56" r="3.6" fill={p.eye} />
            <circle cx="71.4" cy="55" r="1.2" fill="#ffffff" />
            <path d="M56 65 Q60 66.5 64 64.5" stroke={p.eye} strokeWidth="2.1" strokeLinecap="round" />
          </g>
        )}

        {(mood === 'sleep' || mood === 'inbox') && (
          <g>
            <ellipse cx="43.5" cy="62" rx="3.8" ry="2.1" fill="#f9a8d4" opacity="0.5" />
            <ellipse cx="76.5" cy="62" rx="3.8" ry="2.1" fill="#f9a8d4" opacity="0.5" />
            {/* ตาหลับพักผ่อนสบาย */}
            <path d="M44.5 55 Q49.8 60.5 55 55" stroke={p.eye} strokeWidth="2.8" strokeLinecap="round" />
            <path d="M65 55 Q70.2 60.5 75.5 55" stroke={p.eye} strokeWidth="2.8" strokeLinecap="round" />
            <circle cx="60" cy="64.5" r="2" fill={p.eye} opacity="0.7" />
          </g>
        )}

        {mood === 'lost' && (
          <g>
            <circle cx="49.5" cy="55.5" r="4.6" fill={p.eye} />
            <circle cx="51" cy="53.8" r="1.5" fill="#ffffff" />
            <circle cx="70.5" cy="54.5" r="4.6" fill={p.eye} />
            <circle cx="72" cy="52.8" r="1.5" fill="#ffffff" />
            <path d="M55 65.5 Q60 63 65 65.5" stroke={p.eye} strokeWidth="2.2" strokeLinecap="round" />
          </g>
        )}

        {mood === 'locked' && (
          <g>
            <path d="M44.5 50 L53 47.5" stroke={p.eye} strokeWidth="2" strokeLinecap="round" />
            <path d="M75.5 50 L67 47.5" stroke={p.eye} strokeWidth="2" strokeLinecap="round" />
            <circle cx="49.5" cy="56.5" r="4.2" fill={p.eye} />
            <circle cx="70.5" cy="56.5" r="4.2" fill={p.eye} />
            <circle cx="48.5" cy="55.2" r="1.4" fill="#ffffff" />
            <circle cx="69.5" cy="55.2" r="1.4" fill="#ffffff" />
            <path d="M55.5 66 Q60 63.2 64.5 66" stroke={p.eye} strokeWidth="2.1" strokeLinecap="round" />
          </g>
        )}

        {mood === 'maintenance' && (
          <g>
            <ellipse cx="43.5" cy="63" rx="3.4" ry="2" fill="#fde68a" opacity="0.45" />
            <ellipse cx="76.5" cy="63" rx="3.4" ry="2" fill="#fde68a" opacity="0.45" />
            <path d="M45 57 Q49.8 51.5 54.5 57" stroke={p.eye} strokeWidth="3" strokeLinecap="round" />
            <path d="M65.5 57 Q70.2 51.5 75 57" stroke={p.eye} strokeWidth="3" strokeLinecap="round" />
            <path d="M54.5 63.5 Q60 68 65.5 63.5" stroke={p.eye} strokeWidth="2.4" strokeLinecap="round" />
          </g>
        )}

        {/* ====== พร็อพประกอบด้านนอกตามสถานะ ====== */}
        {mood === 'success' && (
          <g className={animate ? 'mascot-spark' : ''}>
            <path
              d="M22 28 L24 33 L29 35 L24 37 L22 42 L20 37 L15 35 L20 33 Z"
              fill="#fbbf24"
            />
            <path
              d="M99 30 L100.6 34.2 L104.8 35.8 L100.6 37.4 L99 41.6 L97.4 37.4 L93.2 35.8 L97.4 34.2 Z"
              fill="#34d399"
            />
            <circle cx="30" cy="21" r="2.6" fill="#38bdf8" />
            <circle cx="95" cy="52" r="2.2" fill="#fbbf24" />
          </g>
        )}

        {mood === 'warning' && (
          <g className={animate ? 'mascot-spark' : ''}>
            {/* ป้ายเตือนสามเหลี่ยมการ์ตูนลอยข้างหัว */}
            <path
              d="M97 19 L109 39.5 C109.7 40.7 108.8 42.2 107.4 42.2 H86.6 C85.2 42.2 84.3 40.7 85 39.5 L97 19 Z"
              fill="#fbbf24"
              stroke="#ffffff"
              strokeWidth="2.2"
              strokeLinejoin="round"
            />
            <line x1="97" y1="27.5" x2="97" y2="34" stroke="#78350f" strokeWidth="2.6" strokeLinecap="round" />
            <circle cx="97" cy="38.1" r="1.5" fill="#78350f" />
          </g>
        )}

        {mood === 'error' && (
          <g>
            {/* ประกายช็อตไฟฟ้าสีแดงอมส้ม */}
            <path
              d="M17 36 L25 32 L21 39 L28 37 L19 45"
              stroke="#fb7185"
              strokeWidth="2.6"
              strokeLinecap="round"
              strokeLinejoin="round"
              className={animate ? 'mascot-spark' : ''}
            />
            {/* ป้ายกากบาทเล็กด้านขวาบน (หรือสายปลั๊กหลุดในโหมดเต็มตัว) */}
            {!isBust && (
              <g>
                <path d="M88 94 C96 94 100 88 100 82" stroke="#64748b" strokeWidth="3.2" strokeLinecap="round" />
                <rect x="95.5" y="74" width="9" height="8" rx="2.5" fill="#f43f5e" />
                <line x1="98" y1="70.5" x2="98" y2="74" stroke="#94a3b8" strokeWidth="2" strokeLinecap="round" />
                <line x1="102" y1="70.5" x2="102" y2="74" stroke="#94a3b8" strokeWidth="2" strokeLinecap="round" />
              </g>
            )}
          </g>
        )}

        {(mood === 'info' || mood === 'default') && (
          <g className={animate ? 'mascot-spark' : ''}>
            {/* ฟองข้อความไอเดียสีฟ้าสว่าง */}
            <circle cx="98" cy="31" r="9.5" fill={`url(#${accentId})`} stroke="#ffffff" strokeWidth="2" />
            <line x1="98" y1="30.5" x2="98" y2="35.5" stroke="#ffffff" strokeWidth="2.3" strokeLinecap="round" />
            <circle cx="98" cy="26.8" r="1.4" fill="#ffffff" />
          </g>
        )}

        {(mood === 'sleep' || mood === 'inbox') && (
          <g fill={p.accentLight} fontWeight="800" fontFamily="var(--font-display), sans-serif">
            <text x="86" y="34" fontSize="11" className={animate ? 'mascot-zzz' : ''}>z</text>
            <text x="95" y="24" fontSize="14" className={animate ? 'mascot-zzz [animation-delay:0.9s]' : ''}>Z</text>
          </g>
        )}

        {mood === 'search' && !isBust && (
          <g>
            {/* เครื่องหมาย ? ลอยด้านซ้าย */}
            <circle cx="24" cy="33" r="9" fill="#e0f2fe" stroke="#38bdf8" strokeWidth="2" />
            <text
              x="24"
              y="37.5"
              textAnchor="middle"
              fontSize="12"
              fontWeight="800"
              fill="#0284c7"
              fontFamily="var(--font-display), sans-serif"
            >
              ?
            </text>
            {/* แว่นขยายการ์ตูน */}
            <circle cx="88" cy="84" r="11.5" fill="#e0f2fe" fillOpacity="0.9" stroke="#0284c7" strokeWidth="3.6" />
            <path d="M83 80 Q86 77 91 79" stroke="#ffffff" strokeWidth="2.2" strokeLinecap="round" />
            <line x1="96.5" y1="92.5" x2="105" y2="101" stroke="#0b63ce" strokeWidth="4.6" strokeLinecap="round" />
          </g>
        )}

        {mood === 'calendar' && !isBust && (
          <g>
            {/* การ์ดปฏิทินจิ๋ว */}
            <rect x="78" y="76" width="26" height="24" rx="6" fill="#ffffff" stroke="#0ea5e9" strokeWidth="2.2" />
            <path d="M78 82 C78 78.7 80.7 76 84 76 H98 C101.3 76 104 78.7 104 82 V85 H78 Z" fill="#0b63ce" />
            <line x1="85" y1="73" x2="85" y2="78" stroke="#0b63ce" strokeWidth="2.5" strokeLinecap="round" />
            <line x1="97" y1="73" x2="97" y2="78" stroke="#0b63ce" strokeWidth="2.5" strokeLinecap="round" />
            <circle cx="86" cy="91" r="1.8" fill="#94a3b8" />
            <circle cx="91" cy="91" r="1.8" fill="#14b8a6" />
            <circle cx="96" cy="91" r="1.8" fill="#94a3b8" />
          </g>
        )}

        {mood === 'lost' && !isBust && (
          <g>
            {/* ป้าย ? บนแผนที่ */}
            <circle cx="24" cy="30" r="9.5" fill="#e0e7ff" stroke="#6366f1" strokeWidth="2" />
            <text
              x="24"
              y="34.5"
              textAnchor="middle"
              fontSize="12.5"
              fontWeight="800"
              fill="#4f46e5"
              fontFamily="var(--font-display), sans-serif"
            >
              ?
            </text>
            {/* แผนที่พับจิ๋ว */}
            <path
              d="M78 82 L87 78 L96 82 L105 78 V98 L96 102 L87 98 L78 102 Z"
              fill="#ffffff"
              stroke="#38bdf8"
              strokeWidth="2"
              strokeLinejoin="round"
            />
            <path d="M87 78 V98 M96 82 V102" stroke="#bae6fd" strokeWidth="1.6" />
            <path d="M82 90 Q91 85 101 91" stroke="#6366f1" strokeWidth="2" strokeDasharray="2 3" strokeLinecap="round" />
          </g>
        )}

        {mood === 'locked' && !isBust && (
          <g>
            {/* แม่กุญแจการ์ตูน */}
            <path d="M86 84 V79 C86 75.5 88.8 73 92 73 C95.2 73 98 75.5 98 79 V84" stroke="#7c3aed" strokeWidth="3.2" strokeLinecap="round" />
            <rect x="81" y="83" width="22" height="18" rx="5.5" fill={`url(#${accentId})`} stroke="#ffffff" strokeWidth="1.8" />
            <circle cx="92" cy="90.5" r="2.3" fill="#ffffff" />
            <line x1="92" y1="92.5" x2="92" y2="96" stroke="#ffffff" strokeWidth="2" strokeLinecap="round" />
          </g>
        )}

        {mood === 'maintenance' && !isBust && (
          <g transform="rotate(28 94 86)">
            {/* ประแจช่างการ์ตูน */}
            <path
              d="M89 74 A7 7 0 0 1 99 74 L95 79 L97 82 L101 79 A7 7 0 0 1 94 86 V101 A3 3 0 0 1 88 101 V86 A7 7 0 0 1 89 74 Z"
              fill="#94a3b8"
              stroke="#475569"
              strokeWidth="1.6"
            />
          </g>
        )}
      </g>
    </svg>
  );
}
