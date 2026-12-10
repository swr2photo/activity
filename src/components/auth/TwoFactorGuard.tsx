'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Clock,
  KeyRound,
  LogOut,
  Mail,
  ShieldCheck,
  Smartphone,
} from 'lucide-react';
import { auth } from '@/lib/firebase';
import { isProfileComplete, useAuth } from '@/lib/firebaseAuth';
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
import { Checkbox } from '@/components/ui/checkbox';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Spinner } from '@/components/ui/spinner';
import SccMascot from '@/components/graphics/SccMascot';
import { useSnackbar } from '@/lib/toast';
import TwoFactorSetupDialog, { type TwoFactorStatus } from './TwoFactorSetupDialog';

const OPEN_2FA_EVENT = 'scc:open-2fa-setup';

/** เรียกเปิดหน้าต่างตั้งค่า 2FA จากที่ใดก็ได้ (เช่น Navbar หรือ ProfileEditDialog) */
export function openTwoFactorSetupDialog() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(OPEN_2FA_EVENT));
  }
}

interface TwoFactorGuardProps {
  /** ป้องกันเปิด Modal ซ้อนกับหน้าตั้งค่าโปรไฟล์ครั้งแรก */
  suppressPrompt?: boolean;
}

export default function TwoFactorGuard({ suppressPrompt = false }: TwoFactorGuardProps) {
  const { user, userData, logout } = useAuth();
  const { enqueueSnackbar } = useSnackbar();

  const [status, setStatus] = useState<TwoFactorStatus | null>(null);
  const [setupOpen, setSetupOpen] = useState(false);
  const [promptOpen, setPromptOpen] = useState(false);
  const [verifyOpen, setVerifyOpen] = useState(false);

  // Verify dialog states
  const [verifyMode, setVerifyMode] = useState<'totp' | 'email' | 'recovery'>('totp');
  const [code, setCode] = useState('');
  const [rememberDevice, setRememberDevice] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [emailSentMsg, setEmailSentMsg] = useState('');
  const [resendCooldown, setResendCooldown] = useState(0);

  const promptedUidRef = useRef<string | null>(null);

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
    if (!res.ok) throw new Error(data?.error || 'ดำเนินการไม่สำเร็จ');
    return data;
  }, []);

  // ฟัง event เปิดหน้าตั้งค่า 2FA จาก Navbar / ProfileEditDialog
  useEffect(() => {
    const handler = () => setSetupOpen(true);
    window.addEventListener(OPEN_2FA_EVENT, handler);
    return () => window.removeEventListener(OPEN_2FA_EVENT, handler);
  }, []);

  // โหลดสถานะ 2FA ทุกครั้งที่ผู้ใช้ล็อกอิน
  useEffect(() => {
    let cancelled = false;
    const uid = user?.uid;
    if (!uid) {
      promptedUidRef.current = null;
      return;
    }
    if (!auth?.currentUser) return;

    (async () => {
      try {
        const data = (await authFetch('/api/auth/2fa/status')) as TwoFactorStatus;
        if (cancelled) return;
        setStatus(data);

        if (data.enabled && !data.verified) {
          setVerifyMode(data.method === 'email' ? 'email' : 'totp');
          setCode('');
          setError('');
          setEmailSentMsg('');
          setVerifyOpen(true);
          setPromptOpen(false);
        } else {
          setVerifyOpen(false);
        }
      } catch {
        // หากตรวจสถานะไม่ได้ (เช่น local dev ไม่มี service account) ไม่บล็อกการใช้งาน
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [user, authFetch]);

  // แสดงหน้าต่างชวนตั้งค่า 2FA (แบบเลือกข้ามไปตั้งค่าทีหลังได้) หลังโปรไฟล์พร้อมแล้ว
  const profileReady = Boolean(user && userData && isProfileComplete(userData));
  useEffect(() => {
    if (
      !user?.uid ||
      !status ||
      status.enabled ||
      !status.shouldPromptSetup ||
      suppressPrompt ||
      !profileReady ||
      setupOpen ||
      verifyOpen
    ) {
      return;
    }
    if (promptedUidRef.current === user.uid) return;

    const timer = window.setTimeout(() => {
      promptedUidRef.current = user.uid;
      setPromptOpen(true);
    }, 900);
    return () => window.clearTimeout(timer);
  }, [user?.uid, status, suppressPrompt, profileReady, setupOpen, verifyOpen]);

  // นับถอยหลังขอรหัส Email OTP ซ้ำ
  useEffect(() => {
    if (resendCooldown <= 0) return;
    const t = window.setInterval(() => {
      setResendCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(t);
  }, [resendCooldown]);

  const sendLoginEmailOtp = useCallback(async () => {
    setBusy(true);
    setError('');
    try {
      const data = await authFetch('/api/auth/2fa/challenge', { method: 'POST' });
      const fallbackEmail = status?.email || 'อีเมลของคุณ';
      setEmailSentMsg(`ส่งรหัส 6 หลักไปที่ ${data.maskedEmail || fallbackEmail} แล้ว`);
      setResendCooldown(45);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'ส่งรหัส OTP ไม่สำเร็จ');
    } finally {
      setBusy(false);
    }
  }, [authFetch, status]);

  // ส่ง OTP อัตโนมัติครั้งแรกเมื่อผู้ใช้เปิดเฉพาะวิธี Email OTP
  const autoSentEmailRef = useRef(false);
  useEffect(() => {
    if (verifyOpen && verifyMode === 'email' && !autoSentEmailRef.current && status?.method === 'email') {
      autoSentEmailRef.current = true;
      void sendLoginEmailOtp();
    }
    if (!verifyOpen) {
      autoSentEmailRef.current = false;
    }
  }, [verifyOpen, verifyMode, status?.method, sendLoginEmailOtp]);

  const handleVerifySubmit = async () => {
    const cleaned = verifyMode === 'recovery' ? code.trim() : code.replace(/\s|-/g, '');
    if (!cleaned) {
      setError('กรุณากรอกรหัสยืนยัน');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await authFetch('/api/auth/2fa/verify', {
        method: 'POST',
        body: JSON.stringify({
          mode: verifyMode,
          code: cleaned,
          rememberDevice,
        }),
      });
      setVerifyOpen(false);
      setStatus((prev) => (prev ? { ...prev, verified: true } : prev));
      enqueueSnackbar('ยืนยันตัวตนสองชั้นสำเร็จ ยินดีต้อนรับกลับมา!', { variant: 'success' });
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'รหัสยืนยันไม่ถูกต้อง กรุณาลองใหม่');
    } finally {
      setBusy(false);
    }
  };

  const handlePromptAction = async (action: 'later' | 'dismiss') => {
    setPromptOpen(false);
    setStatus((prev) => (prev ? { ...prev, shouldPromptSetup: false } : prev));
    try {
      await authFetch('/api/auth/2fa/prompt-preference', {
        method: 'POST',
        body: JSON.stringify({ action }),
      });
      enqueueSnackbar(
        action === 'later'
          ? 'รับทราบ! สามารถกลับมาเปิด 2FA ได้ทุกเมื่อในเมนูโปรไฟล์'
          : 'ปิดการแจ้งเตือนอัตโนมัติแล้ว (เปิด 2FA เองได้ในตั้งค่าโปรไฟล์)',
        { variant: 'info' }
      );
    } catch {
      /* ignore */
    }
  };

  if (!user) return null;

  const canUseTotp = status?.method === 'totp' || status?.method === 'both';
  const canUseEmail = status?.method === 'email' || status?.method === 'both';

  return (
    <>
      {/* 1. Modal ชวนตั้งค่า 2FA หลังล็อกอิน (ถามทีหลังได้) */}
      <Dialog
        open={promptOpen}
        onOpenChange={(o) => {
          if (!o) void handlePromptAction('later');
        }}
      >
        <DialogContent className="rounded-3xl sm:max-w-md">
          <div className="flex flex-col items-center pt-1 text-center">
            <div className="mb-3 flex h-20 w-20 items-center justify-center rounded-3xl bg-primary/10">
              <SccMascot mood="info" className="h-18 w-18" />
            </div>
            <DialogHeader className="space-y-1.5 text-center sm:text-center">
              <DialogTitle className="font-display text-lg font-extrabold">
                เพิ่มการยืนยันตัวตนสองชั้น (2FA) ไหม?
              </DialogTitle>
              <DialogDescription className="text-sm leading-relaxed">
                ช่วยปกป้องบัญชีของคุณด้วยแอป <strong>Authenticator (QR)</strong> หรือ{' '}
                <strong>รหัส OTP ทางอีเมล</strong> — ยังไม่สะดวกตอนนี้ก็ข้ามไปตั้งค่าทีหลังในเมนูโปรไฟล์ได้ครับ
              </DialogDescription>
            </DialogHeader>
          </div>

          <div className="mt-2 space-y-2">
            <Button
              className="h-11 w-full rounded-xl font-bold"
              onClick={() => {
                setPromptOpen(false);
                setSetupOpen(true);
              }}
            >
              <ShieldCheck className="h-4 w-4" />
              ตั้งค่า 2FA เลยตอนนี้
            </Button>
            <Button
              variant="outline"
              className="h-10 w-full rounded-xl font-semibold"
              onClick={() => void handlePromptAction('later')}
            >
              <Clock className="h-4 w-4" />
              ไว้ตั้งค่าทีหลัง (เตือนอีกทีใน 7 วัน)
            </Button>
            <button
              type="button"
              onClick={() => void handlePromptAction('dismiss')}
              className="w-full py-1.5 text-center text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
            >
              ไม่ต้องถามอีก (ตั้งค่าเองภายหลังในโปรไฟล์ได้)
            </button>
          </div>
        </DialogContent>
      </Dialog>

      {/* 2. Modal บังคับยืนยัน 2FA เมื่อผู้ใช้เปิดใช้งานไว้ */}
      <Dialog open={verifyOpen} onOpenChange={() => {}}>
        <DialogContent
          className="rounded-3xl sm:max-w-md [&>button]:hidden"
          onEscapeKeyDown={(e) => e.preventDefault()}
          onInteractOutside={(e) => e.preventDefault()}
        >
          <div className="flex flex-col items-center text-center">
            <div className="mb-3 flex h-20 w-20 items-center justify-center rounded-3xl bg-violet-500/12">
              <SccMascot mood="locked" className="h-18 w-18" />
            </div>
            <DialogHeader className="space-y-1 text-center sm:text-center">
              <DialogTitle className="font-display text-lg font-extrabold">
                ยืนยันตัวตนสองชั้น (2FA)
              </DialogTitle>
              <DialogDescription className="text-xs sm:text-sm">
                กรุณายืนยันรหัสเพื่อเข้าใช้งานบัญชี <strong>{user.email}</strong>
              </DialogDescription>
            </DialogHeader>
          </div>

          {/* สลับวิธีรับรหัส */}
          <div className="flex flex-wrap justify-center gap-1.5">
            {canUseTotp && (
              <Button
                type="button"
                size="sm"
                variant={verifyMode === 'totp' ? 'default' : 'outline'}
                className="rounded-xl text-xs"
                onClick={() => {
                  setVerifyMode('totp');
                  setCode('');
                  setError('');
                }}
              >
                <Smartphone className="h-3.5 w-3.5" />
                Authenticator
              </Button>
            )}
            {canUseEmail && (
              <Button
                type="button"
                size="sm"
                variant={verifyMode === 'email' ? 'default' : 'outline'}
                className="rounded-xl text-xs"
                onClick={() => {
                  setVerifyMode('email');
                  setCode('');
                  setError('');
                }}
              >
                <Mail className="h-3.5 w-3.5" />
                Email OTP
              </Button>
            )}
            <Button
              type="button"
              size="sm"
              variant={verifyMode === 'recovery' ? 'default' : 'outline'}
              className="rounded-xl text-xs"
              onClick={() => {
                setVerifyMode('recovery');
                setCode('');
                setError('');
              }}
            >
              <KeyRound className="h-3.5 w-3.5" />
              รหัสกู้คืน
            </Button>
          </div>

          {error && (
            <Alert variant="destructive">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}

          {verifyMode === 'email' && (
            <div className="flex flex-col items-center gap-2 rounded-2xl border border-border bg-muted/35 p-3 text-center">
              <p className="text-xs text-muted-foreground">
                {emailSentMsg || `กดปุ่มด้านล่างเพื่อส่งรหัส 6 หลักไปยัง ${status?.email || user.email}`}
              </p>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={busy || resendCooldown > 0}
                onClick={() => void sendLoginEmailOtp()}
              >
                {resendCooldown > 0
                  ? `ส่งรหัสใหม่ได้ใน ${resendCooldown} วินาที`
                  : emailSentMsg
                    ? 'ส่งรหัส OTP อีกครั้ง'
                    : 'ส่งรหัส OTP ทางอีเมล'}
              </Button>
            </div>
          )}

          <div className="space-y-2">
            <Label htmlFor="mfa-verify-input" className="text-xs font-bold text-muted-foreground">
              {verifyMode === 'totp'
                ? 'รหัส 6 หลักจากแอป Authenticator'
                : verifyMode === 'email'
                  ? 'รหัส OTP 6 หลักที่ส่งไปยังอีเมล'
                  : 'รหัสกู้คืน 8 ตัวอักษร (เช่น ABCD-EFGH)'}
            </Label>
            <Input
              id="mfa-verify-input"
              inputMode={verifyMode === 'recovery' ? 'text' : 'numeric'}
              autoComplete="one-time-code"
              maxLength={verifyMode === 'recovery' ? 12 : 6}
              placeholder={verifyMode === 'recovery' ? 'XXXX-XXXX' : '000000'}
              value={code}
              onChange={(e) =>
                setCode(
                  verifyMode === 'recovery'
                    ? e.target.value.toUpperCase()
                    : e.target.value.replace(/\D/g, '').slice(0, 6)
                )
              }
              onKeyDown={(e) => {
                if (e.key === 'Enter') void handleVerifySubmit();
              }}
              className="h-12 text-center font-mono text-xl font-extrabold tracking-[0.3em]"
            />
          </div>

          <label className="flex cursor-pointer items-center gap-2.5 text-xs text-muted-foreground">
            <Checkbox
              checked={rememberDevice}
              onCheckedChange={(v) => setRememberDevice(Boolean(v))}
            />
            <span>จดจำอุปกรณ์นี้ไว้ 30 วัน (ไม่ต้องกรอก 2FA ซ้ำบนเบราว์เซอร์นี้)</span>
          </label>

          <DialogFooter className="flex-col gap-2 sm:flex-col">
            <Button
              className="h-11 w-full rounded-xl font-bold"
              disabled={busy || !code.trim()}
              onClick={() => void handleVerifySubmit()}
            >
              {busy ? <Spinner size="sm" className="text-primary-foreground" /> : <ShieldCheck className="h-4 w-4" />}
              ยืนยันเข้าสู่ระบบ
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="w-full text-xs text-muted-foreground"
              onClick={() => {
                setVerifyOpen(false);
                void logout();
              }}
            >
              <LogOut className="h-3.5 w-3.5" />
              ออกจากระบบ / เปลี่ยนบัญชี
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 3. Modal จัดการตั้งค่า 2FA */}
      <TwoFactorSetupDialog
        open={setupOpen}
        onOpenChange={setSetupOpen}
        onStatusChanged={(next) => {
          if (next) setStatus(next);
        }}
      />
    </>
  );
}
