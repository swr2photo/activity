'use client';

import React, { useMemo, useState } from 'react';
import { Check, Copy, ExternalLink, MessageCircle, Phone } from 'lucide-react';
import { cn } from '@/lib/utils';
import { enqueueSnackbar } from '@/lib/toast';
import type { CardContact } from '@/lib/eventCardDesign';
import {
  parseContactsFromAnswer,
  resolveContactLink,
  type ContactPlatform,
  type ParsedContact,
} from '@/lib/contactLinks';

function InstagramGlyph({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <rect width="20" height="20" x="2" y="2" rx="5" ry="5" />
      <path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z" />
      <line x1="17.5" x2="17.51" y1="6.5" y2="6.5" />
    </svg>
  );
}

function FacebookGlyph({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
      <path d="M13.5 21v-7.5h2.5l.4-3h-2.9V8.6c0-.9.3-1.5 1.5-1.5h1.5V4.4c-.3 0-1.2-.1-2.3-.1-2.3 0-3.8 1.4-3.8 3.9v2.3H8v3h2.4V21h3.1z" />
    </svg>
  );
}

function PlatformIcon({ platform, className }: { platform: ContactPlatform; className?: string }) {
  switch (platform) {
    case 'ig':
      return <InstagramGlyph className={className} />;
    case 'fb':
      return <FacebookGlyph className={className} />;
    case 'phone':
      return <Phone className={className} />;
    default:
      return <MessageCircle className={className} />;
  }
}

const PLATFORM_STYLE: Record<
  ContactPlatform,
  { wrap: string; linkHover: string; divider: string; badge: string }
> = {
  ig: {
    wrap: 'border-pink-500/30 bg-gradient-to-r from-pink-500/10 via-fuchsia-500/10 to-purple-500/10 text-pink-700 dark:text-pink-300',
    linkHover: 'hover:bg-pink-500/15',
    divider: 'border-pink-500/25',
    badge: 'text-pink-600 dark:text-pink-300',
  },
  fb: {
    wrap: 'border-blue-500/30 bg-blue-500/10 text-blue-700 dark:text-blue-300',
    linkHover: 'hover:bg-blue-500/15',
    divider: 'border-blue-500/25',
    badge: 'text-blue-600 dark:text-blue-300',
  },
  line: {
    wrap: 'border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
    linkHover: 'hover:bg-emerald-500/15',
    divider: 'border-emerald-500/25',
    badge: 'text-emerald-600 dark:text-emerald-300',
  },
  phone: {
    wrap: 'border-teal-500/30 bg-teal-500/10 text-teal-700 dark:text-teal-300',
    linkHover: 'hover:bg-teal-500/15',
    divider: 'border-teal-500/25',
    badge: 'text-teal-600 dark:text-teal-300',
  },
  tiktok: {
    wrap: 'border-slate-500/30 bg-slate-500/10 text-slate-800 dark:text-slate-200',
    linkHover: 'hover:bg-slate-500/15',
    divider: 'border-slate-500/25',
    badge: 'text-slate-700 dark:text-slate-200',
  },
  other: {
    wrap: 'border-border/80 bg-background/90 text-foreground',
    linkHover: 'hover:bg-primary/10',
    divider: 'border-border/70',
    badge: 'text-primary',
  },
};

function ContactPill({ item, size }: { item: ParsedContact; size: 'sm' | 'md' }) {
  const [copied, setCopied] = useState(false);
  const st = PLATFORM_STYLE[item.platform];
  const compact = size === 'sm';

  const copy = async (e?: React.MouseEvent) => {
    e?.preventDefault();
    e?.stopPropagation();
    try {
      await navigator.clipboard.writeText(item.copyValue);
      setCopied(true);
      enqueueSnackbar(`คัดลอก ${item.label}: ${item.copyValue} แล้ว`, { variant: 'success', autoHideDuration: 1800 });
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      enqueueSnackbar('คัดลอกไม่สำเร็จ', { variant: 'error' });
    }
  };

  const iconCls = compact ? 'h-3 w-3 shrink-0' : 'h-3.5 w-3.5 shrink-0';
  const mainPad = compact ? 'px-2 py-0.5 text-[11px] gap-1' : 'px-2.5 py-1.5 text-xs gap-1.5';
  const copyPad = compact ? 'px-1.5 py-0.5' : 'px-2 py-1.5';

  if (item.href) {
    const external = !item.href.startsWith('tel:') && !item.href.startsWith('mailto:');
    return (
      <span
        className={cn(
          'inline-flex max-w-full items-stretch overflow-hidden rounded-xl border transition-shadow hover:shadow-xs',
          st.wrap
        )}
      >
        <a
          href={item.href}
          target={external ? '_blank' : undefined}
          rel={external ? 'noopener noreferrer' : undefined}
          title={item.actionLabel}
          className={cn(
            'inline-flex min-w-0 items-center font-semibold transition-colors',
            mainPad,
            st.linkHover
          )}
        >
          <PlatformIcon platform={item.platform} className={cn(iconCls, st.badge)} />
          <span className={cn('shrink-0 font-extrabold', st.badge)}>{item.label}</span>
          <span className="max-w-[180px] truncate text-foreground sm:max-w-[230px]">{item.value}</span>
          {external && <ExternalLink className={cn(compact ? 'h-2.5 w-2.5' : 'h-3 w-3', 'shrink-0 opacity-70')} />}
        </a>
        <button
          type="button"
          onClick={(e) => void copy(e)}
          title={`คัดลอก ${item.copyValue}`}
          aria-label={`คัดลอก ${item.label} ${item.copyValue}`}
          className={cn(
            'inline-flex shrink-0 cursor-pointer items-center justify-center border-l transition-colors',
            st.divider,
            st.linkHover,
            copyPad
          )}
        >
          {copied ? (
            <Check className={cn(compact ? 'h-3 w-3' : 'h-3.5 w-3.5', 'text-emerald-600 dark:text-emerald-400')} />
          ) : (
            <Copy className={cn(compact ? 'h-3 w-3' : 'h-3.5 w-3.5', 'opacity-70')} />
          )}
        </button>
      </span>
    );
  }

  return (
    <button
      type="button"
      onClick={(e) => void copy(e)}
      title={`คลิกเพื่อคัดลอก ${item.copyValue}`}
      className={cn(
        'inline-flex max-w-full cursor-pointer items-center rounded-xl border font-semibold transition-colors',
        mainPad,
        st.wrap,
        st.linkHover
      )}
    >
      <PlatformIcon platform={item.platform} className={cn(iconCls, st.badge)} />
      <span className={cn('shrink-0 font-extrabold', st.badge)}>{item.label}</span>
      <span className="max-w-[180px] truncate text-foreground sm:max-w-[230px]">{item.value}</span>
      {copied ? (
        <Check className={cn(compact ? 'h-3 w-3' : 'h-3.5 w-3.5', 'shrink-0 text-emerald-600 dark:text-emerald-400')} />
      ) : (
        <Copy className={cn(compact ? 'h-3 w-3' : 'h-3.5 w-3.5', 'shrink-0 opacity-70')} />
      )}
    </button>
  );
}

/** แสดงรายการช่องทางติดต่อ (IG / Facebook / LINE / โทร) เป็นปุ่มกดเปิดได้ทันทีพร้อมปุ่มคัดลอก */
export default function ContactLinksBar({
  contacts,
  size = 'md',
  className,
}: {
  contacts: readonly CardContact[];
  size?: 'sm' | 'md';
  className?: string;
}) {
  const items = useMemo(() => {
    const out: ParsedContact[] = [];
    const seen = new Set<string>();
    for (const c of contacts) {
      for (const p of resolveContactLink(c)) {
        const key = `${p.platform}:${p.copyValue.toLowerCase()}`;
        if (seen.has(key)) continue;
        seen.add(key);
        out.push(p);
      }
    }
    return out;
  }, [contacts]);

  if (items.length === 0) return null;

  return (
    <div className={cn('flex flex-wrap items-center gap-1.5', className)}>
      {items.map((item) => (
        <ContactPill key={`${item.platform}:${item.copyValue}`} item={item} size={size} />
      ))}
    </div>
  );
}

const CONTACT_Q_RE =
  /instagram|\big\b|ไอจี|\bline\b|ไลน์|facebook|\bfb\b|เฟซ|เฟส|tiktok|ติ๊กต็อก|ช่องทาง|ติดต่อ|โทร|\bphone\b|\btel\b|contact|social/i;

/** ใช้กับแถวคำตอบทั่วไป — หากเป็นคำถามช่องทางติดต่อจะดึงปุ่ม IG / Facebook / LINE / โทร มากดเปิดได้ทันที */
export function ContactAnswerLinks({
  question,
  answer,
  size = 'sm',
  className,
}: {
  question: string;
  answer: string;
  size?: 'sm' | 'md';
  className?: string;
}) {
  const items = useMemo(() => {
    if (!answer.trim()) return [];
    if (!CONTACT_Q_RE.test(question) && !/https?:\/\/(?:www\.|m\.)?(?:instagram|facebook|fb|line|tiktok)\./i.test(answer)) {
      return [];
    }
    return parseContactsFromAnswer(question, answer);
  }, [question, answer]);

  if (items.length === 0) return null;

  return (
    <div className={cn('flex flex-wrap items-center gap-1.5', className)}>
      {items.map((item) => (
        <ContactPill key={`${item.platform}:${item.copyValue}`} item={item} size={size} />
      ))}
    </div>
  );
}
