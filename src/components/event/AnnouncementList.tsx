'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Megaphone, Pin } from 'lucide-react';
import { cn } from '@/lib/utils';
import { formatThai } from '@/lib/datetime';
import { auth } from '@/lib/firebase';
import { useAuth } from '@/lib/firebaseAuth';
import { useRealtimeSignal } from '@/lib/useRealtimeSignal';
import { audienceText, type Announcement } from '@/lib/announcementShared';

/**
 * ประกาศสำหรับผู้ชมคนนี้ (ทุกคน / ตามชั้นปี / งาน-ฟอร์มที่เกี่ยวข้อง)
 * formSlug = แสดงในหน้าฟอร์ม → รวมประกาศของฟอร์ม/งานนั้นด้วย
 */
export default function AnnouncementList({ formSlug, className }: { formSlug?: string; className?: string }) {
  const { user, loading: authLoading } = useAuth();
  const [list, setList] = useState<Announcement[]>([]);
  const [expanded, setExpanded] = useState<Set<number>>(new Set());

  const load = useCallback(async () => {
    try {
      const token = user ? await auth.currentUser?.getIdToken().catch(() => undefined) : undefined;
      const res = await fetch(`/api/announcements${formSlug ? `?form=${encodeURIComponent(formSlug)}` : ''}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        cache: 'no-store',
      });
      const j = res.ok ? await res.json() : { announcements: [] };
      setList(Array.isArray(j.announcements) ? j.announcements : []);
    } catch {
      /* ไม่แสดงประกาศถ้าโหลดไม่ได้ */
    }
  }, [formSlug, user]);

  useEffect(() => {
    if (authLoading) return;
    void load();
  }, [authLoading, load]);
  useRealtimeSignal(['signup-announcements'], () => void load());

  if (list.length === 0) return null;

  return (
    <section aria-label="ประกาศ" className={cn('stagger space-y-2', className)}>
      {list.map((a, i) => {
        const long = (a.body?.length ?? 0) > 180 || (a.body?.split('\n').length ?? 0) > 3;
        const open = expanded.has(a.id);
        return (
          <article
            key={a.id}
            style={{ '--i': i } as React.CSSProperties}
            className={cn(
              'flex gap-3 rounded-2xl border bg-[var(--page-card-solid)] p-4 shadow-[var(--page-shadow)]',
              a.pinned ? 'border-amber-500/30' : 'border-[var(--page-border)]'
            )}
          >
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-500/10 text-amber-600 dark:text-amber-400">
              {a.pinned ? <Pin className="h-4 w-4" /> : <Megaphone className="h-4 w-4" />}
            </span>
            <div className="min-w-0 flex-1">
              <p className="font-bold leading-snug text-[var(--page-text)]">{a.title}</p>
              {a.body && (
                <p className={cn('mt-1 whitespace-pre-line break-words text-sm text-[var(--page-text-secondary)]', long && !open && 'line-clamp-3')}>
                  {a.body}
                </p>
              )}
              <div className="mt-1.5 flex flex-wrap items-center gap-x-2 text-[11px] text-[var(--page-text-secondary)]">
                <span>{formatThai(new Date(a.createdAt), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</span>
                {a.audience !== 'all' && <span>· {audienceText(a)}</span>}
                {long && (
                  <button
                    type="button"
                    className="font-semibold text-primary hover:underline"
                    onClick={() =>
                      setExpanded((s) => {
                        const n = new Set(s);
                        if (n.has(a.id)) n.delete(a.id);
                        else n.add(a.id);
                        return n;
                      })
                    }
                  >
                    {open ? 'ย่อ' : 'อ่านต่อ'}
                  </button>
                )}
              </div>
            </div>
          </article>
        );
      })}
    </section>
  );
}
