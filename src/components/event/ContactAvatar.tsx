'use client';

import React, { useMemo, useState } from 'react';
import { cn } from '@/lib/utils';
import type { CardContact } from '@/lib/eventCardDesign';
import { avatarMonogram, pickAvatarSourcesFromContacts } from '@/lib/contactAvatar';
import { optimizeAvatarUrl } from '@/utils/avatar';

type Size = 'sm' | 'md' | 'lg';

const SIZE_MAP: Record<Size, { outer: string; text: string; badge: string; index: string }> = {
  sm: {
    outer: 'h-12 w-12',
    text: 'text-xs',
    badge: 'h-4 w-4 text-[8px]',
    index: 'h-5 px-1.5 text-[10px]',
  },
  md: {
    outer: 'h-14 w-14',
    text: 'text-sm',
    badge: 'h-5 w-5 text-[9px]',
    index: 'h-5 px-1.5 text-[10px]',
  },
  lg: {
    outer: 'h-24 w-24 sm:h-28 sm:w-28',
    text: 'text-2xl sm:text-3xl',
    badge: 'h-7 w-7 text-[11px]',
    index: 'h-6 px-2 text-xs',
  },
};

function MiniIgGlyph({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.3} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <rect width="20" height="20" x="2" y="2" rx="5" ry="5" />
      <path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z" />
      <line x1="17.5" x2="17.51" y1="6.5" y2="6.5" />
    </svg>
  );
}

function MiniFbGlyph({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
      <path d="M13.5 21v-7.5h2.5l.4-3h-2.9V8.6c0-.9.3-1.5 1.5-1.5h1.5V4.4c-.3 0-1.2-.1-2.3-.1-2.3 0-3.8 1.4-3.8 3.9v2.3H8v3h2.4V21h3.1z" />
    </svg>
  );
}

/**
 * รูปโปรไฟล์แบบหลายชั้นพร้อม fallback อัตโนมัติ (ไม่มีไอคอนรูปแตก):
 * 1) รูปโปรไฟล์จากบัญชี SCC Event (photoURL) เป็นลำดับแรก
 * 2) รูปโปรไฟล์จากช่องทางติดต่อสาธารณะ (Facebook / Instagram หากดึงได้)
 * 3) Monogram ชื่อเล่น/ชื่อจริงในวงแหวนไล่สี
 */
export default function ContactAvatar({
  photoUrl,
  contacts,
  nickname,
  name,
  size = 'md',
  indexBadge,
  className,
}: {
  photoUrl?: string | null;
  contacts?: readonly CardContact[] | null;
  nickname?: string | null;
  name?: string | null;
  size?: Size;
  indexBadge?: number;
  className?: string;
}) {
  const candidates = useMemo(() => {
    const out: Array<{ kind: 'account' | 'ig' | 'fb'; url: string; label: string }> = [];
    const seen = new Set<string>();

    // ลำดับที่ 1: รูปโปรไฟล์จากบัญชี SCC Event (photoURL)
    const acctUrl = optimizeAvatarUrl(photoUrl, size === 'lg' ? 256 : 128);
    if (acctUrl) {
      seen.add(acctUrl);
      out.push({ kind: 'account', url: acctUrl, label: 'บัญชี SCC Event' });
    }

    // ลำดับที่ 2: รูปโปรไฟล์สาธารณะจากช่องทางติดต่อ
    for (const s of pickAvatarSourcesFromContacts(contacts)) {
      if (!seen.has(s.apiUrl)) {
        seen.add(s.apiUrl);
        out.push({ kind: s.platform, url: s.apiUrl, label: s.label });
      }
    }
    return out;
  }, [photoUrl, contacts, size]);

  const [loadedUrl, setLoadedUrl] = useState<string | null>(null);
  const [failedUrls, setFailedUrls] = useState<string[]>([]);

  const active = candidates.find((c) => !failedUrls.includes(c.url)) ?? null;
  const imgUrl = active?.url ?? null;
  const showImg = Boolean(imgUrl);
  const isLoaded = Boolean(imgUrl && loadedUrl === imgUrl);
  const monogram = avatarMonogram(nickname, name);
  const sz = SIZE_MAP[size];

  const ringGradient =
    isLoaded && active?.kind === 'ig'
      ? 'bg-gradient-to-tr from-amber-400 via-pink-500 to-purple-600'
      : isLoaded && active?.kind === 'fb'
        ? 'bg-gradient-to-tr from-sky-500 via-blue-500 to-indigo-600'
        : 'signup-accent-bg';

  return (
    <div className={cn('relative inline-flex shrink-0 select-none', sz.outer, className)}>
      <div className={cn('h-full w-full rounded-full p-[2.5px] shadow-md', ringGradient)}>
        <div className="relative flex h-full w-full items-center justify-center overflow-hidden rounded-full bg-[var(--page-card-solid)] p-[2px]">
          <div className="relative flex h-full w-full items-center justify-center overflow-hidden rounded-full bg-gradient-to-br from-[color-mix(in_oklab,var(--acc-a)_18%,var(--page-bg))] to-[color-mix(in_oklab,var(--acc-b)_22%,var(--page-bg))]">
            <span
              className={cn(
                'signup-accent-text font-extrabold tracking-tight transition-opacity duration-200',
                sz.text,
                isLoaded ? 'opacity-0' : 'opacity-100'
              )}
            >
              {monogram}
            </span>
            {showImg && imgUrl && (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={imgUrl}
                alt={`รูปโปรไฟล์ ${nickname || name || ''}`}
                loading="lazy"
                decoding="async"
                referrerPolicy="no-referrer"
                onLoad={() => setLoadedUrl(imgUrl)}
                onError={() => setFailedUrls((prev) => (prev.includes(imgUrl) ? prev : [...prev, imgUrl]))}
                className={cn(
                  'absolute inset-0 h-full w-full object-cover transition-opacity duration-300',
                  isLoaded ? 'opacity-100' : 'opacity-0'
                )}
              />
            )}
          </div>
        </div>
      </div>

      {/* ป้ายลำดับชื่อน้อง (CS + เลขลำดับ) มุมบนซ้าย สำหรับพี่ฉลากใช้อ้างอิงตอนเฉลยวันงาน */}
      {indexBadge != null && (
        <span
          title={`ลำดับป้ายชื่อน้อง: CS${indexBadge}`}
          className={cn(
            'signup-accent-bg absolute -left-1.5 -top-1 flex items-center justify-center whitespace-nowrap rounded-full font-extrabold tracking-wide text-white ring-2 ring-[var(--page-card-solid)] shadow-xs',
            sz.index
          )}
        >
          CS{indexBadge}
        </span>
      )}

      {/* ป้ายเล็กมุมขวาล่างแสดงเมื่อดึงรูปมาจาก IG / FB (รูปจากบัญชี SCC Event ไม่ต้องมีป้ายรกตา) */}
      {isLoaded && active && active.kind !== 'account' && (
        <span
          title={`รูปโปรไฟล์จาก ${active.label}`}
          className={cn(
            'absolute -bottom-0.5 -right-0.5 flex items-center justify-center rounded-full text-white ring-2 ring-[var(--page-card-solid)] shadow-sm',
            sz.badge,
            active.kind === 'ig'
              ? 'bg-gradient-to-tr from-amber-500 via-pink-500 to-purple-600'
              : 'bg-blue-600'
          )}
        >
          {active.kind === 'ig' ? (
            <MiniIgGlyph className="h-[62%] w-[62%]" />
          ) : (
            <MiniFbGlyph className="h-[68%] w-[68%]" />
          )}
        </span>
      )}
    </div>
  );
}
