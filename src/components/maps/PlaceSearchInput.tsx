'use client';

import React, { useEffect, useId, useRef, useState } from 'react';
import { Loader2, MapPin, Navigation, Search, X } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { cn } from '@/lib/utils';
import type { PlaceResult } from '@/app/api/places/search/route';

export interface PlaceSuggestionItem {
  id: string;
  mainText: string;
  secondaryText?: string;
  description: string;
  lat?: number;
  lng?: number;
  category?: string;
  distanceMeters?: number;
}

const DEFAULT_QUICK_PLACES: PlaceSuggestionItem[] = [
  {
    id: 'quick-psu-sci',
    mainText: 'คณะวิทยาศาสตร์ มหาวิทยาลัยสงขลานครินทร์',
    secondaryText: 'ต.คอหงส์ อ.หาดใหญ่ จ.สงขลา',
    description: 'คณะวิทยาศาสตร์ มหาวิทยาลัยสงขลานครินทร์',
    lat: 7.0082,
    lng: 100.4991,
    category: 'แนะนำ',
  },
  {
    id: 'quick-psu-bsc',
    mainText: 'อาคารปฏิบัติการพื้นฐานทางวิทยาศาสตร์ (BSc / ตึกฟักทอง)',
    secondaryText: 'คณะวิทยาศาสตร์ ม.อ. หาดใหญ่',
    description: 'อาคารปฏิบัติการพื้นฐานทางวิทยาศาสตร์ (BSc / ตึกฟักทอง)',
    lat: 7.0085,
    lng: 100.4987,
    category: 'แนะนำ',
  },
  {
    id: 'quick-psu-icc',
    mainText: 'ศูนย์ประชุมนานาชาติฉลองสิริราชสมบัติครบ ๖๐ ปี ม.อ.',
    secondaryText: 'อ.หาดใหญ่ จ.สงขลา',
    description: 'ศูนย์ประชุมนานาชาติฉลองสิริราชสมบัติครบ ๖๐ ปี ม.อ.',
    lat: 7.0044,
    lng: 100.5023,
    category: 'หอประชุม',
  },
  {
    id: 'quick-psu-activity',
    mainText: 'อาคารกิจกรรมนักศึกษา (ตึกกิจกรรม) ม.อ.',
    secondaryText: 'มหาวิทยาลัยสงขลานครินทร์ หาดใหญ่',
    description: 'อาคารกิจกรรมนักศึกษา (ตึกกิจกรรม) ม.อ.',
    lat: 7.0067,
    lng: 100.4969,
    category: 'อาคารกิจกรรม',
  },
  {
    id: 'quick-online',
    mainText: 'ออนไลน์ (Online)',
    secondaryText: 'Zoom / Google Meet / Microsoft Teams',
    description: 'ออนไลน์ (Online)',
  },
];

function formatDistance(m?: number): string | null {
  if (typeof m !== 'number' || !Number.isFinite(m)) return null;
  if (m < 1000) return `${Math.round(m)} ม.`;
  return `${(m / 1000).toFixed(m < 10000 ? 1 : 0)} กม.`;
}

/** แปลงพิกัด (lat, lng) เป็นชื่อสถานที่ผ่าน /api/places/search (ทำงานได้แม้ Google Geocoder ถูกบล็อก) */
export async function reverseGeocodePlace(lat: number, lng: number): Promise<string | null> {
  try {
    const res = await fetch(
      `/api/places/search?lat=${encodeURIComponent(String(lat))}&lng=${encodeURIComponent(String(lng))}`
    );
    if (!res.ok) return null;
    const json = (await res.json()) as { place?: { mainText?: string; description?: string } | null };
    return json.place?.mainText || json.place?.description || null;
  } catch {
    return null;
  }
}

export interface PlaceSearchInputProps {
  value: string;
  onChange: (address: string, lat?: number, lng?: number) => void;
  label?: string;
  placeholder?: string;
  hint?: string;
  className?: string;
  showLabel?: boolean;
  /** ซ่อนคำแนะนำใต้ช่องเมื่อใช้ภายใน wrapper ที่มี hint ของตัวเองแล้ว */
  hideHint?: boolean;
  maxLength?: number;
}

export const PlaceSearchInput: React.FC<PlaceSearchInputProps> = ({
  value,
  onChange,
  label = 'สถานที่จัดกิจกรรม (ค้นหาสถานที่)',
  placeholder,
  hint,
  className,
  showLabel = true,
  hideHint = false,
  maxLength = 200,
}) => {
  const [inputValue, setInputValue] = useState(value || '');
  const [options, setOptions] = useState<PlaceSuggestionItem[]>(DEFAULT_QUICK_PLACES);
  const [openList, setOpenList] = useState(false);
  const [loading, setLoading] = useState(false);
  const [searchedQuery, setSearchedQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(-1);
  const [userLoc, setUserLoc] = useState<{ lat: number; lng: number } | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const listId = useId();

  useEffect(() => {
    setInputValue(value || '');
  }, [value]);

  // ขอตำแหน่งปัจจุบันเพื่อจัดอันดับสถานที่ใกล้เคียงก่อน
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) return;
    navigator.geolocation.getCurrentPosition(
      (pos) => setUserLoc({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
      () => {},
      { enableHighAccuracy: false, timeout: 8000, maximumAge: 5 * 60 * 1000 }
    );
  }, []);

  // ปิด dropdown เมื่อคลิกด้านนอก
  useEffect(() => {
    if (!openList) return;
    const onPointerDown = (e: PointerEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpenList(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [openList]);

  // เรียก /api/places/search แบบ debounce + ยกเลิกคำขอเก่าอัตโนมัติ
  useEffect(() => {
    const q = inputValue.trim();
    if (!q) {
      setOptions(DEFAULT_QUICK_PLACES);
      setLoading(false);
      setSearchedQuery('');
      setActiveIndex(-1);
      return;
    }

    const controller = new AbortController();
    setLoading(true);
    const timer = window.setTimeout(async () => {
      try {
        const params = new URLSearchParams({ q, country: 'th' });
        if (userLoc) {
          params.set('lat', String(userLoc.lat));
          params.set('lng', String(userLoc.lng));
        }
        const res = await fetch(`/api/places/search?${params.toString()}`, {
          signal: controller.signal,
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const json = (await res.json()) as { places?: PlaceResult[] };
        const places = Array.isArray(json.places) ? json.places : [];
        setOptions(
          places.map((p) => ({
            id: p.id,
            mainText: p.mainText,
            secondaryText: p.secondaryText,
            description: p.description,
            lat: p.lat,
            lng: p.lng,
            category: p.category,
            distanceMeters: p.distanceMeters,
          }))
        );
        setSearchedQuery(q);
        setActiveIndex(places.length > 0 ? 0 : -1);
      } catch (err: any) {
        if (err?.name === 'AbortError') return;
        const local = DEFAULT_QUICK_PLACES.filter((o) =>
          `${o.mainText} ${o.secondaryText || ''}`.toLowerCase().includes(q.toLowerCase())
        );
        setOptions(local);
        setSearchedQuery(q);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }, 240);

    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [inputValue, userLoc]);

  const selectPlace = (item: PlaceSuggestionItem) => {
    setInputValue(item.mainText);
    setOpenList(false);
    setActiveIndex(-1);
    onChange(item.mainText, item.lat, item.lng);
  };

  const trimmed = inputValue.trim();

  return (
    <div className={cn('flex flex-col gap-1.5', className)} ref={wrapRef}>
      {showLabel && <Label className="text-xs">{label}</Label>}
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          role="combobox"
          aria-expanded={openList}
          aria-controls={listId}
          aria-autocomplete="list"
          autoComplete="off"
          maxLength={maxLength}
          value={inputValue}
          placeholder={
            placeholder ||
            (userLoc
              ? 'พิมพ์ชื่อสถานที่ เช่น มหาวิทยาลัย, อาคาร BSc, หาดใหญ่...'
              : 'พิมพ์ชื่อสถานที่เพื่อค้นหา...')
          }
          className="pl-9 pr-9"
          onFocus={() => setOpenList(true)}
          onChange={(e) => {
            setInputValue(e.target.value);
            setOpenList(true);
            onChange(e.target.value);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              setOpenList(false);
              return;
            }
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              setOpenList(true);
              setActiveIndex((prev) => (options.length > 0 ? (prev + 1) % options.length : -1));
              return;
            }
            if (e.key === 'ArrowUp') {
              e.preventDefault();
              setOpenList(true);
              setActiveIndex((prev) =>
                options.length > 0 ? (prev <= 0 ? options.length - 1 : prev - 1) : -1
              );
              return;
            }
            if (e.key === 'Enter' && openList && options.length > 0) {
              const chosen = options[activeIndex >= 0 ? activeIndex : 0];
              if (chosen) {
                e.preventDefault();
                selectPlace(chosen);
              }
            }
          }}
        />
        <div className="absolute right-2.5 top-1/2 flex -translate-y-1/2 items-center gap-1">
          {loading && <Loader2 className="h-4 w-4 animate-spin text-primary" />}
          {!loading && inputValue && (
            <button
              type="button"
              aria-label="ล้างสถานที่"
              onClick={() => {
                setInputValue('');
                onChange('');
                setOpenList(true);
              }}
              className="rounded-md p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        {openList && (
          <div
            data-custom-select-menu="true"
            className="absolute left-0 right-0 top-[calc(100%+4px)] z-[75] overflow-hidden rounded-2xl border border-border bg-popover text-popover-foreground shadow-xl ring-1 ring-black/5"
          >
            {!trimmed && (
              <div className="flex items-center justify-between border-b border-border/60 bg-muted/40 px-3 py-1.5 text-[11px] font-semibold text-muted-foreground">
                <span>สถานที่แนะนำ</span>
                <span>พิมพ์เพื่อค้นหาทั่วประเทศ</span>
              </div>
            )}

            <ul
              id={listId}
              role="listbox"
              className="max-h-64 overflow-y-auto overscroll-contain p-1.5 space-y-0.5"
            >
              {loading && options.length === 0 ? (
                <li className="flex items-center justify-center gap-2 py-5 text-xs text-muted-foreground">
                  <Loader2 className="h-4 w-4 animate-spin text-primary" />
                  กำลังค้นหาสถานที่ “{trimmed}”...
                </li>
              ) : options.length === 0 && searchedQuery ? (
                <li className="px-3 py-4 text-center text-xs text-muted-foreground">
                  ไม่พบสถานที่ที่ตรงกับ &ldquo;{searchedQuery}&rdquo; — คุณสามารถใช้ชื่อที่พิมพ์ไว้ได้เลย
                </li>
              ) : (
                options.map((opt, idx) => {
                  const dist = formatDistance(opt.distanceMeters);
                  const isActive = idx === activeIndex;
                  return (
                    <li key={opt.id}>
                      <button
                        type="button"
                        role="option"
                        aria-selected={isActive}
                        onMouseDown={(e) => e.preventDefault()}
                        onMouseEnter={() => setActiveIndex(idx)}
                        onClick={() => selectPlace(opt)}
                        className={cn(
                          'flex w-full items-start gap-2.5 rounded-xl px-2.5 py-2 text-left text-sm transition-colors cursor-pointer',
                          isActive ? 'bg-primary/10 text-foreground' : 'hover:bg-muted/70'
                        )}
                      >
                        <span
                          className={cn(
                            'mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg',
                            opt.lat != null
                              ? 'bg-primary/10 text-primary'
                              : 'bg-muted text-muted-foreground'
                          )}
                        >
                          <MapPin className="h-3.5 w-3.5" />
                        </span>
                        <span className="min-w-0 flex-1 leading-snug">
                          <span className="block truncate font-medium text-foreground">
                            {opt.mainText}
                          </span>
                          {opt.secondaryText && (
                            <span className="mt-0.5 block truncate text-xs text-muted-foreground">
                              {opt.secondaryText}
                            </span>
                          )}
                        </span>
                        <span className="flex shrink-0 flex-col items-end gap-0.5">
                          {dist && (
                            <span className="inline-flex items-center gap-0.5 text-[11px] font-medium text-primary tabular-nums">
                              <Navigation className="h-2.5 w-2.5" />
                              {dist}
                            </span>
                          )}
                          {opt.category && (
                            <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                              {opt.category}
                            </span>
                          )}
                        </span>
                      </button>
                    </li>
                  );
                })
              )}
            </ul>
          </div>
        )}
      </div>

      {!hideHint && (
        <p className="text-[11px] text-muted-foreground">
          {hint ||
            (userLoc
              ? 'ค้นหาสถานที่ในประเทศไทยผ่าน API · จัดอันดับสถานที่ใกล้ตำแหน่งคุณก่อน และปักหมุดพิกัดให้อัตโนมัติ'
              : 'ค้นหาสถานที่ในประเทศไทยผ่าน API · เลือกสถานที่เพื่อปักหมุดพิกัดให้อัตโนมัติ')}
        </p>
      )}
    </div>
  );
};

export default PlaceSearchInput;
