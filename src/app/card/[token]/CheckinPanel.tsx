'use client';

import { useEffect, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { CheckCircle2, ScanLine, Undo2 } from 'lucide-react';
import { adminAuth } from '@/lib/firebaseAdminClient';
import { formatThai } from '@/lib/datetime';
import { Button } from '@/components/ui/button';

/** ส่วนสำหรับทีมงาน: แสดงเฉพาะเมื่อเข้าสู่ระบบแอดมินไว้ในเบราว์เซอร์นี้ */
export default function CheckinPanel({ token, initialCheckedInAt }: { token: string; initialCheckedInAt: string | null }) {
  const [user, setUser] = useState<User | null>(null);
  const [at, setAt] = useState(initialCheckedInAt);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => (adminAuth ? onAuthStateChanged(adminAuth, setUser) : undefined), []);
  if (!user) return null;

  const call = async (method: 'POST' | 'DELETE') => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/event-card/${encodeURIComponent(token)}/checkin`, {
        method,
        headers: { Authorization: `Bearer ${await user.getIdToken()}` },
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || `HTTP ${res.status}`);
      setAt(json.checkedInAt ?? null);
      if (method === 'POST' && 'vibrate' in navigator) navigator.vibrate?.(60);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mt-4 border-t border-border pt-4">
      <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">สำหรับทีมงาน</p>
      {at ? (
        <div className="flex items-center justify-between gap-3">
          <p className="flex items-center gap-2 text-sm font-semibold text-emerald-600 dark:text-emerald-400">
            <CheckCircle2 className="h-5 w-5" />
            เช็กอินแล้ว {formatThai(new Date(at), { timeStyle: 'short' })}
          </p>
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => call('DELETE')}>
            <Undo2 className="h-4 w-4" /> ยกเลิก
          </Button>
        </div>
      ) : (
        <Button className="motion-trigger w-full" size="lg" disabled={busy} onClick={() => call('POST')}>
          <ScanLine className="mi mi-pulse h-5 w-5" />
          {busy ? 'กำลังเช็กอิน…' : 'เช็กอินผู้ถือบัตร'}
        </Button>
      )}
      {error && <p className="mt-2 text-sm text-rose-600 dark:text-rose-400">{error}</p>}
    </div>
  );
}
