'use client';

import React, { useEffect, useState } from 'react';
import dynamic from 'next/dynamic';
import { CalendarDays, ClipboardCheck, ExternalLink, Link2, PowerOff, Users, Wrench } from 'lucide-react';
import type { AdminPermission, AdminProfile } from '@/types/admin';
import { can, ROLE_PERMISSIONS } from '@/types/admin';
import {
  logAdminEvent,
  subscribeSystemSettings,
  updateSystemSettings,
} from '@/lib/adminFirebase';
import { adminAuth } from '@/lib/firebaseAdminClient';
import { DEFAULT_SITE_MAINTENANCE, type SiteMaintenanceSettings } from '@/lib/siteMaintenance';
import { Button } from '@/components/ui/button';
import { PageHeader } from './shared/PageHeader';
import { cn } from '@/lib/utils';
import { CardGridSkeleton } from '@/components/ui/loading-skeletons';

const TabLoader = () => (
  <CardGridSkeleton count={3} />
);

const QRCodeAdminPanel = dynamic(() => import('./QRCodeAdminPanel'), {
  ssr: false,
  loading: TabLoader,
});
const AdminAttendancePanel = dynamic(() => import('./AdminAttendancePanel'), {
  ssr: false,
  loading: TabLoader,
});
const ShortLinkDynamicQRPanel = dynamic(() => import('./ShortLinkDynamicQRPanel'), {
  ssr: false,
  loading: TabLoader,
});
const SurveyResultsPanel = dynamic(() => import('./SurveyResultsPanel'), {
  ssr: false,
  loading: TabLoader,
});

export type ActivitiesHubTab = 'manage' | 'participants' | 'links' | 'surveys';

interface ActivitiesHubPanelProps {
  currentAdmin: AdminProfile;
  initialTab?: ActivitiesHubTab;
}

export default function ActivitiesHubPanel({
  currentAdmin,
  initialTab = 'manage',
}: ActivitiesHubPanelProps) {
  const perms: AdminPermission[] = Array.isArray(currentAdmin.permissions)
    ? currentAdmin.permissions
    : (ROLE_PERMISSIONS[currentAdmin.role] ?? []);

  const canManage = currentAdmin.role === 'super_admin' || perms.includes('manage_activities');
  const canViewReports =
    currentAdmin.role === 'super_admin' ||
    perms.includes('view_reports') ||
    perms.includes('manage_activities');

  const tabs: Array<{
    id: ActivitiesHubTab;
    label: string;
    icon: React.ReactNode;
    allowed: boolean;
  }> = [
    {
      id: 'manage',
      label: 'รายการ & สร้างกิจกรรม',
      icon: <CalendarDays className="mi mi-flip h-4 w-4" />,
      allowed: canManage,
    },
    {
      id: 'participants',
      label: 'ผู้ลงทะเบียน & เช็กอิน',
      icon: <Users className="mi mi-rise h-4 w-4" />,
      allowed: canViewReports,
    },
    {
      id: 'links',
      label: 'ลิงก์ย่อ & Dynamic QR',
      icon: <Link2 className="mi mi-wiggle h-4 w-4" />,
      allowed: canManage,
    },
    {
      id: 'surveys',
      label: 'ผลแบบประเมิน',
      icon: <ClipboardCheck className="mi mi-draw h-4 w-4" />,
      allowed: canViewReports,
    },
  ];

  const allowedTabs = tabs.filter((t) => t.allowed);
  const resolvedInitial: ActivitiesHubTab = allowedTabs.some((t) => t.id === initialTab)
    ? initialTab
    : (allowedTabs[0]?.id ?? 'participants');

  const [activeTab, setActiveTab] = useState<ActivitiesHubTab>(resolvedInitial);
  // keep-alive: จำแท็บที่เคยเปิดแล้วไว้ เพื่อสลับแท็บกลับไปมาได้ทันทีโดยไม่ยิง Firestore ใหม่ทุกครั้ง
  const [visited, setVisited] = useState<Set<ActivitiesHubTab>>(() => new Set([resolvedInitial]));
  const [maintenance, setMaintenance] = useState<SiteMaintenanceSettings>(DEFAULT_SITE_MAINTENANCE);
  const [togglingMaint, setTogglingMaint] = useState(false);
  const canSystemSettings = can(currentAdmin, 'system_settings');

  useEffect(() => {
    const unsub = subscribeSystemSettings((s) => {
      if (s.siteMaintenance) setMaintenance(s.siteMaintenance);
    });
    return () => unsub();
  }, []);

  const toggleActivitiesMaintenance = async () => {
    if (!canSystemSettings || togglingMaint) return;
    const nextEnabled = !maintenance.activitiesMaintenance.enabled;
    const next: SiteMaintenanceSettings = {
      ...maintenance,
      activitiesMaintenance: {
        ...maintenance.activitiesMaintenance,
        enabled: nextEnabled,
      },
    };
    try {
      setTogglingMaint(true);
      const updated = await updateSystemSettings({ siteMaintenance: next });
      if (updated.siteMaintenance) setMaintenance(updated.siteMaintenance);
      try {
        const token = await adminAuth.currentUser?.getIdToken();
        if (token) {
          await fetch('/api/admin/hero-cover/revalidate', {
            method: 'POST',
            headers: { Authorization: `Bearer ${token}` },
          });
        }
      } catch {
        // best-effort
      }
      await logAdminEvent(
        'SITE_MAINTENANCE_UPDATED',
        {
          activitiesMaintenance: { enabled: nextEnabled },
          source: 'activities_hub',
        },
        { uid: currentAdmin.uid, email: currentAdmin.email }
      );
    } finally {
      setTogglingMaint(false);
    }
  };

  useEffect(() => {
    if (allowedTabs.some((t) => t.id === initialTab)) {
      setActiveTab(initialTab);
      setVisited((prev) => (prev.has(initialTab) ? prev : new Set(prev).add(initialTab)));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialTab]);

  const selectTab = (tab: ActivitiesHubTab) => {
    setActiveTab(tab);
    setVisited((prev) => (prev.has(tab) ? prev : new Set(prev).add(tab)));
  };

  return (
    <div className="space-y-5 w-full min-w-0">
      <PageHeader
        title="ศูนย์จัดการกิจกรรม"
        subtitle="สร้าง/แก้ไขกิจกรรม, จัดการลิงก์ย่อ & Dynamic QR, ตรวจรายชื่อผู้ลงทะเบียน และดูผลแบบประเมินครบจบในหน้าเดียว"
        icon={<CalendarDays className="h-6 w-6" />}
        actions={
          canSystemSettings ? (
            <Button
              type="button"
              size="sm"
              variant={maintenance.activitiesMaintenance.enabled ? 'default' : 'outline'}
              disabled={togglingMaint}
              onClick={() => void toggleActivitiesMaintenance()}
              className={cn(
                'gap-1.5 text-xs font-bold',
                maintenance.activitiesMaintenance.enabled
                  ? 'bg-amber-600 text-white hover:bg-amber-700'
                  : 'border-amber-500/40 text-amber-800 hover:bg-amber-500/10 dark:text-amber-300'
              )}
            >
              <Wrench className="h-3.5 w-3.5" />
              {togglingMaint
                ? 'กำลังบันทึก...'
                : maintenance.activitiesMaintenance.enabled
                  ? 'ปิดโหมดปรับปรุงหน้ากิจกรรม'
                  : 'ปิดปรับปรุงหน้ากิจกรรม'}
            </Button>
          ) : undefined
        }
      />

      {(maintenance.siteClosed.enabled || maintenance.activitiesMaintenance.enabled) && (
        <div
          className={cn(
            'flex flex-wrap items-center justify-between gap-3 rounded-2xl border px-4 py-3 text-xs',
            maintenance.siteClosed.enabled
              ? 'border-rose-500/40 bg-rose-500/10 text-rose-800 dark:text-rose-200'
              : 'border-amber-500/40 bg-amber-500/10 text-amber-900 dark:text-amber-200'
          )}
        >
          <div className="flex items-center gap-2.5">
            {maintenance.siteClosed.enabled ? (
              <PowerOff className="h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" />
            ) : (
              <Wrench className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
            )}
            <span>
              {maintenance.siteClosed.enabled ? (
                <>
                  <b>กำลังปิดเว็บไซต์ชั่วคราวทั้งเว็บ:</b> ผู้ใช้ทั่วไปไม่สามารถเข้าหน้าสาธารณะทุกหน้าได้ในขณะนี้
                </>
              ) : (
                <>
                  <b>กำลังปิดปรับปรุงหน้ากิจกรรม:</b> ผู้ใช้ทั่วไปจะเห็นหน้าปิดปรับปรุงที่ <code>/</code>,{' '}
                  <code>/activities</code>
                  {maintenance.activitiesMaintenance.blockRegistration ? ' และ /register' : ''}
                </>
              )}
            </span>
          </div>
          <a
            href={maintenance.siteClosed.enabled ? '/maintenance?preview=site' : '/maintenance?preview=activities'}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex shrink-0 items-center gap-1 font-bold underline underline-offset-2"
          >
            ดูตัวอย่างหน้าเว็บ
            <ExternalLink className="h-3.5 w-3.5" />
          </a>
        </div>
      )}

      {/* Unified Activity Sub-Navigation Bar */}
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

      {/* Keep-alive Panels (lazy-loaded เฉพาะแท็บที่ผู้ใช้กดจริง) */}
      {visited.has('manage') && canManage && (
        <div className={activeTab === 'manage' ? 'block animate-section' : 'hidden'}>
          <QRCodeAdminPanel currentAdmin={currentAdmin} />
        </div>
      )}

      {visited.has('participants') && canViewReports && (
        <div className={activeTab === 'participants' ? 'block animate-section' : 'hidden'}>
          <AdminAttendancePanel currentAdmin={currentAdmin} embedded />
        </div>
      )}

      {visited.has('links') && canManage && (
        <div className={activeTab === 'links' ? 'block animate-section' : 'hidden'}>
          <ShortLinkDynamicQRPanel currentAdmin={currentAdmin} />
        </div>
      )}

      {visited.has('surveys') && canViewReports && (
        <div className={activeTab === 'surveys' ? 'block animate-section' : 'hidden'}>
          <SurveyResultsPanel currentAdmin={currentAdmin} />
        </div>
      )}
    </div>
  );
}
