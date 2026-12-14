'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  Download,
  KeyRound,
  Mail,
  RefreshCw,
  ShieldCheck,
  ShieldOff,
  Smartphone,
  ArrowLeft,
} from 'lucide-react';
import { auth } from '@/lib/firebase';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Spinner } from '@/components/ui/spinner';
import SccMascot from '@/components/graphics/SccMascot';
import { useSnackbar } from '@/lib/toast';
import { cn } from '@/lib/utils';
import { Skeleton } from '@/components/ui/skeleton';

export type TwoFactorStatus = {
  enabled: boolean;
  method: 'none' | 'totp' | 'email' | 'both';
  verified: boolean;
  shouldPromptSetup: boolean;
  email: string;
  recoveryCodesRemaining: number;
  emailAvailable: boolean;
  promptDismissed: boolean;
  promptSnoozedUntil: string | null;
  enabledAt: string | null;
};

type Step = 'overview' | 'setup-totp' | 'setup-email' | 'recovery' | 'confirm-disable';

interface TwoFactorSetupDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onStatusChanged?: (next: TwoFactorStatus | null) => void;
}

export default function TwoFactorSetupDialog({
  open,
  onOpenChange,
  onStatusChanged,
}: TwoFactorSetupDialogProps) {
  const { enqueueSnackbar } = useSnackbar();
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [status, setStatus] = useState<TwoFactorStatus | null>(null);
  const [step, setStep] = useState<Step>('overview');

  // TOTP setup state
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [secretKey, setSecretKey] = useState('');
  const [copiedSecret, setCopiedSecret] = useState(false);

  // Email setup state
  const [maskedEmail, setMaskedEmail] = useState('');
  const [resendCooldown, setResendCooldown] = useState(0);

  // Verification code input
  const [code, setCode] = useState('');

  // Recovery codes shown once
  const [recoveryCodes, setRecoveryCodes] = useState<string[]>([]);
  const [copiedRecovery, setCopiedRecovery] = useState(false);

  // Disable scope
  const [disableScope, setDisableScope] = useState<'all' | 'totp' | 'email'>('all');

  const authFetch = useCallback(async (url: string, init: RequestInit = {}) => {
    const u = auth?.currentUser;
    if (!u) throw new Error('กรุณาเข้าสู่ระบบก่อน');
    const run = async (forceRefresh: boolean) => {
      const token = await u.getIdToken(forceRefresh);
      const headers = new Headers(init.headers);
      headers.set('Authorization', `Bearer ${token}`);
      if (init.body && !headers.has('Content-Type')) {
        headers.set('Content-Type', 'application/json');
      }
      return fetch(url, { ...init, headers, cache: 'no-store' });
    };
    let res = await run(false);
    if (res.status === 401) res = await run(true);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data?.error || 'ดำเนินการไม่สำเร็จ');
    }
    return data;
  }, []);

  const loadStatus = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = (await authFetch('/api/auth/2fa/status')) as TwoFactorStatus;
      setStatus(data);
      onStatusChanged?.(data);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'ไม่สามารถโหลดสถานะ 2FA ได้');
    } finally {
      setLoading(false);
    }
  }, [authFetch, onStatusChanged]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    (async () => {
      try {
        setLoading(true);
        setError('');
        const data = (await authFetch('/api/auth/2fa/status')) as TwoFactorStatus;
        if (cancelled) return;
        setStatus(data);
        onStatusChanged?.(data);
      } catch (e: unknown) {
        if (!cancelled) {
          setError(e instanceof Error ? e.message : 'ไม่สามารถโหลดสถานะ 2FA ได้');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open, authFetch, onStatusChanged]);

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) {
      setStep('overview');
      setCode('');
      setError('');
      setRecoveryCodes([]);
    }
    onOpenChange(nextOpen);
  };

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const t = window.setInterval(() => {
      setResendCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(t);
  }, [resendCooldown]);

  const startTotpSetup = async () => {
    setBusy(true);
    setError('');
    setCode('');
    try {
      const data = await authFetch('/api/auth/2fa/setup/totp', { method: 'POST' });
      setQrDataUrl(data.qrDataUrl || '');
      setSecretKey(data.secret || '');
      setStep('setup-totp');
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'ไม่สามารถสร้าง QR ได้');
    } finally {
      setBusy(false);
    }
  };

  const sendEmailSetupOtp = async () => {
    setBusy(true);
    setError('');
    setCode('');
    try {
      const data = await authFetch('/api/auth/2fa/setup/email', { method: 'POST' });
      setMaskedEmail(data.maskedEmail || status?.email || '');
      setResendCooldown(45);
      setStep('setup-email');
      enqueueSnackbar('ส่งรหัสยืนยัน 6 หลักไปยังอีเมลของคุณแล้ว', { variant: 'info' });
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'ส่งรหัส OTP ไม่สำเร็จ');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmEnable = async (channel: 'totp' | 'email') => {
    const clean = code.replace(/\s|-/g, '');
    if (!/^\d{6}$/.test(clean)) {
      setError('กรุณากรอกรหัสตัวเลข 6 หลักให้ครบ');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const data = await authFetch('/api/auth/2fa/enable', {
        method: 'POST',
        body: JSON.stringify({ channel, code: clean }),
      });
      enqueueSnackbar('เปิดใช้งานการยืนยันตัวตนสองชั้น (2FA) สำเร็จ!', { variant: 'success' });
      await loadStatus();
      if (Array.isArray(data.recoveryCodes) && data.recoveryCodes.length > 0) {
        setRecoveryCodes(data.recoveryCodes);
        setStep('recovery');
      } else {
        setStep('overview');
      }
      setCode('');
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'รหัสยืนยันไม่ถูกต้อง');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmDisable = async () => {
    setBusy(true);
    setError('');
    try {
      await authFetch('/api/auth/2fa/disable', {
        method: 'POST',
        body: JSON.stringify({ scope: disableScope }),
      });
      enqueueSnackbar(
        disableScope === 'all'
          ? 'ปิดการใช้งาน 2FA เรียบร้อยแล้ว'
          : 'อัปเดตวิธีรับรหัส 2FA เรียบร้อยแล้ว',
        { variant: 'info' }
      );
      await loadStatus();
      setStep('overview');
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'ไม่สามารถปิดการใช้งาน 2FA ได้');
    } finally {
      setBusy(false);
    }
  };

  const copySecret = async () => {
    if (!secretKey) return;
    try {
      await navigator.clipboard.writeText(secretKey);
      setCopiedSecret(true);
      setTimeout(() => setCopiedSecret(false), 2000);
    } catch {
      /* ignore */
    }
  };

  const copyRecoveryCodes = async () => {
    if (!recoveryCodes.length) return;
    try {
      await navigator.clipboard.writeText(recoveryCodes.join('\n'));
      setCopiedRecovery(true);
      enqueueSnackbar('คัดลอกรหัสกู้คืนทั้งหมดแล้ว', { variant: 'success' });
      setTimeout(() => setCopiedRecovery(false), 2000);
    } catch {
      /* ignore */
    }
  };

  const downloadRecoveryCodes = () => {
    if (!recoveryCodes.length) return;
    const text = [
      'PSU SCC Event — รหัสกู้คืน 2FA (Recovery Backup Codes)',
      `บัญชี: ${status?.email || ''}`,
      `สร้างเมื่อ: ${new Date().toLocaleString('th-TH')}`,
      'ใช้ได้ครั้งละ 1 รหัสในกรณีไม่สามารถเข้าถึงแอป Authenticator หรืออีเมลได้',
      '',
      ...recoveryCodes,
    ].join('\n');
    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'psu-scc-2fa-recovery-codes.txt';
    a.click();
    URL.revokeObjectURL(url);
  };

  const hasTotp = status?.method === 'totp' || status?.method === 'both';
  const hasEmail = status?.method === 'email' || status?.method === 'both';

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto rounded-3xl sm:max-w-lg">
        <DialogHeader className="space-y-2">
          <div className="flex items-center gap-3">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-primary/10">
              <SccMascot
                mood={status?.enabled ? 'success' : 'info'}
                variant="bust"
                className="h-11 w-11"
              />
            </div>
            <div className="min-w-0 flex-1 text-left">
              <DialogTitle className="font-display text-lg font-extrabold tracking-tight">
                ยืนยันตัวตนสองชั้น (2FA)
              </DialogTitle>
              <DialogDescription className="text-xs sm:text-sm">
                เพิ่มความปลอดภัยอีกชั้นให้บัญชี PSU SCC Event ของคุณ
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        {error && (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}

        {loading && !status ? (
          <div className="space-y-3 py-4" aria-busy="true" aria-label="กำลังตรวจสอบสถานะความปลอดภัย">
            <Skeleton className="h-16 w-full rounded-2xl" />
            <Skeleton className="h-16 w-full rounded-2xl" />
            <Skeleton className="h-10 w-1/2 rounded-xl" />
          </div>
        ) : step === 'overview' ? (
          <div className="space-y-4">
            {/* Status summary */}
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-border bg-muted/40 px-4 py-3">
              <div className="flex items-center gap-2.5">
                {status?.enabled ? (
                  <ShieldCheck className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />
                ) : (
                  <KeyRound className="h-5 w-5 text-muted-foreground" />
                )}
                <div>
                  <p className="text-sm font-bold">
                    {status?.enabled ? 'เปิดใช้งาน 2FA แล้ว' : 'ยังไม่ได้เปิดใช้งาน 2FA'}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {status?.enabled
                      ? `รหัสกู้คืนคงเหลือ ${status.recoveryCodesRemaining} ชุด`
                      : 'เลือกอย่างน้อย 1 วิธีด้านล่างเพื่อเริ่มใช้งาน หรือตั้งค่าทีหลังได้ตลอดเวลา'}
                  </p>
                </div>
              </div>
              <Badge variant={status?.enabled ? 'success' : 'secondary'}>
                {status?.enabled ? 'ปลอดภัย' : 'ยังไม่เปิด'}
              </Badge>
            </div>

            {/* Method 1: Authenticator App (TOTP) */}
            <div className="rounded-2xl border border-border bg-card p-4 transition-colors hover:border-primary/40">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                    <Smartphone className="h-5 w-5" />
                  </div>
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-bold text-sm">แอป Authenticator (TOTP)</p>
                      <Badge variant="outline" className="text-[11px]">
                        แนะนำ
                      </Badge>
                      {hasTotp && (
                        <Badge variant="success" className="text-[11px]">
                          เปิดอยู่
                        </Badge>
                      )}
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                      สแกน QR ด้วย Google Authenticator, Microsoft Authenticator หรือ 1Password ใช้งานได้แม้ไม่มีอินเทอร์เน็ต
                    </p>
                  </div>
                </div>
              </div>
              <div className="mt-3 flex flex-wrap gap-2 pl-[52px]">
                {hasTotp ? (
                  <>
                    <Button size="sm" variant="outline" onClick={startTotpSetup} disabled={busy}>
                      <RefreshCw className="h-3.5 w-3.5" />
                      เปลี่ยนอุปกรณ์
                    </Button>
                    {status?.method === 'both' && (
                      <Button
                        size="sm"
                        variant="ghost"
                        className="text-destructive hover:text-destructive"
                        onClick={() => {
                          setDisableScope('totp');
                          setStep('confirm-disable');
                        }}
                      >
                        ปิดเฉพาะวิธีนี้
                      </Button>
                    )}
                  </>
                ) : (
                  <Button size="sm" onClick={startTotpSetup} disabled={busy}>
                    {busy ? <Spinner size="sm" className="text-primary-foreground" /> : null}
                    ตั้งค่าด้วย QR Code
                  </Button>
                )}
              </div>
            </div>

            {/* Method 2: Email OTP */}
            <div className="rounded-2xl border border-border bg-card p-4 transition-colors hover:border-primary/40">
              <div className="flex items-start gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-sky-500/12 text-sky-600 dark:text-sky-400">
                  <Mail className="h-5 w-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-bold text-sm">รหัส OTP ทางอีเมล</p>
                    {hasEmail && (
                      <Badge variant="success" className="text-[11px]">
                        เปิดอยู่
                      </Badge>
                    )}
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                    รับรหัส 6 หลักทางอีเมล <span className="font-semibold text-foreground">{status?.email || '-'}</span> เมื่อล็อกอินจากอุปกรณ์ใหม่
                  </p>
                  {!status?.emailAvailable && (
                    <p className="mt-1 text-xs text-amber-600 dark:text-amber-400">
                      ระบบส่งอีเมลยังไม่พร้อมใช้งานในสภาพแวดล้อมนี้ — กรุณาใช้แอป Authenticator แทน
                    </p>
                  )}
                </div>
              </div>
              <div className="mt-3 flex flex-wrap gap-2 pl-[52px]">
                {hasEmail ? (
                  status?.method === 'both' && (
                    <Button
                      size="sm"
                      variant="ghost"
                      className="text-destructive hover:text-destructive"
                      onClick={() => {
                        setDisableScope('email');
                        setStep('confirm-disable');
                      }}
                    >
                      ปิดเฉพาะวิธีนี้
                    </Button>
                  )
                ) : (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={sendEmailSetupOtp}
                    disabled={busy || !status?.emailAvailable}
                  >
                    {busy ? <Spinner size="sm" /> : null}
                    เปิดรับ OTP ทางอีเมล
                  </Button>
                )}
              </div>
            </div>

            {status?.enabled && (
              <div className="flex justify-end pt-1">
                <Button
                  size="sm"
                  variant="ghost"
                  className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                  onClick={() => {
                    setDisableScope('all');
                    setStep('confirm-disable');
                  }}
                >
                  <ShieldOff className="h-4 w-4" />
                  ปิดการใช้งาน 2FA ทั้งหมด
                </Button>
              </div>
            )}
          </div>
        ) : step === 'setup-totp' ? (
          <div className="space-y-4">
            <Button
              size="sm"
              variant="ghost"
              className="-ml-2 h-8 px-2 text-xs text-muted-foreground"
              onClick={() => {
                setStep('overview');
                setError('');
              }}
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              กลับไปเลือกวิธี
            </Button>

            <div className="flex flex-col items-center gap-3 rounded-2xl border border-border bg-muted/30 p-4">
              <p className="text-center text-xs font-semibold text-muted-foreground">
                1. เปิดแอป Authenticator แล้วสแกน QR Code ด้านล่าง
              </p>
              {qrDataUrl && (
                <div className="rounded-2xl border border-slate-200 bg-[#ffffff] p-3 shadow-sm">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={qrDataUrl}
                    alt="2FA Authenticator QR Code"
                    className="h-48 w-48 block"
                  />
                </div>
              )}
              <div className="w-full space-y-1">
                <p className="text-center text-[11px] text-muted-foreground">
                  หรือคัดลอกคีย์ไปกรอกเองในแอป:
                </p>
                <div className="flex items-center gap-2 rounded-xl border border-border bg-background px-3 py-2">
                  <code className="flex-1 break-all text-center font-mono text-xs font-bold tracking-wider">
                    {secretKey}
                  </code>
                  <Button size="icon" variant="ghost" className="h-7 w-7 shrink-0" onClick={copySecret}>
                    {copiedSecret ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                  </Button>
                </div>
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="mfa-totp-code" className="text-sm font-bold">
                2. กรอกรหัส 6 หลักที่แสดงในแอปเพื่อยืนยัน
              </Label>
              <Input
                id="mfa-totp-code"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                placeholder="000000"
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && code.length === 6) void handleConfirmEnable('totp');
                }}
                className="h-12 text-center font-mono text-xl font-extrabold tracking-[0.4em]"
              />
            </div>

            <DialogFooter className="gap-2">
              <Button variant="outline" onClick={() => setStep('overview')} disabled={busy}>
                ยกเลิก
              </Button>
              <Button
                onClick={() => void handleConfirmEnable('totp')}
                disabled={busy || code.length !== 6}
              >
                {busy ? <Spinner size="sm" className="text-primary-foreground" /> : <CheckCircle2 className="h-4 w-4" />}
                ยืนยันและเปิดใช้งาน
              </Button>
            </DialogFooter>
          </div>
        ) : step === 'setup-email' ? (
          <div className="space-y-4">
            <Button
              size="sm"
              variant="ghost"
              className="-ml-2 h-8 px-2 text-xs text-muted-foreground"
              onClick={() => {
                setStep('overview');
                setError('');
              }}
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              กลับไปเลือกวิธี
            </Button>

            <div className="rounded-2xl border border-border bg-muted/30 p-4 text-center">
              <p className="text-sm font-semibold">ส่งรหัส 6 หลักไปยังอีเมลแล้ว</p>
              <p className="mt-1 font-mono text-xs text-primary">{maskedEmail || status?.email}</p>
              <p className="mt-1 text-xs text-muted-foreground">
                กรุณาตรวจสอบกล่องจดหมาย (หรือโฟลเดอร์ Spam) รหัสมีอายุ 10 นาที
              </p>
            </div>

            <div className="space-y-2">
              <Label htmlFor="mfa-email-code" className="text-sm font-bold">
                กรอกรหัส OTP 6 หลักจากอีเมล
              </Label>
              <Input
                id="mfa-email-code"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                placeholder="000000"
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && code.length === 6) void handleConfirmEnable('email');
                }}
                className="h-12 text-center font-mono text-xl font-extrabold tracking-[0.4em]"
              />
              <div className="flex justify-end">
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="h-7 text-xs"
                  disabled={busy || resendCooldown > 0}
                  onClick={sendEmailSetupOtp}
                >
                  {resendCooldown > 0 ? `ขอรหัสใหม่ได้ใน ${resendCooldown} วิ` : 'ส่งรหัส OTP อีกครั้ง'}
                </Button>
              </div>
            </div>

            <DialogFooter className="gap-2">
              <Button variant="outline" onClick={() => setStep('overview')} disabled={busy}>
                ยกเลิก
              </Button>
              <Button
                onClick={() => void handleConfirmEnable('email')}
                disabled={busy || code.length !== 6}
              >
                {busy ? <Spinner size="sm" className="text-primary-foreground" /> : <CheckCircle2 className="h-4 w-4" />}
                ยืนยันและเปิดใช้งาน
              </Button>
            </DialogFooter>
          </div>
        ) : step === 'recovery' ? (
          <div className="space-y-4">
            <Alert variant="warning">
              <AlertDescription>
                <strong>เก็บรหัสกู้คืน 8 ชุดนี้ไว้ในที่ปลอดภัย!</strong> ระบบจะแสดงเพียงครั้งเดียว ใช้สำหรับเข้าสู่ระบบหากมือถือหายหรือไม่สามารถรับ OTP ได้
              </AlertDescription>
            </Alert>

            <div className="grid grid-cols-2 gap-2 rounded-2xl border border-border bg-muted/40 p-4">
              {recoveryCodes.map((c) => (
                <code
                  key={c}
                  className="rounded-lg border border-border/70 bg-background px-3 py-2 text-center font-mono text-sm font-bold tracking-wider"
                >
                  {c}
                </code>
              ))}
            </div>

            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="outline" className="flex-1" onClick={copyRecoveryCodes}>
                {copiedRecovery ? <Check className="h-4 w-4 text-emerald-600" /> : <Copy className="h-4 w-4" />}
                คัดลอกทั้งหมด
              </Button>
              <Button type="button" variant="outline" className="flex-1" onClick={downloadRecoveryCodes}>
                <Download className="h-4 w-4" />
                ดาวน์โหลด .txt
              </Button>
            </div>

            <DialogFooter>
              <Button className="w-full" onClick={() => setStep('overview')}>
                เก็บรหัสเรียบร้อยแล้ว
              </Button>
            </DialogFooter>
          </div>
        ) : (
          <div className="space-y-4">
            <Alert variant="warning">
              <AlertDescription>
                {disableScope === 'all'
                  ? 'หากปิดการใช้งาน 2FA ทั้งหมด รหัสกู้คืนและอุปกรณ์ที่จดจำไว้ทั้งหมดจะถูกลบ คุณสามารถกลับมาเปิดใหม่ได้ตลอดเวลา'
                  : disableScope === 'totp'
                    ? 'ต้องการปิดการยืนยันผ่านแอป Authenticator (ยังคงใช้ Email OTP ได้อยู่) ใช่หรือไม่?'
                    : 'ต้องการปิดการรับรหัส OTP ทางอีเมล (ยังคงใช้แอป Authenticator ได้อยู่) ใช่หรือไม่?'}
              </AlertDescription>
            </Alert>
            <DialogFooter className="gap-2">
              <Button variant="outline" onClick={() => setStep('overview')} disabled={busy}>
                ยกเลิก
              </Button>
              <Button variant="destructive" onClick={() => void handleConfirmDisable()} disabled={busy}>
                {busy ? <Spinner size="sm" className="text-destructive-foreground" /> : <ShieldOff className="h-4 w-4" />}
                ยืนยันปิดการใช้งาน
              </Button>
            </DialogFooter>
          </div>
        )}

        {step === 'overview' && (
          <DialogFooter>
            <Button variant="outline" className={cn('w-full sm:w-auto')} onClick={() => onOpenChange(false)}>
              ปิดหน้าต่าง
            </Button>
          </DialogFooter>
        )}
      </DialogContent>
    </Dialog>
  );
}
