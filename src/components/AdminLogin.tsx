// src/components/AdminLogin.tsx
'use client';

import React, { useState } from 'react';
import { BarChart3, CalendarCheck2, Lock, QrCode, ShieldCheck } from 'lucide-react';
import { BrandLogo } from '@/components/BrandMark';
import { useSnackbar } from '@/lib/toast';

import { adminAuth as auth } from '@/lib/firebaseAdminClient';
import { signOut } from 'firebase/auth';
import { signInAdmin, type AdminSignInProvider } from '@/lib/adminFirebase';
import { startSession } from '@/lib/useAdminSession';

import type { AdminProfile } from '@/types/admin';

import { Alert, AlertDescription } from '@/components/ui/alert';
import { AuthProviderButtons } from '@/components/auth/AuthProviderButtons';
import ThemeToggle from '@/components/common/ThemeToggle';
import AuroraBackground from '@/components/graphics/AuroraBackground';
import ScienceOrbit from '@/components/graphics/ScienceOrbit';

type Props = {
  onLoginSuccess: (adminUser: AdminProfile) => void;
};

const FEATURES = [
  { icon: CalendarCheck2, title: 'จัดการกิจกรรม', desc: 'สร้าง เปิด-ปิดรับ และตั้งค่ารอบได้ในที่เดียว' },
  { icon: QrCode, title: 'QR เช็กอิน', desc: 'Dynamic QR ป้องกันการส่งต่อลิงก์' },
  { icon: BarChart3, title: 'สถิติแบบเรียลไทม์', desc: 'ติดตามผู้เข้าร่วมและแบบประเมิน' },
];

const AdminLogin: React.FC<Props> = ({ onLoginSuccess }) => {
  const { enqueueSnackbar } = useSnackbar();
  const [busyProvider, setBusyProvider] = useState<AdminSignInProvider | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const parseFirebaseError = (code?: string, message?: string) => {
    if (!code) return message || 'ไม่สามารถเข้าสู่ระบบได้';
    if (code.includes('popup-closed-by-user')) return 'คุณปิดหน้าต่างล็อกอินก่อนเสร็จสิ้น';
    if (code.includes('cancelled-popup-request')) return 'มีหน้าต่างล็อกอินกำลังทำงานอยู่';
    if (code.includes('network-request-failed')) return 'เครือข่ายมีปัญหา กรุณาลองใหม่';
    if (code.includes('account-exists-with-different-credential'))
      return 'อีเมลนี้ผูกกับอีกช่องทางหนึ่งอยู่ — กรุณาเข้าสู่ระบบด้วยช่องทางที่เคยลงทะเบียนไว้';
    return message || 'ไม่สามารถเข้าสู่ระบบได้';
  };

  const handleAdminLogin = async (
    method: AdminSignInProvider,
    opts?: { loginHint?: string; fast?: boolean }
  ) => {
    setErr(null);
    setBusyProvider(method);
    try {
      const data = await signInAdmin(method, opts);
      startSession(data.uid, 30);
      enqueueSnackbar(`ยินดีต้อนรับ ${data.displayName} (${data.role})`, { variant: 'success' });
      onLoginSuccess(data);
    } catch (e: unknown) {
      console.error(e);
      const errObj = e as { code?: string; message?: string } | null;
      let msg: string;
      if (errObj?.message === 'NOT_ADMIN') {
        msg = 'บัญชีนี้ยังไม่ได้รับอนุญาตให้เป็นผู้ดูแลระบบ';
      } else if (errObj?.message === 'ADMIN_DISABLED') {
        msg = 'บัญชีผู้ดูแลระบบนี้ถูกปิดการใช้งาน';
      } else {
        msg = parseFirebaseError(errObj?.code, errObj?.message);
      }
      setErr(msg);
      enqueueSnackbar(msg, { variant: 'error' });
      try { await signOut(auth); } catch { /* ignore sign-out error */ }
    } finally {
      setBusyProvider(null);
    }
  };

  return (
    <div className="relative flex min-h-screen bg-slate-50 dark:bg-[hsl(var(--background))]">
      <div className="absolute right-4 top-4 z-20">
        <ThemeToggle appearance="plain" />
      </div>

      {/* ฝั่งซ้าย: กราฟิกแบรนด์ (ซ่อนบนมือถือ) */}
      <section className="relative isolate hidden w-[48%] max-w-[720px] flex-col justify-between overflow-hidden bg-[#060b17] p-10 text-white lg:flex xl:p-14">
        <AuroraBackground variant="hero" />
        <ScienceOrbit
          tone="light"
          className="absolute -right-16 top-1/2 h-[420px] w-[420px] -translate-y-1/2 animate-float-slow opacity-70"
        />
        <div className="absolute -left-20 bottom-24 h-64 w-64 animate-spin-slower rounded-full border border-dashed border-white/15" />

        <div className="relative flex animate-fade-down items-center gap-3">
          <BrandLogo size={44} tone="light" />
          <div>
            <p className="text-sm font-extrabold tracking-[0.08em]">SCC EVENT</p>
            <p className="text-xs text-white/60">Admin Console · ชุมนุมคอมพิวเตอร์ ม.อ.</p>
          </div>
        </div>

        <div className="relative max-w-md">
          <h2 className="animate-fade-up font-display text-4xl font-bold leading-tight tracking-tight xl:text-5xl">
            ศูนย์ควบคุม
            <br />
            <span className="text-gradient-brand animate-gradient-x">กิจกรรมของคุณ</span>
          </h2>
          <p className="mt-4 animate-fade-up text-base text-white/65 [animation-delay:120ms]">
            จัดการการลงทะเบียน ติดตามผู้เข้าร่วม และวิเคราะห์ผลได้ครบในที่เดียว
          </p>

          <ul className="stagger mt-8 space-y-3">
            {FEATURES.map((f, i) => (
              <li
                key={f.title}
                style={{ '--i': i + 3 } as React.CSSProperties}
                className="flex items-start gap-3 rounded-2xl border border-white/10 bg-white/[0.04] p-3.5 backdrop-blur-md"
              >
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/10">
                  <f.icon className="h-[18px] w-[18px] text-cyan-300" />
                </div>
                <div>
                  <p className="text-sm font-bold">{f.title}</p>
                  <p className="text-xs text-white/55">{f.desc}</p>
                </div>
              </li>
            ))}
          </ul>
        </div>

        <p className="relative text-xs text-white/40">© {new Date().getFullYear()} Prince of Songkla University</p>
      </section>

      {/* ฝั่งขวา: ฟอร์มล็อกอิน */}
      <section className="relative isolate flex flex-1 items-center justify-center overflow-hidden px-4 py-12">
        <AuroraBackground className="lg:opacity-60" />

        <div className="relative w-full max-w-md animate-scale-in">
          <div className="rounded-3xl border border-slate-200/80 bg-white/85 p-8 shadow-[0_30px_80px_-30px_rgba(10,107,207,0.35)] backdrop-blur-xl dark:border-white/[0.08] dark:bg-[hsl(var(--card)/0.85)] sm:p-10">
            <div className="mb-8 text-center">
              <div className="relative mx-auto mb-5 flex h-20 w-20 items-center justify-center">
                <span className="absolute inset-0 animate-pulse-ring rounded-3xl text-primary" />
                <div className="relative flex h-16 w-16 animate-float items-center justify-center rounded-2xl bg-brand-gradient shadow-[0_14px_30px_-10px_rgba(10,107,207,0.7)]">
                  <Lock className="h-7 w-7 text-white" />
                </div>
              </div>
              <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-50">
                เข้าสู่ระบบผู้ดูแล
              </h1>
              <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">
                ใช้บัญชีที่ได้รับสิทธิ์ในระบบเท่านั้น
              </p>
            </div>

            {err && (
              <Alert variant="destructive" className="mb-6 animate-[wiggle_0.5s_ease-in-out]">
                <AlertDescription>{err}</AlertDescription>
              </Alert>
            )}

            <AuthProviderButtons
              providers={{ microsoft: true, google: true }}
              accountScope="admin"
              busyProvider={busyProvider}
              onMicrosoft={(opts) => handleAdminLogin('microsoft', opts)}
              onGoogle={(opts) => handleAdminLogin('google', opts)}
              microsoftLabel="เข้าสู่ระบบด้วย PSU Microsoft"
              googleLabel="เข้าสู่ระบบด้วย Google"
            />

            <div className="mt-6 flex items-center justify-center gap-2 text-xs text-muted-foreground">
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-500" />
              เซสชันหมดอายุอัตโนมัติเมื่อไม่ได้ใช้งาน 30 นาที
            </div>
          </div>
        </div>
      </section>
    </div>
  );
};

export default AdminLogin;
