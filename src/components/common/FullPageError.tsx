'use client';

import React from 'react';
import SccMascot, { type MascotMood } from '@/components/graphics/SccMascot';

/* =====================================================================
 * FullPageError — หน้าแสดงข้อผิดพลาดแบบเต็มจอ พร้อมภาพเวกเตอร์ประกอบ
 * ใช้ร่วมกันได้ทุกหน้า (register, short link, ฯลฯ)
 * ===================================================================== */

export type FullPageErrorVariant =
  | 'expired'      // QR / ลิงก์หมดอายุ
  | 'notfound'     // ไม่พบข้อมูล
  | 'locked'       // ถูกปิดใช้งาน / ไม่มีสิทธิ์ / ลงทะเบียนซ้ำไม่ได้
  | 'blocked'      // ถูกจำกัดการเข้าถึง (IP block)
  | 'maintenance'  // ระบบปิดปรับปรุง
  | 'warning';     // ข้อผิดพลาดทั่วไป

export interface FullPageErrorAction {
  label: string;
  onClick?: () => void;
  href?: string;
  kind?: 'primary' | 'ghost';
}

interface FullPageErrorProps {
  variant?: FullPageErrorVariant;
  title: string;
  message: string;
  /** โค้ดสั้น ๆ แสดงบน chip เช่น QR_EXPIRED */
  code?: string;
  actions?: FullPageErrorAction[];
  footerText?: string;
}

const THEME: Record<FullPageErrorVariant, {
  gradFrom: string;
  gradTo: string;
  soft: string;
  chipBg: string;
  chipText: string;
  blobA: string;
  blobB: string;
}> = {
  expired: {
    gradFrom: '#f59e0b', gradTo: '#ef4444',
    soft: 'rgba(245, 158, 11, 0.1)',
    chipBg: 'rgba(245, 158, 11, 0.12)', chipText: '#b45309',
    blobA: 'rgba(251, 191, 36, 0.22)', blobB: 'rgba(248, 113, 113, 0.18)',
  },
  notfound: {
    gradFrom: '#0ea5e9', gradTo: '#6366f1',
    soft: 'rgba(14, 165, 233, 0.1)',
    chipBg: 'rgba(14, 165, 233, 0.12)', chipText: '#0369a1',
    blobA: 'rgba(56, 189, 248, 0.22)', blobB: 'rgba(129, 140, 248, 0.18)',
  },
  locked: {
    gradFrom: '#6366f1', gradTo: '#9333ea',
    soft: 'rgba(99, 102, 241, 0.1)',
    chipBg: 'rgba(99, 102, 241, 0.12)', chipText: '#4338ca',
    blobA: 'rgba(129, 140, 248, 0.22)', blobB: 'rgba(192, 132, 252, 0.18)',
  },
  blocked: {
    gradFrom: '#f43f5e', gradTo: '#dc2626',
    soft: 'rgba(244, 63, 94, 0.1)',
    chipBg: 'rgba(244, 63, 94, 0.12)', chipText: '#be123c',
    blobA: 'rgba(251, 113, 133, 0.22)', blobB: 'rgba(252, 165, 165, 0.2)',
  },
  maintenance: {
    gradFrom: '#64748b', gradTo: '#334155',
    soft: 'rgba(100, 116, 139, 0.1)',
    chipBg: 'rgba(100, 116, 139, 0.12)', chipText: '#475569',
    blobA: 'rgba(148, 163, 184, 0.25)', blobB: 'rgba(251, 191, 36, 0.16)',
  },
  warning: {
    gradFrom: '#f59e0b', gradTo: '#f97316',
    soft: 'rgba(245, 158, 11, 0.1)',
    chipBg: 'rgba(245, 158, 11, 0.12)', chipText: '#b45309',
    blobA: 'rgba(252, 211, 77, 0.24)', blobB: 'rgba(253, 186, 116, 0.18)',
  },
};

/* ---------------------------------------------------------------------
 * การ์ตูนมาสคอต น้อง SCC Bot ประจำแต่ละสถานะข้อผิดพลาด
 * ------------------------------------------------------------------- */

const VARIANT_MASCOT_MOOD: Record<FullPageErrorVariant, MascotMood> = {
  expired: 'warning',
  notfound: 'lost',
  locked: 'locked',
  blocked: 'error',
  maintenance: 'maintenance',
  warning: 'warning',
};

const MascotScene: React.FC<{ variant: FullPageErrorVariant }> = ({ variant }) => {
  const t = THEME[variant];
  const mood = VARIANT_MASCOT_MOOD[variant];
  return (
    <div className="relative mx-auto flex h-48 w-48 items-center justify-center md:h-56 md:w-56">
      <span
        aria-hidden
        className="pointer-events-none absolute inset-3 rounded-full"
        style={{ background: t.soft }}
      />
      <span
        aria-hidden
        className="pointer-events-none absolute inset-1 rounded-full border border-dashed animate-fpe-spin"
        style={{ borderColor: `${t.gradFrom}45` }}
      />
      <SccMascot mood={mood} className="relative z-10 h-44 w-44 drop-shadow-xl md:h-52 md:w-52" />
    </div>
  );
};

/* ---------------------------------------------------------------------
 * Component หลัก
 * ------------------------------------------------------------------- */

export const FullPageError: React.FC<FullPageErrorProps> = ({
  variant = 'warning',
  title,
  message,
  code,
  actions = [],
  footerText = 'ระบบลงทะเบียนกิจกรรม | ชุมนุมคอมพิวเตอร์ มหาวิทยาลัยสงขลานครินทร์ วิทยาเขตหาดใหญ่',
}) => {
  const t = THEME[variant];

  return (
    <div className="min-h-[100svh] w-full flex flex-col items-center justify-center relative overflow-hidden font-sans bg-gradient-to-b from-slate-50 via-white to-slate-50 dark:from-slate-950 dark:via-slate-900 dark:to-slate-950 px-6 py-12">
      <style dangerouslySetInnerHTML={{ __html: `
        @keyframes fpe-float {
          0%, 100% { transform: translateY(0px); }
          50% { transform: translateY(-10px); }
        }
        @keyframes fpe-spin {
          from { transform: rotate(0deg); }
          to { transform: rotate(360deg); }
        }
        @keyframes fpe-spin-rev {
          from { transform: rotate(360deg); }
          to { transform: rotate(0deg); }
        }
        @keyframes fpe-rise {
          from { opacity: 0; transform: translateY(16px); }
          to { opacity: 1; transform: translateY(0); }
        }
        .animate-fpe-float { animation: fpe-float 4.5s ease-in-out infinite; }
        .animate-fpe-spin { animation: fpe-spin 26s linear infinite; }
        .animate-fpe-spin-rev { animation: fpe-spin-rev 34s linear infinite; }
        .fpe-rise { animation: fpe-rise 0.55s cubic-bezier(0.22, 1, 0.36, 1) both; }
        .fpe-rise-1 { animation-delay: 0.05s; }
        .fpe-rise-2 { animation-delay: 0.14s; }
        .fpe-rise-3 { animation-delay: 0.22s; }
        .fpe-rise-4 { animation-delay: 0.3s; }
      `}} />

      {/* Decorative background blobs */}
      <div
        className="absolute top-[-18%] left-[-12%] w-[520px] h-[520px] rounded-full blur-[90px] pointer-events-none"
        style={{ background: t.blobA }}
      />
      <div
        className="absolute bottom-[-18%] right-[-12%] w-[520px] h-[520px] rounded-full blur-[90px] pointer-events-none"
        style={{ background: t.blobB }}
      />
      {/* Dot grid texture */}
      <div
        className="absolute inset-0 pointer-events-none opacity-[0.35]"
        style={{
          backgroundImage: 'radial-gradient(rgba(100, 116, 139, 0.14) 1px, transparent 1px)',
          backgroundSize: '26px 26px',
          maskImage: 'radial-gradient(ellipse 70% 60% at 50% 45%, black 30%, transparent 75%)',
          WebkitMaskImage: 'radial-gradient(ellipse 70% 60% at 50% 45%, black 30%, transparent 75%)',
        }}
      />

      <div className="relative z-10 w-full max-w-xl text-center flex-1 flex flex-col items-center justify-center">
        {/* Cartoon mascot illustration */}
        <div className="fpe-rise fpe-rise-1 mb-2">
          <MascotScene variant={variant} />
        </div>

        {/* Error code chip */}
        {code && (
          <div className="fpe-rise fpe-rise-2 mb-4">
            <span
              className="inline-block text-[11px] font-black tracking-[0.18em] uppercase px-3.5 py-1.5 rounded-full font-mono"
              style={{ background: t.chipBg, color: t.chipText }}
            >
              {code}
            </span>
          </div>
        )}

        <h1 className="fpe-rise fpe-rise-2 mb-3 font-display text-2xl font-bold leading-snug tracking-tight text-slate-900 dark:text-slate-50 md:text-[28px]">
          {title}
        </h1>
        <p className="fpe-rise fpe-rise-3 text-[15px] text-slate-500 dark:text-slate-400 leading-relaxed font-medium max-w-md mx-auto mb-9">
          {message}
        </p>

        {/* Actions */}
        {actions.length > 0 && (
          <div className="fpe-rise fpe-rise-4 flex flex-col sm:flex-row items-center justify-center gap-3 w-full max-w-sm mx-auto">
            {actions.map((action, idx) => {
              const isPrimary = (action.kind ?? (idx === 0 ? 'primary' : 'ghost')) === 'primary';
              const className = isPrimary
                ? 'w-full sm:w-auto flex-1 py-3 px-7 rounded-2xl font-bold text-white text-sm shadow-lg transition-all duration-200 hover:scale-[1.02] hover:shadow-xl active:scale-[0.98]'
                : 'w-full sm:w-auto flex-1 py-3 px-7 rounded-2xl font-bold text-sm text-slate-600 dark:text-slate-300 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-sm transition-all duration-200 hover:bg-slate-50 dark:hover:bg-slate-800 hover:border-slate-300 dark:hover:border-slate-600 active:scale-[0.98]';
              const style = isPrimary
                ? { background: `linear-gradient(135deg, ${t.gradFrom}, ${t.gradTo})`, boxShadow: `0 12px 24px -8px ${t.gradTo}55` }
                : undefined;

              return action.href ? (
                <a key={idx} href={action.href} className={className} style={style}>
                  {action.label}
                </a>
              ) : (
                <button key={idx} onClick={action.onClick} className={className} style={style}>
                  {action.label}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Footer branding */}
      <div className="relative z-10 mt-10 text-center">
        <div className="w-48 h-[1px] bg-gradient-to-r from-transparent via-slate-300 to-transparent mx-auto mb-4" />
        <div className="text-[10px] text-slate-400 font-bold uppercase tracking-[0.14em] px-6">
          {footerText}
        </div>
      </div>
    </div>
  );
};

export default FullPageError;
