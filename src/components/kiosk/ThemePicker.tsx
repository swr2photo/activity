'use client';

/** ปุ่มเลือกธีมของจอสาธารณะ (สำหรับเจ้าหน้าที่) + hook จำค่าที่เลือกไว้ในเครื่อง */
import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Check, Palette, Sparkles } from 'lucide-react';
import { cn } from '@/lib/utils';
import {
  KIOSK_THEME_ORDER,
  KIOSK_THEMES,
  readThemeChoice,
  resolveKioskTheme,
  saveThemeChoice,
  seasonalTheme,
  type KioskTheme,
  type KioskThemeChoice,
} from './kioskThemes';

const EVT = 'scc:kiosk-theme-change';
const subscribe = (cb: () => void) => {
  window.addEventListener(EVT, cb);
  window.addEventListener('storage', cb);
  return () => {
    window.removeEventListener(EVT, cb);
    window.removeEventListener('storage', cb);
  };
};

export function useKioskTheme(): [KioskThemeChoice, (v: KioskThemeChoice) => void, KioskTheme] {
  const choice = useSyncExternalStore(subscribe, readThemeChoice, () => 'auto' as KioskThemeChoice);
  const set = (v: KioskThemeChoice) => {
    saveThemeChoice(v);
    window.dispatchEvent(new Event(EVT));
  };
  return [choice, set, resolveKioskTheme(choice)];
}

export default function ThemePicker({
  choice,
  onChange,
  theme,
  className,
}: {
  choice: KioskThemeChoice;
  onChange: (v: KioskThemeChoice) => void;
  theme: KioskTheme;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener('pointerdown', onDown);
    return () => window.removeEventListener('pointerdown', onDown);
  }, [open]);

  const auto = KIOSK_THEMES[seasonalTheme()];
  const options: Array<{ id: KioskThemeChoice; label: string; sub?: string; swatch: [string, string] }> = [
    { id: 'auto', label: 'อัตโนมัติตามเทศกาล', sub: `ตอนนี้: ${auto.label}`, swatch: [auto.accent, auto.accent2] },
    ...KIOSK_THEME_ORDER.map((id) => ({ id, label: KIOSK_THEMES[id].label, swatch: [KIOSK_THEMES[id].accent, KIOSK_THEMES[id].accent2] as [string, string] })),
  ];

  return (
    <div ref={ref} className={cn('relative', className)}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="listbox"
        aria-expanded={open}
        className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold shadow-sm ring-1 transition hover:brightness-95"
        style={{ background: theme.surface, color: theme.text, borderColor: theme.border, '--tw-ring-color': theme.border } as React.CSSProperties}
      >
        <Palette className="h-3.5 w-3.5" style={{ color: theme.accent }} />
        ธีม: {choice === 'auto' ? `อัตโนมัติ (${auto.label})` : theme.label}
      </button>
      {open && (
        <ul
          role="listbox"
          className="absolute bottom-full left-0 z-10 mb-2 w-64 overflow-hidden rounded-2xl bg-white p-1.5 text-slate-800 shadow-2xl ring-1 ring-slate-900/10"
        >
          {options.map((o) => (
            <li key={o.id}>
              <button
                type="button"
                role="option"
                aria-selected={choice === o.id}
                onClick={() => {
                  onChange(o.id);
                  setOpen(false);
                }}
                className={cn('flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left text-sm hover:bg-slate-100', choice === o.id && 'bg-slate-100')}
              >
                <span className="flex h-6 w-6 shrink-0 overflow-hidden rounded-full ring-1 ring-black/10">
                  <span className="h-full w-1/2" style={{ background: o.swatch[0] }} />
                  <span className="h-full w-1/2" style={{ background: o.swatch[1] }} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1 font-semibold">
                    {o.id === 'auto' && <Sparkles className="h-3.5 w-3.5 text-amber-500" />}
                    {o.label}
                  </span>
                  {o.sub && <span className="block text-[11px] text-slate-500">{o.sub}</span>}
                </span>
                {choice === o.id && <Check className="h-4 w-4 text-emerald-600" />}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
