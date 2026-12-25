// src/app/admin/App.tsx
'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import dynamic from 'next/dynamic';

import AdminLogin from '../../components/AdminLogin';
import AdminShellSkeleton from '../../components/admin/AdminShellSkeleton';

import { onAuthStateChanged, User, signOut } from 'firebase/auth';
import { adminAuth as auth } from '../../lib/firebaseAdminClient';
import { subscribeRealtimeChannels } from '@/lib/realtimeClient';
import { RealtimeChannel } from '@/lib/realtimeChannels';
import type { AdminProfile, AdminRole } from '../../types/admin';
import { ROLE_PERMISSIONS, normalizeDepartment } from '../../types/admin';

import useAdminSession, { endSession, getSession } from '../../lib/useAdminSession';
import { useSnackbar } from '@/lib/toast';

const AdminMain = dynamic(() => import('../../components/admin/AdminMain'), {
  ssr: false,
  loading: () => <AdminShellSkeleton />,
});

// ✅ รายการหน้าที่อนุญาต (รองรับทั้ง 5 หมวดใหม่และ key เดิมใน localStorage)
const VALID_SECTIONS = [
  'dashboard',
  'activities',
  'activity-list',
  'qr-generator',
  'short-links',
  'signup-forms',
  'checkin',
  'users',
  'team-settings',
  'admin-management',
  'reports',
  'registration-history',
  'survey-results',
  'settings',
  'profile',
] as const;
type InitialSection = typeof VALID_SECTIONS[number];

const clamp = (n?: number) =>
  typeof n === 'number' ? Math.max(0, Math.min(100, n)) : undefined;

const toDateOr = (v: unknown, fallback: Date): Date => {
  if (!v) return fallback;
  if (v instanceof Date) return v;
  const obj = v as { toDate?: () => Date };
  if (typeof obj.toDate === 'function') return obj.toDate();
  if (typeof v === 'string' || typeof v === 'number') {
    const d = new Date(v);
    if (!Number.isNaN(d.getTime())) return d;
  }
  return fallback;
};

const normalizeAdmin = (a: AdminProfile): AdminProfile => ({
  ...a,
  permissions: Array.isArray(a.permissions) ? a.permissions : [],
  firstName: a.firstName ?? '',
  lastName: a.lastName ?? '',
  displayName: a.displayName ?? `${a.firstName ?? ''} ${a.lastName ?? ''}`.trim(),
  profileImage: a.profileImage,
  profileImagePosX: clamp(a.profileImagePosX) ?? 50,
  profileImagePosY: clamp(a.profileImagePosY) ?? 50,
});

function App() {
  const { enqueueSnackbar } = useSnackbar();

  const [currentAdmin, setCurrentAdmin] = useState<AdminProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [authChecked, setAuthChecked] = useState(false);

  const initialSection = useMemo<InitialSection | undefined>(() => {
    if (typeof window === 'undefined') return undefined;
    try {
      const raw = localStorage.getItem('admin:lastSection') ?? '';
      return (VALID_SECTIONS as readonly string[]).includes(raw) ? (raw as InitialSection) : undefined;
    } catch {
      return undefined;
    }
  }, []);

  const { end } = useAdminSession({
    minutes: 30,
    enabled: !!currentAdmin,
    onExpire: async () => {
      try { await signOut(auth); } catch { /* ignore */ }
      endSession();
      setCurrentAdmin(null);
      enqueueSnackbar('เซสชันหมดเวลา • ออกจากระบบอัตโนมัติ', { variant: 'warning' });
    },
  });

  useEffect(() => {
    let unsubLive: (() => void) | null = null;
    let activeSeq = 0;

    const applyAdminDoc = (user: User, d: Record<string, unknown>) => {
      if (d.isActive === false) {
        setCurrentAdmin(null);
        setAuthChecked(true);
        setLoading(false);
        void signOut(auth).catch(() => {});
        return;
      }

      const rawRole = String(d.role || 'viewer');
      const mappedRole = (rawRole === 'admin' ? 'department_admin' : rawRole) as AdminRole;

      setCurrentAdmin((prev) => {
        const nextEmail = (typeof d.email === 'string' ? d.email : undefined) ?? prev?.email ?? user.email ?? '';
        const nextDisplayName = (typeof d.displayName === 'string' ? d.displayName : undefined) ?? prev?.displayName ?? user.displayName ?? '';
        const nextFirstName = (typeof d.firstName === 'string' ? d.firstName : undefined) ?? prev?.firstName ?? '';
        const nextLastName = (typeof d.lastName === 'string' ? d.lastName : undefined) ?? prev?.lastName ?? '';
        const nextDept = normalizeDepartment((typeof d.department === 'string' ? d.department : undefined) ?? prev?.department);
        const nextPerms = Array.isArray(d.permissions)
          ? (d.permissions as AdminProfile['permissions'])
          : (prev?.permissions?.length ? prev.permissions : (ROLE_PERMISSIONS[mappedRole] ?? []));
        const nextImage = (typeof d.profileImage === 'string' ? d.profileImage : undefined) ?? prev?.profileImage;
        const nextX = clamp(typeof d.profileImagePosX === 'number' ? d.profileImagePosX : undefined) ?? prev?.profileImagePosX ?? 50;
        const nextY = clamp(typeof d.profileImagePosY === 'number' ? d.profileImagePosY : undefined) ?? prev?.profileImagePosY ?? 50;

        if (
          prev &&
          prev.uid === user.uid &&
          prev.email === nextEmail &&
          prev.displayName === nextDisplayName &&
          prev.firstName === nextFirstName &&
          prev.lastName === nextLastName &&
          prev.department === nextDept &&
          prev.role === mappedRole &&
          prev.profileImage === nextImage &&
          prev.profileImagePosX === nextX &&
          prev.profileImagePosY === nextY &&
          JSON.stringify(prev.permissions) === JSON.stringify(nextPerms)
        ) {
          return prev;
        }

        const now = new Date();
        return normalizeAdmin({
          uid: user.uid,
          email: nextEmail,
          displayName: nextDisplayName,
          firstName: nextFirstName,
          lastName: nextLastName,
          department: nextDept,
          role: mappedRole,
          isActive: true,
          lastLoginAt: toDateOr(d.lastLoginAt ?? d.lastLogin, now),
          createdAt: toDateOr(d.createdAt, now),
          permissions: nextPerms,
          updatedAt: toDateOr(d.updatedAt, now),
          profileImage: nextImage,
          profileImagePosX: nextX,
          profileImagePosY: nextY,
        });
      });

      setAuthChecked(true);
      setLoading(false);
    };

    const loadAdminFromApi = async (user: User, seq: number, forceRefresh = false) => {
      try {
        const token = await user.getIdToken(forceRefresh);
        if (seq !== activeSeq) return;
        const res = await fetch('/api/admin/me', {
          headers: { Authorization: `Bearer ${token}` },
          cache: 'no-store',
        });
        if (seq !== activeSeq) return;

        if (res.status === 401 && !forceRefresh) {
          await loadAdminFromApi(user, seq, true);
          return;
        }

        const body = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          code?: string;
          admin?: Record<string, unknown>;
        };
        if (seq !== activeSeq) return;

        if (res.ok && body.ok && body.admin) {
          applyAdminDoc(user, body.admin);
          return;
        }

        if (res.status === 403) {
          setCurrentAdmin(null);
          setAuthChecked(true);
          setLoading(false);
          if (body.code === 'ADMIN_DISABLED') {
            void signOut(auth).catch(() => {});
          }
          return;
        }

        throw new Error(`HTTP ${res.status}`);
      } catch {
        if (seq !== activeSeq) return;
        // Emergency fallback ไป Firestore เฉพาะเมื่อ /api/admin/me มีปัญหา 5xx/เครือข่าย
        try {
          const [{ doc, getDoc }, { adminDb }] = await Promise.all([
            import('firebase/firestore'),
            import('../../lib/firebaseAdminClient'),
          ]);
          if (seq !== activeSeq) return;
          const snap = await getDoc(doc(adminDb, 'adminUsers', user.uid));
          if (seq !== activeSeq) return;
          if (!snap.exists()) {
            setCurrentAdmin(null);
            setAuthChecked(true);
            setLoading(false);
            return;
          }
          applyAdminDoc(user, snap.data() as Record<string, unknown>);
        } catch {
          if (seq !== activeSeq) return;
          setCurrentAdmin(null);
          setAuthChecked(true);
          setLoading(false);
        }
      }
    };

    const unsubscribe = onAuthStateChanged(auth, (user: User | null) => {
      unsubLive?.();
      unsubLive = null;
      const seq = ++activeSeq;

      if (!user) {
        setCurrentAdmin(null);
        setAuthChecked(true);
        setLoading(false);
        return;
      }

      // โหลดโปรไฟล์แอดมินทันทีผ่าน /api/admin/me (Postgres < 1 ms บนฐาน)
      void loadAdminFromApi(user, seq);

      // ฟังสัญญาณ SSE หากสิทธิ์/โปรไฟล์แอดมินคนนี้เปลี่ยนหรือถูกปิดใช้งาน → อัปเดตทันที
      unsubLive = subscribeRealtimeChannels(
        [RealtimeChannel.adminUser(user.uid), RealtimeChannel.adminUsers],
        () => {
          if (seq === activeSeq) void loadAdminFromApi(user, seq);
        }
      );
    });

    return () => {
      activeSeq += 1;
      unsubLive?.();
      unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (!currentAdmin && !auth.currentUser) {
      const s = getSession();
      if (s) endSession();
    }
  }, [currentAdmin]);

  const handleLoginSuccess = useCallback((profile: AdminProfile) => {
    setCurrentAdmin(normalizeAdmin(profile));
  }, []);

  const handleLogout = useCallback(async () => {
    try { await signOut(auth); } catch { /* ignore */ }
    end();
    endSession();
    setCurrentAdmin(null);
  }, [end]);

  if (loading || !authChecked) {
    return <AdminShellSkeleton />;
  }

  return (
    <>
      {currentAdmin ? (
        <AdminMain currentAdmin={currentAdmin} onLogout={handleLogout} initialSection={initialSection} />
      ) : (
        <AdminLogin onLoginSuccess={handleLoginSuccess} />
      )}
    </>
  );
}

export default App;
