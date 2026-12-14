'use client';

import React, { useState } from 'react';
import dynamic from 'next/dynamic';
import { GraduationCap, UserCog } from 'lucide-react';
import type { AdminProfile } from '@/types/admin';
import { cn } from '@/lib/utils';
import { Skeleton } from '@/components/ui/skeleton';

const Loader = () => <Skeleton className="h-80 rounded-3xl" />;
const AdminUserManagement = dynamic(() => import('./AdminUserManagement'), { ssr: false, loading: Loader });
const RosterPanel = dynamic(() => import('./RosterPanel'), { ssr: false, loading: Loader });

type Tab = 'accounts' | 'roster';

/** เมนูผู้ใช้งาน: บัญชีที่สมัครแล้ว (Firestore) + รายชื่อนักศึกษาตามทะเบียน (Neon) */
export default function UsersHub({ currentAdmin }: { currentAdmin: AdminProfile }) {
  const [tab, setTab] = useState<Tab>('accounts');
  const [visited, setVisited] = useState<Set<Tab>>(() => new Set(['accounts']));
  const select = (t: Tab) => {
    setTab(t);
    setVisited((v) => (v.has(t) ? v : new Set(v).add(t)));
  };

  return (
    <div className="w-full min-w-0 space-y-5">
      {/* มือถือ: แถบเลื่อนแนวนอนแถวเดียว (เดิมปุ่มซ้อนกัน 4 แถว) */}
      <div className="-mx-1 flex gap-1.5 overflow-x-auto rounded-2xl border border-border bg-card p-1.5 shadow-sm [scrollbar-width:none] sm:mx-0 sm:flex-wrap [&::-webkit-scrollbar]:hidden">
        {(
          [
            { id: 'accounts', label: 'บัญชีผู้ใช้', icon: UserCog, motion: 'mi-spin' },
            { id: 'roster', label: 'รายชื่อนักศึกษา', icon: GraduationCap, motion: 'mi-rise' },
          ] as const
        ).map((t) => {
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => select(t.id)}
              data-state={active ? 'active' : undefined}
              aria-pressed={active}
              className={cn(
                'motion-trigger flex shrink-0 items-center gap-2 whitespace-nowrap rounded-xl px-3 py-2.5 text-sm font-semibold transition-[background-color,color,box-shadow,scale] duration-300 active:scale-95 sm:px-4',
                active
                  ? 'bg-brand-gradient text-white shadow-[0_6px_16px_-6px_rgba(10,107,207,0.6)]'
                  : 'text-muted-foreground hover:bg-muted hover:text-foreground'
              )}
            >
              <t.icon className={cn('mi h-4 w-4', t.motion)} />
              {t.label}
            </button>
          );
        })}
      </div>

      {/* โหลดเฉพาะแท็บที่เคยเปิด แล้วเก็บไว้ (keep-alive) ไม่ต้องโหลดซ้ำ */}
      {visited.has('accounts') && (
        <div className={tab === 'accounts' ? 'block animate-section' : 'hidden'}>
          <AdminUserManagement currentAdmin={currentAdmin} />
        </div>
      )}
      {visited.has('roster') && (
        <div className={tab === 'roster' ? 'block animate-section' : 'hidden'}>
          <RosterPanel />
        </div>
      )}
    </div>
  );
}
