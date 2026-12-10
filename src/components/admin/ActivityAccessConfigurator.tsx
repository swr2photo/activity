'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  ClipboardCheck,
  GraduationCap,
  Link2,
  Plus,
  ShieldCheck,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { adminAuth } from '@/lib/firebaseAdminClient';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import {
  describeActivityAccessRules,
  normalizeActivityAccessRules,
  parseAccessIdentityList,
  type ActivityAccessRules,
  type ActivityAudience,
} from '@/lib/activityEligibility';
import { firstYearCohort, yearLabel } from './signup/shared';

type SignupFormLite = {
  id: string;
  slug: string;
  title: string;
  eventKey: string | null;
  linkedActivityCode?: string | null;
  role: string;
  activeCount?: number;
};

const AUDIENCE_OPTIONS: Array<{ value: ActivityAudience; label: string; hint: string }> = [
  { value: 'all', label: 'ทุกคน', hint: 'ตามสวิตช์ Login มหาลัยด้านบน' },
  { value: 'psu_student', label: 'เฉพาะนักศึกษา ม.อ.', hint: 'บัญชีรหัสนักศึกษา @psu.ac.th' },
  { value: 'psu_all', label: 'นักศึกษา + บุคลากร ม.อ.', hint: 'บัญชี @psu.ac.th ทุกประเภท' },
  { value: 'external', label: 'เฉพาะบุคคลภายนอก', hint: 'ไม่ใช่บัญชี @psu.ac.th' },
];

/**
 * ตัวตั้งค่าสิทธิ์ผู้ลงทะเบียนเข้าร่วมกิจกรรม:
 * - กำหนดได้ว่าต้องเป็นคนที่สมัครเข้าร่วมงานล่วงหน้ามาก่อนหรือไม่ (เลือกฟอร์ม/งานได้)
 * - กำหนดกลุ่มผู้ใช้, ชั้นปี/รุ่น, รายชื่อทะเบียนนักศึกษา, และข้อยกเว้นรายบุคคล (Walk-in / ห้ามลงทะเบียน)
 */
export default function ActivityAccessConfigurator({
  activityCode,
  requiresUniversityLogin,
  value,
  onChange,
}: {
  activityCode?: string;
  requiresUniversityLogin?: boolean;
  value: ActivityAccessRules;
  onChange: (next: ActivityAccessRules) => void;
}) {
  const rules = useMemo(() => normalizeActivityAccessRules(value), [value]);
  const [forms, setForms] = useState<SignupFormLite[]>([]);
  const [customPrefix, setCustomPrefix] = useState('');
  const [showExceptions, setShowExceptions] = useState(
    () => rules.allowList.length > 0 || rules.denyList.length > 0
  );

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const token = await adminAuth.currentUser?.getIdToken();
        const res = await fetch('/api/admin/signup-forms', {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
          cache: 'no-store',
        });
        if (!res.ok) return;
        const json = await res.json().catch(() => ({}));
        if (alive && Array.isArray(json.forms)) {
          setForms(json.forms as SignupFormLite[]);
        }
      } catch {
        // ignore if admin lacks signup form permission
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  const set = (patch: Partial<ActivityAccessRules>) => onChange({ ...rules, ...patch });

  const normalizedActCode = (activityCode || '').trim().toUpperCase();
  const linkedForms = useMemo(() => {
    if (!normalizedActCode) return [];
    const direct = forms.filter((f) => (f.linkedActivityCode || '').toUpperCase() === normalizedActCode);
    const eventKeys = new Set(direct.map((f) => f.eventKey).filter(Boolean) as string[]);
    return forms.filter(
      (f) =>
        (f.linkedActivityCode || '').toUpperCase() === normalizedActCode ||
        (f.eventKey && eventKeys.has(f.eventKey))
    );
  }, [forms, normalizedActCode]);

  const eventKeys = useMemo(
    () => Array.from(new Set(forms.map((f) => f.eventKey).filter(Boolean) as string[])),
    [forms]
  );

  const selectedFormTitles = useMemo(() => {
    if (!rules.requirePreSignup) return [];
    if (rules.preSignupFormIds.length > 0) {
      const setIds = new Set(rules.preSignupFormIds);
      return forms.filter((f) => setIds.has(f.id)).map((f) => f.title);
    }
    if (rules.preSignupEventKey) {
      return forms.filter((f) => f.eventKey === rules.preSignupEventKey).map((f) => f.title);
    }
    return linkedForms.map((f) => f.title);
  }, [forms, linkedForms, rules.preSignupEventKey, rules.preSignupFormIds, rules.requirePreSignup]);

  const summary = useMemo(
    () =>
      describeActivityAccessRules(rules, {
        requiresUniversityLogin,
        formTitles: selectedFormTitles,
      }),
    [rules, requiresUniversityLogin, selectedFormTitles]
  );

  const y1 = firstYearCohort();
  const presetPrefixes = useMemo(() => {
    const base = [String(y1), String(y1 - 1), String(y1 - 2), String(y1 - 3)];
    return Array.from(new Set([...base, ...rules.allowedPrefixes])).sort((a, b) => Number(b) - Number(a));
  }, [y1, rules.allowedPrefixes]);

  const togglePrefix = (p: string) => {
    const has = rules.allowedPrefixes.includes(p);
    set({
      allowedPrefixes: has
        ? rules.allowedPrefixes.filter((x) => x !== p)
        : [...rules.allowedPrefixes, p],
    });
  };

  const addCustomPrefix = () => {
    const clean = customPrefix.trim().replace(/\D/g, '').slice(0, 6);
    if (!clean) return;
    if (!rules.allowedPrefixes.includes(clean)) {
      set({ allowedPrefixes: [...rules.allowedPrefixes, clean] });
    }
    setCustomPrefix('');
  };

  const toggleFormId = (id: string) => {
    const has = rules.preSignupFormIds.includes(id);
    set({
      preSignupEventKey: null,
      preSignupFormIds: has
        ? rules.preSignupFormIds.filter((x) => x !== id)
        : [...rules.preSignupFormIds, id],
    });
  };

  const preSignupScopeMode: 'auto' | 'event' | 'forms' =
    rules.preSignupFormIds.length > 0 ? 'forms' : rules.preSignupEventKey ? 'event' : 'auto';

  return (
    <div className="col-span-12 space-y-4 rounded-2xl border border-border bg-muted/25 p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex items-start gap-2.5">
          <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
            <ShieldCheck className="h-4 w-4" />
          </span>
          <div>
            <p className="text-sm font-bold text-foreground">สิทธิ์ผู้ลงทะเบียนเข้าร่วมกิจกรรม</p>
            <p className="text-xs text-muted-foreground">
              กำหนดได้ว่าต้องเป็นผู้ที่สมัครเข้าร่วมงานล่วงหน้ามาก่อนหรือไม่ และเลือกได้ว่าใครลงทะเบียนได้บ้าง
            </p>
          </div>
        </div>
        <Badge variant={rules.requirePreSignup || rules.allowedPrefixes.length > 0 || rules.audience !== 'all' || rules.requireRoster ? 'info' : 'secondary'} className="text-[11px]">
          {rules.requirePreSignup ? 'บังคับสมัครล่วงหน้า' : 'เปิดทั่วไป / ตามเงื่อนไข'}
        </Badge>
      </div>

      {/* สรุปสิทธิ์แบบอ่านเข้าใจทันที */}
      <div className="rounded-xl border border-primary/20 bg-primary/[0.04] px-3 py-2 text-xs">
        <span className="font-bold text-primary">สิทธิ์ปัจจุบัน: </span>
        <span className="font-medium text-foreground">{summary}</span>
      </div>

      {/* 1) บังคับสมัครเข้าร่วมงานล่วงหน้ามาก่อน */}
      <div className="space-y-3 rounded-xl border border-border bg-background p-3.5">
        <label className="flex cursor-pointer items-start justify-between gap-3">
          <div className="space-y-0.5">
            <span className="flex items-center gap-1.5 text-sm font-bold text-foreground">
              <ClipboardCheck className="h-4 w-4 text-emerald-600" />
              ต้องเป็นผู้ที่สมัครเข้าร่วมงานล่วงหน้ามาก่อนเท่านั้น
            </span>
            <span className="block text-xs text-muted-foreground">
              เปิด = ตรวจสอบใบสมัครในระบบ “สมัครเข้าร่วมงาน” ก่อนอนุญาตให้ลงทะเบียนกิจกรรมนี้ (ผู้ที่ยังไม่ได้สมัครจะเห็นปุ่มไปสมัครก่อน)
            </span>
          </div>
          <Switch
            checked={rules.requirePreSignup}
            onCheckedChange={(checked) => set({ requirePreSignup: checked })}
          />
        </label>

        {rules.requirePreSignup && (
          <div className="space-y-3 border-t border-border pt-3">
            {/* เลือกขอบเขตฟอร์มที่ตรวจ */}
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold text-muted-foreground">ตรวจใบสมัครจากฟอร์มไหน</span>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => set({ preSignupFormIds: [], preSignupEventKey: null })}
                    className={cn(
                      'rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-colors',
                      preSignupScopeMode === 'auto'
                        ? 'border-emerald-600 bg-emerald-600 text-white'
                        : 'border-border bg-background text-muted-foreground hover:text-foreground'
                    )}
                  >
                    อัตโนมัติ (ตามฟอร์มที่เชื่อมกิจกรรมนี้)
                  </button>
                  {eventKeys.map((ek) => (
                    <button
                      key={ek}
                      type="button"
                      onClick={() => set({ preSignupFormIds: [], preSignupEventKey: ek })}
                      className={cn(
                        'rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-colors',
                        rules.preSignupEventKey === ek && rules.preSignupFormIds.length === 0
                          ? 'border-emerald-600 bg-emerald-600 text-white'
                          : 'border-border bg-background text-muted-foreground hover:text-foreground'
                      )}
                    >
                      ทุกฟอร์มในงาน {ek}
                    </button>
                  ))}
                </div>
              </div>

              {forms.length > 0 ? (
                <div className="grid gap-1.5 sm:grid-cols-2">
                  {forms.map((f) => {
                    const isExplicit = rules.preSignupFormIds.includes(f.id);
                    const isLinked = linkedForms.some((lf) => lf.id === f.id);
                    const isAutoIncluded =
                      (preSignupScopeMode === 'auto' && isLinked) ||
                      (preSignupScopeMode === 'event' && f.eventKey === rules.preSignupEventKey);
                    const active = isExplicit || isAutoIncluded;
                    return (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => toggleFormId(f.id)}
                        className={cn(
                          'flex items-center gap-2 rounded-xl border px-3 py-2 text-left text-xs transition-colors',
                          isExplicit
                            ? 'border-emerald-500 bg-emerald-500/10 text-foreground'
                            : active
                              ? 'border-emerald-500/40 bg-emerald-500/[0.04] text-foreground'
                              : 'border-border bg-background text-muted-foreground hover:border-primary/30'
                        )}
                      >
                        <span
                          className={cn(
                            'flex h-4 w-4 shrink-0 items-center justify-center rounded border',
                            isExplicit
                              ? 'border-emerald-600 bg-emerald-600 text-white'
                              : active
                                ? 'border-emerald-500/60 bg-emerald-500/20 text-emerald-700'
                                : 'border-muted-foreground/40'
                          )}
                        >
                          {active && <Check className="h-3 w-3 stroke-[3]" />}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-semibold">{f.title}</span>
                          <span className="flex flex-wrap items-center gap-1.5 text-[10px] text-muted-foreground">
                            {f.activeCount != null && <span>{f.activeCount} คน</span>}
                            {isLinked && (
                              <span className="inline-flex items-center gap-0.5 text-emerald-700 dark:text-emerald-300">
                                <Link2 className="h-2.5 w-2.5" />
                                เชื่อมอยู่
                              </span>
                            )}
                          </span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <p className="text-xs text-muted-foreground">
                  ยังไม่มีฟอร์มสมัครในระบบ — เมื่อสร้างฟอร์มและเชื่อมกับกิจกรรมนี้ ระบบจะตรวจให้อัตโนมัติ
                </p>
              )}

              {preSignupScopeMode === 'auto' && linkedForms.length === 0 && (
                <p className="text-[11px] text-amber-700 dark:text-amber-300">
                  กิจกรรมนี้ยังไม่ได้เชื่อมกับฟอร์มสมัครใด — แนะนำให้คลิกเลือกฟอร์มด้านบน หรือไปเชื่อมที่หน้า “สมัครเข้าร่วมงาน”
                </p>
              )}
            </div>

            <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl bg-muted/40 px-3 py-2 text-xs">
              <div>
                <span className="font-semibold text-foreground">ต้องได้รับ “อนุมัติแล้ว” เท่านั้น</span>
                <span className="block text-[11px] text-muted-foreground">
                  ปิด = แค่ส่งใบสมัครเข้าร่วม (รออนุมัติหรืออนุมัติแล้ว) ก็ลงทะเบียนได้
                </span>
              </div>
              <Switch
                checked={rules.requirePreSignupApproved}
                onCheckedChange={(checked) => set({ requirePreSignupApproved: checked })}
              />
            </label>
          </div>
        )}
      </div>

      {/* 2) กลุ่มผู้เข้าร่วม + ชั้นปี/รุ่น */}
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-2 rounded-xl border border-border bg-background p-3.5">
          <p className="flex items-center gap-1.5 text-xs font-bold text-foreground">
            <Users className="h-3.5 w-3.5 text-primary" />
            กลุ่มผู้เข้าร่วมที่อนุญาต
          </p>
          <div className="grid gap-1.5">
            {AUDIENCE_OPTIONS.map((opt) => {
              const active = rules.audience === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => set({ audience: opt.value })}
                  className={cn(
                    'flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left transition-colors',
                    active
                      ? 'border-primary bg-primary/[0.06] text-foreground'
                      : 'border-border bg-background text-muted-foreground hover:bg-muted/40'
                  )}
                >
                  <div>
                    <p className="text-xs font-bold">{opt.label}</p>
                    <p className="text-[10px] text-muted-foreground">{opt.hint}</p>
                  </div>
                  <span
                    className={cn(
                      'flex h-4 w-4 shrink-0 items-center justify-center rounded-full border',
                      active ? 'border-primary bg-primary text-white' : 'border-muted-foreground/40'
                    )}
                  >
                    {active && <Check className="h-2.5 w-2.5 stroke-[3]" />}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="space-y-2.5 rounded-xl border border-border bg-background p-3.5">
          <div className="flex items-center justify-between gap-2">
            <p className="flex items-center gap-1.5 text-xs font-bold text-foreground">
              <GraduationCap className="h-3.5 w-3.5 text-primary" />
              จำกัดชั้นปี / รหัสนักศึกษาขึ้นต้น
            </p>
            {rules.allowedPrefixes.length > 0 && (
              <button
                type="button"
                onClick={() => set({ allowedPrefixes: [] })}
                className="text-[11px] font-semibold text-primary hover:underline"
              >
                ล้างเป็นทุกชั้นปี
              </button>
            )}
          </div>
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => set({ allowedPrefixes: [] })}
              className={cn(
                'rounded-full border px-2.5 py-1 text-xs font-semibold transition-colors',
                rules.allowedPrefixes.length === 0
                  ? 'border-primary bg-primary text-primary-foreground'
                  : 'border-border bg-background text-muted-foreground hover:text-foreground'
              )}
            >
              ทุกชั้นปี
            </button>
            {presetPrefixes.map((p) => {
              const on = rules.allowedPrefixes.includes(p);
              const label = /^\d{2}$/.test(p) ? `${yearLabel(Number(p))} (รหัส ${p})` : `รหัส ${p}`;
              return (
                <button
                  key={p}
                  type="button"
                  onClick={() => togglePrefix(p)}
                  className={cn(
                    'inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-semibold transition-colors',
                    on
                      ? 'border-primary bg-primary/15 text-primary'
                      : 'border-border bg-background text-muted-foreground hover:bg-muted'
                  )}
                >
                  {on && <Check className="h-3 w-3 stroke-[3]" />}
                  {label}
                </button>
              );
            })}
          </div>
          <div className="flex gap-1.5">
            <Input
              value={customPrefix}
              onChange={(e) => setCustomPrefix(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  addCustomPrefix();
                }
              }}
              placeholder="เพิ่มเลขขึ้นต้นอื่น เช่น 65 หรือ 69102"
              className="h-8 text-xs"
            />
            <Button type="button" size="sm" variant="outline" onClick={addCustomPrefix} className="h-8 shrink-0 px-2.5 text-xs">
              <Plus className="h-3.5 w-3.5" />
              เพิ่ม
            </Button>
          </div>
          <label className="flex cursor-pointer items-center justify-between gap-2 border-t border-border pt-2.5 text-xs">
            <div>
              <span className="font-semibold text-foreground">เฉพาะผู้มีชื่อในรายชื่อทะเบียน (Roster)</span>
              <span className="block text-[10px] text-muted-foreground">ตรวจกับรายชื่อนักศึกษาที่นำเข้าไว้ในระบบ</span>
            </div>
            <Switch
              checked={rules.requireRoster}
              onCheckedChange={(checked) => set({ requireRoster: checked })}
            />
          </label>
        </div>
      </div>

      {/* 3) ข้อยกเว้นรายบุคคล (Walk-in / Allowlist / Denylist) */}
      <div className="overflow-hidden rounded-xl border border-border bg-background">
        <button
          type="button"
          onClick={() => setShowExceptions((v) => !v)}
          className="flex w-full items-center justify-between px-3.5 py-2.5 text-left text-xs font-bold hover:bg-muted/40"
        >
          <span className="flex items-center gap-1.5">
            <UserCheck className="h-3.5 w-3.5 text-primary" />
            ข้อยกเว้นรายบุคคล (อนุญาตพิเศษ / บล็อกรายคน)
            {(rules.allowList.length > 0 || rules.denyList.length > 0) && (
              <Badge variant="secondary" className="text-[10px]">
                อนุญาต {rules.allowList.length} · บล็อก {rules.denyList.length}
              </Badge>
            )}
          </span>
          {showExceptions ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
        </button>
        {showExceptions && (
          <div className="grid gap-3 border-t border-border p-3.5 sm:grid-cols-2">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <Label className="text-xs font-semibold">อนุญาตเป็นกรณีพิเศษ (Walk-in / สต๊าฟ)</Label>
                {rules.allowList.length > 0 && (
                  <button
                    type="button"
                    onClick={() => set({ allowList: [] })}
                    className="inline-flex items-center gap-0.5 text-[11px] text-muted-foreground hover:text-foreground"
                  >
                    <X className="h-3 w-3" /> ล้าง
                  </button>
                )}
              </div>
              <Textarea
                rows={3}
                value={rules.allowList.join('\n')}
                onChange={(e) => set({ allowList: parseAccessIdentityList(e.target.value) })}
                placeholder="ใส่รหัสนักศึกษาหรืออีเมล บรรทัดละ 1 รายการ&#10;เช่น 6710210317"
                className="font-mono text-xs"
              />
              <p className="text-[10px] text-muted-foreground">รายชื่อนี้ลงทะเบียนได้ทันทีแม้ไม่ได้สมัครล่วงหน้าหรืออยู่นอกชั้นปีที่กำหนด</p>
            </div>
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <Label className="text-xs font-semibold">ไม่อนุญาตให้ลงทะเบียน (บล็อก)</Label>
                {rules.denyList.length > 0 && (
                  <button
                    type="button"
                    onClick={() => set({ denyList: [] })}
                    className="inline-flex items-center gap-0.5 text-[11px] text-muted-foreground hover:text-foreground"
                  >
                    <X className="h-3 w-3" /> ล้าง
                  </button>
                )}
              </div>
              <Textarea
                rows={3}
                value={rules.denyList.join('\n')}
                onChange={(e) => set({ denyList: parseAccessIdentityList(e.target.value) })}
                placeholder="ใส่รหัสนักศึกษาหรืออีเมล บรรทัดละ 1 รายการ"
                className="font-mono text-xs"
              />
              <p className="text-[10px] text-muted-foreground">รายชื่อนี้จะไม่สามารถลงทะเบียนกิจกรรมนี้ได้</p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
