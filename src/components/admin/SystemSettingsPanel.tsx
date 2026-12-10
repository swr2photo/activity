// src/components/admin/SystemSettingsPanel.tsx
'use client';

import React, { useEffect, useState } from 'react';
import { Save, Settings, AlertTriangle, KeyRound } from 'lucide-react';

import type { AdminProfile } from '../../types/admin';
import {
  subscribeSystemSettings,
  updateSystemSettings,
  type SystemSettings,
  logAdminEvent,
} from '../../lib/adminFirebase';
import { adminAuth } from '@/lib/firebaseAdminClient';
import {
  DEFAULT_HERO_COVER_SETTINGS,
  normalizeHeroCoverSettings,
  sanitizeMediaUrl,
} from '@/lib/heroCover';
import {
  DEFAULT_LOGIN_PROVIDERS,
  normalizeLoginProviders,
  type LoginProvidersSettings,
} from '@/lib/loginProviders';
import {
  checkIpAgainstPsuSettings,
  DEFAULT_PSU_NETWORK_ACCESS,
  normalizePsuNetworkAccess,
} from '@/lib/psuNetworkAccess';
import { setCachedLoginProviders } from '@/lib/useLoginProviders';
import { PageHeader } from './shared/PageHeader';
import MediaMigrationCard from './MediaMigrationCard';
import HeroCoverSettingsSection from './HeroCoverSettingsSection';
import PsuNetworkSettingsSection from './PsuNetworkSettingsSection';

import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Separator } from '@/components/ui/separator';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Skeleton } from '@/components/ui/skeleton';

type Props = {
  currentAdmin: AdminProfile;
};

const defaults: SystemSettings = {
  maintenanceEnabled: false,
  maintenanceMessage: '',
  maintenanceWhitelist: [],
  bannerStandardWidth: 1600,
  bannerStandardHeight: 600,
  bannerFit: 'cover',
  heroCover: { ...DEFAULT_HERO_COVER_SETTINGS },
  loginProviders: { ...DEFAULT_LOGIN_PROVIDERS },
  psuNetworkAccess: { ...DEFAULT_PSU_NETWORK_ACCESS },
};

const MicrosoftMiniIcon = () => (
  <svg width="20" height="20" viewBox="0 0 23 23" aria-hidden>
    <path fill="#f35325" d="M1 1h10v10H1z" />
    <path fill="#81bc06" d="M12 1h10v10H12z" />
    <path fill="#05a6f0" d="M1 12h10v10H1z" />
    <path fill="#ffba08" d="M12 12h10v10H12z" />
  </svg>
);

const GoogleMiniIcon = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden>
    <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
    <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
    <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" />
    <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" />
  </svg>
);

const toCSV = (arr: string[]) => arr.join(', ');

const parseWhitelist = (v: string) =>
  v.split(/,|\n/).map((s) => s.trim()).filter(Boolean);

export default function SystemSettingsPanel({ currentAdmin }: Props) {
  const [settings, setSettings] = useState<SystemSettings>(defaults);
  const [whitelistDraft, setWhitelistDraft] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ type: 'success' | 'destructive'; text: string } | null>(null);

  useEffect(() => {
    const unsub = subscribeSystemSettings((s) => {
      setSettings((prev) => ({ ...prev, ...s }));
      setWhitelistDraft(toCSV(s.maintenanceWhitelist || []));
      setLoading(false);
    });
    return () => unsub();
  }, []);

  const handleSave = async () => {
    if (Number(settings.bannerStandardWidth) < 100 || Number(settings.bannerStandardHeight) < 100) {
      setMsg({ type: 'destructive', text: 'ขนาดแบนเนอร์ต้องไม่ต่ำกว่า 100px' });
      return;
    }

    const rawHero = settings.heroCover ?? DEFAULT_HERO_COVER_SETTINGS;
    if (rawHero.type === 'image' && !sanitizeMediaUrl(rawHero.imageUrl, { allowDataImage: true })) {
      setMsg({ type: 'destructive', text: 'กรุณาอัปโหลดรูปภาพปก หรือระบุลิงก์รูปภาพ (https:// หรือ /...)' });
      return;
    }
    if (rawHero.type === 'video' && !sanitizeMediaUrl(rawHero.videoUrl, { allowDataImage: false })) {
      setMsg({ type: 'destructive', text: 'กรุณาอัปโหลดวิดีโอปก หรือระบุลิงก์วิดีโอ (https:// หรือ /...)' });
      return;
    }

    const rawProviders = settings.loginProviders ?? DEFAULT_LOGIN_PROVIDERS;
    if (!rawProviders.microsoft && !rawProviders.google) {
      setMsg({ type: 'destructive', text: 'ต้องเปิดช่องทางเข้าสู่ระบบอย่างน้อย 1 ช่องทาง (Microsoft หรือ Google)' });
      return;
    }

    const normalizedPsu = normalizePsuNetworkAccess(settings.psuNetworkAccess ?? DEFAULT_PSU_NETWORK_ACCESS);
    if (
      normalizedPsu.enabled &&
      !normalizedPsu.allowAdminOutsidePsu &&
      settings.detectedClientIp &&
      !checkIpAgainstPsuSettings(settings.detectedClientIp, normalizedPsu).allowed
    ) {
      setMsg({
        type: 'destructive',
        text: `IP ปัจจุบันของคุณ (${settings.detectedClientIp}) อยู่นอกเครือข่าย ม.อ. กรุณากด “เพิ่ม IP นี้เข้าข้อยกเว้นแอดมิน” หรือเปิดข้อยกเว้นหน้า /admin ก่อนบันทึก`,
      });
      return;
    }

    try {
      setSaving(true);
      const parsedWhitelist = parseWhitelist(whitelistDraft);
      const normalizedHero = normalizeHeroCoverSettings(rawHero);
      const normalizedProviders = normalizeLoginProviders(rawProviders);
      const patch: Partial<SystemSettings> = {
        maintenanceEnabled: !!settings.maintenanceEnabled,
        maintenanceMessage: settings.maintenanceMessage || 'ระบบกำลังปิดปรับปรุงชั่วคราว',
        maintenanceWhitelist: parsedWhitelist,
        bannerStandardWidth: Number(settings.bannerStandardWidth || 1600),
        bannerStandardHeight: Number(settings.bannerStandardHeight || 600),
        bannerFit: settings.bannerFit === 'contain' ? 'contain' : 'cover',
        heroCover: normalizedHero,
        loginProviders: normalizedProviders,
        psuNetworkAccess: normalizedPsu,
      };

      await updateSystemSettings(patch);
      setCachedLoginProviders(normalizedProviders);

      // ล้างแคชหน้าแรกทันทีเพื่อให้ปกใหม่แสดงผลโดยไม่ต้องรอครบ 60 วินาที
      try {
        const token = await adminAuth.currentUser?.getIdToken();
        if (token) {
          await fetch('/api/admin/hero-cover/revalidate', {
            method: 'POST',
            headers: { Authorization: `Bearer ${token}` },
          });
        }
      } catch {
        // best-effort revalidation
      }

      await logAdminEvent(
        'SYSTEM_SETTINGS_UPDATED',
        {
          patch: {
            ...patch,
            heroCover: {
              type: normalizedHero.type,
              overlay: normalizedHero.overlay,
              position: normalizedHero.position,
              hasImage: Boolean(normalizedHero.imageUrl),
              hasVideo: Boolean(normalizedHero.videoUrl),
              hasPoster: Boolean(normalizedHero.posterUrl),
            },
          },
        },
        { uid: currentAdmin.uid, email: currentAdmin.email }
      );
      setMsg({ type: 'success', text: 'บันทึกการตั้งค่าเรียบร้อยแล้ว' });
    } catch (e: any) {
      console.error(e);
      setMsg({ type: 'destructive', text: e?.message || 'บันทึกล้มเหลว กรุณาลองใหม่' });
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <Card className="max-w-3xl mx-auto">
        <CardContent className="p-8 space-y-4">
          <Skeleton className="h-8 w-48" />
          <Skeleton className="h-40 w-full" />
          <Skeleton className="h-32 w-full" />
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-6 relative w-full min-w-0 max-w-full overflow-x-hidden">
      <PageHeader 
        title="ตั้งค่าระบบส่วนกลาง"
        subtitle="จัดการการแสดงผล โหมดซ่อมบำรุง และค่ามาตรฐานอื่นๆ ของระบบ"
        icon={<Settings className="h-6 w-6" />}
      />

      {/* Feedback */}
      {msg && (
        <Alert variant={msg.type === 'success' ? 'success' : 'destructive'} className="animate-in fade-in-50 duration-300">
          <AlertDescription>{msg.text}</AlertDescription>
        </Alert>
      )}

      <Card className="border-0 shadow-sm">
        <CardContent className="p-6 space-y-8">
          {/* Hero Cover Settings */}
          <HeroCoverSettingsSection
            value={settings.heroCover ?? DEFAULT_HERO_COVER_SETTINGS}
            onChange={(heroCover) => setSettings((s) => ({ ...s, heroCover }))}
            onNotice={setMsg}
          />

          <Separator />

          {/* Login Providers Settings */}
          <div className="space-y-4">
            <div className="flex items-center gap-2">
              <KeyRound className="h-5 w-5 text-primary" />
              <h3 className="font-semibold">ช่องทางการเข้าสู่ระบบ (Microsoft / Google)</h3>
            </div>
            <p className="text-sm text-muted-foreground">
              กำหนดว่าผู้ใช้สามารถเข้าสู่ระบบเว็บไซต์ผ่านบัญชี Microsoft, Google หรือเปิดใช้งานทั้งสองช่องทาง
            </p>

            {(() => {
              const lp: LoginProvidersSettings = settings.loginProviders ?? DEFAULT_LOGIN_PROVIDERS;
              const setLp = (next: LoginProvidersSettings) => {
                if (!next.microsoft && !next.google) {
                  setMsg({ type: 'destructive', text: 'ต้องเปิดช่องทางเข้าสู่ระบบไว้อย่างน้อย 1 ช่องทาง' });
                  return;
                }
                setMsg(null);
                setSettings((s) => ({ ...s, loginProviders: next }));
              };
              return (
                <div className="space-y-3">
                  {/* ปุ่มเลือกแบบด่วน */}
                  <div className="flex flex-wrap gap-2">
                    {[
                      { label: 'เปิดทั้งคู่ (แนะนำ)', val: { microsoft: true, google: true } },
                      { label: 'เฉพาะ Microsoft (@psu.ac.th)', val: { microsoft: true, google: false } },
                      { label: 'เฉพาะ Google', val: { microsoft: false, google: true } },
                    ].map((preset) => {
                      const active =
                        lp.microsoft === preset.val.microsoft && lp.google === preset.val.google;
                      return (
                        <button
                          key={preset.label}
                          type="button"
                          onClick={() => setLp(preset.val)}
                          className={`cursor-pointer rounded-full border px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                            active
                              ? 'border-primary bg-primary/10 text-primary'
                              : 'border-slate-200 bg-white text-muted-foreground hover:border-slate-300 hover:text-foreground'
                          }`}
                        >
                          {preset.label}
                        </button>
                      );
                    })}
                  </div>

                  {/* สวิตช์แยกแต่ละช่องทาง */}
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div
                      className={`flex items-center justify-between gap-3 rounded-xl border p-4 transition-colors ${
                        lp.microsoft ? 'border-primary/35 bg-primary/5' : 'border-slate-200 bg-white opacity-75'
                      }`}
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white">
                          <MicrosoftMiniIcon />
                        </span>
                        <div className="min-w-0">
                          <Label htmlFor="login-ms-switch" className="block cursor-pointer text-sm font-bold">
                            Microsoft (PSU)
                          </Label>
                          <span className="block truncate text-xs text-muted-foreground">
                            บัญชีมหาวิทยาลัย @psu.ac.th
                          </span>
                        </div>
                      </div>
                      <Switch
                        id="login-ms-switch"
                        checked={lp.microsoft}
                        onCheckedChange={(checked) => setLp({ ...lp, microsoft: checked })}
                      />
                    </div>

                    <div
                      className={`flex items-center justify-between gap-3 rounded-xl border p-4 transition-colors ${
                        lp.google ? 'border-primary/35 bg-primary/5' : 'border-slate-200 bg-white opacity-75'
                      }`}
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white">
                          <GoogleMiniIcon />
                        </span>
                        <div className="min-w-0">
                          <Label htmlFor="login-google-switch" className="block cursor-pointer text-sm font-bold">
                            Google
                          </Label>
                          <span className="block truncate text-xs text-muted-foreground">
                            บัญชี ม.อ. หรือบุคคลภายนอก
                          </span>
                        </div>
                      </div>
                      <Switch
                        id="login-google-switch"
                        checked={lp.google}
                        onCheckedChange={(checked) => setLp({ ...lp, google: checked })}
                      />
                    </div>
                  </div>
                </div>
              );
            })()}
          </div>

          <Separator />

          {/* PSU Network Only & Public Access Hardening */}
          <PsuNetworkSettingsSection
            value={settings.psuNetworkAccess ?? DEFAULT_PSU_NETWORK_ACCESS}
            clientIp={settings.detectedClientIp}
            onChange={(psuNetworkAccess) => setSettings((s) => ({ ...s, psuNetworkAccess }))}
          />

          <Separator />

          {/* Maintenance Mode */}
          <div className="space-y-4">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-5 w-5 text-rose-500" />
              <h3 className="font-semibold text-rose-600">โหมดปิดปรับปรุง (Maintenance Mode)</h3>
            </div>
            <p className="text-sm text-muted-foreground">
              เมื่อเปิดใช้งาน ผู้ใช้ทั่วไปจะไม่สามารถเข้าสู่ระบบได้ ยกเว้นผู้ที่มีรายชื่อใน Whitelist
            </p>

            <div className={`rounded-xl border p-5 space-y-4 transition-colors ${
              settings.maintenanceEnabled ? 'bg-rose-50/50 border-rose-200' : 'bg-white border-slate-200'
            }`}>
              <div className="flex items-center justify-between">
                <Label htmlFor="maintenance-switch" className={settings.maintenanceEnabled ? 'font-bold text-rose-700' : ''}>
                  {settings.maintenanceEnabled ? 'กำลังเปิดใช้งานโหมดปิดปรับปรุง' : 'ปิดใช้งาน (ปกติ)'}
                </Label>
                <Switch
                  id="maintenance-switch"
                  checked={!!settings.maintenanceEnabled}
                  onCheckedChange={(checked) =>
                    setSettings((s) => ({ ...s, maintenanceEnabled: checked }))
                  }
                  className={settings.maintenanceEnabled ? 'data-[state=checked]:bg-rose-500' : ''}
                />
              </div>

              <div className={`space-y-4 transition-opacity ${settings.maintenanceEnabled ? 'opacity-100' : 'opacity-40 pointer-events-none'}`}>
                <div className="space-y-2">
                  <Label>ข้อความแจ้งเตือน (Maintenance Message)</Label>
                  <Textarea
                    placeholder="เช่น ระบบกำลังปิดปรับปรุงชั่วคราว คาดว่าจะเสร็จเวลา..."
                    value={settings.maintenanceMessage || ''}
                    onChange={(e) =>
                      setSettings((s) => ({ ...s, maintenanceMessage: e.target.value }))
                    }
                    rows={3}
                  />
                </div>

                <div className="space-y-2">
                  <Label>Whitelist (Email หรือ UID)</Label>
                  <Textarea
                    placeholder="admin@psu.ac.th, 6410110xxx"
                    value={whitelistDraft}
                    onChange={(e) => setWhitelistDraft(e.target.value)}
                    onBlur={() =>
                      setSettings((s) => ({
                        ...s,
                        maintenanceWhitelist: parseWhitelist(whitelistDraft),
                      }))
                    }
                    rows={2}
                  />
                  <p className="text-xs text-muted-foreground">
                    คั่นด้วยเครื่องหมายจุลภาค (,) รองรับทั้ง Email และ UID
                  </p>
                </div>
              </div>
            </div>
          </div>

          <Separator />

          {/* Banner Settings */}
          <div className="space-y-4">
            <h3 className="font-semibold">มาตรฐานรูปภาพกิจกรรม (Banner)</h3>
            <p className="text-sm text-muted-foreground">
              กำหนดขนาดมาตรฐานของรูปภาพหน้าปกกิจกรรม เพื่อให้การแสดงผลในหน้าเว็บสวยงามและสม่ำเสมอ
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>ความกว้าง (Width)</Label>
                <div className="relative">
                  <Input
                    type="number"
                    value={settings.bannerStandardWidth || 1600}
                    onChange={(e) =>
                      setSettings((s) => ({ ...s, bannerStandardWidth: Number(e.target.value) }))
                    }
                    className="pr-10"
                  />
                  <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">px</span>
                </div>
              </div>
              <div className="space-y-2">
                <Label>ความสูง (Height)</Label>
                <div className="relative">
                  <Input
                    type="number"
                    value={settings.bannerStandardHeight || 600}
                    onChange={(e) =>
                      setSettings((s) => ({ ...s, bannerStandardHeight: Number(e.target.value) }))
                    }
                    className="pr-10"
                  />
                  <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">px</span>
                </div>
              </div>
            </div>

            <div className="space-y-2">
              <Label>รูปแบบการแสดงผล (Object Fit)</Label>
              <select
                value={settings.bannerFit || 'cover'}
                onChange={(e) =>
                  setSettings((s) => ({
                    ...s,
                    bannerFit: e.target.value === 'contain' ? 'contain' : 'cover',
                  }))
                }
                className="flex h-10 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
              >
                <option value="cover">Cover (ตัดส่วนเกินให้เต็มกรอบ)</option>
                <option value="contain">Contain (แสดงภาพครบ แต่อาจมีขอบขาว)</option>
              </select>
            </div>
          </div>

          <Separator />

          {/* Save */}
          <div className="flex justify-end">
            <Button
              onClick={handleSave}
              disabled={saving}
              className="w-full sm:min-w-[150px] gap-2"
            >
              {saving ? (
                <>
                  <span className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" />
                  กำลังบันทึก...
                </>
              ) : (
                <>
                  <Save className="h-4 w-4" />
                  บันทึกการตั้งค่า
                </>
              )}
            </Button>
          </div>
        </CardContent>
      </Card>

      {currentAdmin.role === 'super_admin' && (
        <MediaMigrationCard currentAdmin={currentAdmin} />
      )}
    </div>
  );
}