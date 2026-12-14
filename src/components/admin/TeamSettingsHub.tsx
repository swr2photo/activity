'use client';

import React, { useEffect, useState } from 'react';
import dynamic from 'next/dynamic';
import { FileText, Settings, ShieldCheck } from 'lucide-react';
import type { AdminProfile } from '@/types/admin';
import { can } from '@/types/admin';
import { PageHeader } from './shared/PageHeader';
import { cn } from '@/lib/utils';
import { ListSkeleton } from '@/components/ui/loading-skeletons';

const TabLoader = () => <ListSkeleton rows={4} />;

const AdminManagement = dynamic(
  () => import('./AdminManagement').then((m) => m.AdminManagement),
  { ssr: false, loading: TabLoader }
);
const SystemSettingsPanel = dynamic(() => import('./SystemSettingsPanel'), {
  ssr: false,
  loading: TabLoader,
});
const AdminLogsPanel = dynamic(() => import('./AdminLogsPanel'), {
  ssr: false,
  loading: TabLoader,
});

export type TeamSettingsTab = 'admins' | 'settings' | 'logs';

interface TeamSettingsHubProps {
  currentAdmin: AdminProfile;
  initialTab?: TeamSettingsTab;
}

export default function TeamSettingsHub({
  currentAdmin,
  initialTab = 'admins',
}: TeamSettingsHubProps) {
  const canManageAdmins = can(currentAdmin, 'manage_admins');
  const canSystemSettings = can(currentAdmin, 'system_settings');
  const canViewLogs = can(currentAdmin, 'view_audit_logs');

  const tabs: Array<{
    id: TeamSettingsTab;
    label: string;
    icon: React.ReactNode;
    allowed: boolean;
  }> = [
    {
      id: 'admins',
      label: 'ทีมแอดมิน & สิทธิ์',
      icon: <ShieldCheck className="mi mi-draw h-4 w-4" />,
      allowed: canManageAdmins,
    },
    {
      id: 'settings',
      label: 'ตั้งค่าระบบ & Maintenance',
      icon: <Settings className="mi mi-spin h-4 w-4" />,
      allowed: canSystemSettings,
    },
    {
      id: 'logs',
      label: 'บันทึกการใช้งาน (Audit Logs)',
      icon: <FileText className="mi mi-rise h-4 w-4" />,
      allowed: canViewLogs,
    },
  ];

  const allowedTabs = tabs.filter((t) => t.allowed);
  const resolvedInitial: TeamSettingsTab = allowedTabs.some((t) => t.id === initialTab)
    ? initialTab
    : (allowedTabs[0]?.id ?? 'admins');

  const [activeTab, setActiveTab] = useState<TeamSettingsTab>(resolvedInitial);
  const [visited, setVisited] = useState<Set<TeamSettingsTab>>(() => new Set([resolvedInitial]));

  useEffect(() => {
    if (allowedTabs.some((t) => t.id === initialTab)) {
      setActiveTab(initialTab);
      setVisited((prev) => (prev.has(initialTab) ? prev : new Set(prev).add(initialTab)));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialTab]);

  const selectTab = (tab: TeamSettingsTab) => {
    setActiveTab(tab);
    setVisited((prev) => (prev.has(tab) ? prev : new Set(prev).add(tab)));
  };

  if (allowedTabs.length === 0) {
    return (
      <div className="rounded-2xl border border-border bg-card p-8 text-center text-sm text-muted-foreground">
        บัญชีของคุณไม่มีสิทธิ์เข้าถึงส่วนจัดการทีมแอดมินหรือตั้งค่าระบบ
      </div>
    );
  }

  return (
    <div className="space-y-5 w-full min-w-0">
      <PageHeader
        title="ทีมแอดมิน & ตั้งค่าระบบ"
        subtitle="จัดการผู้ดูแลระบบ คำเชิญ สิทธิ์การเข้าถึงแบบละเอียด ตั้งค่าส่วนกลาง และตรวจสอบบันทึกการใช้งาน"
        icon={<Settings className="h-6 w-6" />}
      />

      {/* มือถือ: แถบเลื่อนแนวนอนแถวเดียว (เดิมปุ่มซ้อนกัน 4 แถว) */}
      <div className="-mx-1 flex gap-1.5 overflow-x-auto rounded-2xl border border-border bg-card p-1.5 shadow-sm [scrollbar-width:none] sm:mx-0 sm:flex-wrap [&::-webkit-scrollbar]:hidden">
        {allowedTabs.map((t) => {
          const isActive = activeTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => selectTab(t.id)}
              data-state={isActive ? 'active' : undefined}
              aria-pressed={isActive}
              className={cn(
                'motion-trigger flex shrink-0 items-center gap-2 whitespace-nowrap rounded-xl px-3 py-2.5 text-sm font-semibold transition-[background-color,color,box-shadow,scale] duration-300 active:scale-95 sm:px-4',
                isActive
                  ? 'bg-brand-gradient text-white shadow-[0_6px_16px_-6px_rgba(10,107,207,0.6)]'
                  : 'text-muted-foreground hover:bg-muted hover:text-foreground'
              )}
            >
              {t.icon}
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      {visited.has('admins') && canManageAdmins && (
        <div className={activeTab === 'admins' ? 'block animate-section' : 'hidden'}>
          <AdminManagement currentAdmin={currentAdmin} />
        </div>
      )}

      {visited.has('settings') && canSystemSettings && (
        <div className={activeTab === 'settings' ? 'block animate-section' : 'hidden'}>
          <SystemSettingsPanel currentAdmin={currentAdmin} />
        </div>
      )}

      {visited.has('logs') && canViewLogs && (
        <div className={activeTab === 'logs' ? 'block animate-section' : 'hidden'}>
          <AdminLogsPanel currentAdmin={currentAdmin} />
        </div>
      )}
    </div>
  );
}
