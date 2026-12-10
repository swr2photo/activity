'use client';

import React, { useMemo } from 'react';
import { Lock, Sparkles, CornerDownRight } from 'lucide-react';
import {
  ALL_PERMISSIONS,
  PERMISSION_GROUPS,
  PERMISSION_META,
  PERMISSION_PRESETS,
  ROLE_LABELS,
  ROLE_PERMISSIONS,
  can,
  effectivePermissions,
  impliedBy,
  type AdminPermission,
  type AdminProfile,
  type AdminRole,
} from '@/types/admin';
import { Checkbox } from '@/components/ui/checkbox';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';

/** ผู้ให้สิทธิ์ (แอดมินที่กำลังแก้) ให้สิทธิ์นี้ได้หรือไม่ — ให้ได้ไม่เกินที่ตัวเองมี */
export function canGrant(grantor: AdminProfile, perm: AdminPermission) {
  if (grantor.role === 'super_admin') return true;
  if (PERMISSION_META[perm]?.superOnlyGrant) return false;
  return can(grantor, perm);
}

type Props = {
  grantor: AdminProfile;
  role: AdminRole;
  value: AdminPermission[];
  onChange: (next: AdminPermission[]) => void;
  /** เลือกชุดสิทธิ์สำเร็จรูป (เปลี่ยนบทบาทด้วย) */
  onApplyPreset?: (role: AdminRole, permissions: AdminPermission[]) => void;
};

export default function PermissionEditor({ grantor, role, value, onChange, onApplyPreset }: Props) {
  const selected = useMemo(() => new Set(value), [value]);
  const isSuperTarget = role === 'super_admin';

  const effectiveCount = useMemo(() => effectivePermissions(role, value).size, [role, value]);

  const toggle = (perm: AdminPermission) => {
    const next = new Set(value);
    if (next.has(perm)) next.delete(perm);
    else next.add(perm);
    onChange(ALL_PERMISSIONS.filter((p) => next.has(p)));
  };

  const presets = [
    {
      id: 'role-default',
      label: `ค่าเริ่มต้น: ${ROLE_LABELS[role]}`,
      desc: 'สิทธิ์มาตรฐานของบทบาทที่เลือก',
      role,
      permissions: ROLE_PERMISSIONS[role] ?? [],
    },
    ...PERMISSION_PRESETS,
  ];

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <p className="text-sm font-semibold">ชุดสิทธิ์การเข้าถึง (Permissions)</p>
          <p className="text-xs text-muted-foreground">
            {isSuperTarget
              ? 'ผู้ดูแลระบบสูงสุดได้รับทุกสิทธิ์โดยอัตโนมัติ'
              : `ใช้งานได้ ${effectiveCount}/${ALL_PERMISSIONS.length} สิทธิ์`}
          </p>
        </div>
        {!isSuperTarget && (
          <div className="flex gap-1.5">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-7 text-xs"
              onClick={() => onChange(ALL_PERMISSIONS.filter((p) => canGrant(grantor, p)))}
            >
              เลือกทั้งหมด
            </Button>
            <Button type="button" variant="ghost" size="sm" className="h-7 text-xs" onClick={() => onChange([])}>
              ล้าง
            </Button>
          </div>
        )}
      </div>

      {!isSuperTarget && (
        <div className="rounded-xl border border-border bg-muted/40 p-3">
          <p className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
            <Sparkles className="h-3.5 w-3.5" /> ชุดสิทธิ์สำเร็จรูป
          </p>
          <div className="flex flex-wrap gap-1.5">
            {presets.map((p) => {
              const grantable =
                p.permissions.every((x) => canGrant(grantor, x)) &&
                (grantor.role === 'super_admin' || p.role !== 'super_admin');
              const active =
                p.role === role &&
                p.permissions.length === value.length &&
                p.permissions.every((x) => selected.has(x));
              return (
                <button
                  key={p.id}
                  type="button"
                  disabled={!grantable}
                  title={grantable ? `${p.desc} (บทบาท: ${ROLE_LABELS[p.role]})` : 'มีสิทธิ์ที่คุณให้ไม่ได้'}
                  onClick={() =>
                    onApplyPreset ? onApplyPreset(p.role, [...p.permissions]) : onChange([...p.permissions])
                  }
                  className={cn(
                    'rounded-full border px-3 py-1 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40',
                    active
                      ? 'border-primary bg-primary text-primary-foreground'
                      : 'border-border bg-background hover:bg-muted'
                  )}
                >
                  {p.label}
                </button>
              );
            })}
          </div>
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-2">
        {PERMISSION_GROUPS.map((g) => {
          const perms = ALL_PERMISSIONS.filter((p) => PERMISSION_META[p].group === g.id);
          return (
            <div key={g.id} className="rounded-xl border border-border bg-card p-3">
              <p className="mb-2 text-xs font-bold uppercase tracking-wide text-muted-foreground">{g.label}</p>
              <div className="space-y-1">
                {perms.map((p) => {
                  const meta = PERMISSION_META[p];
                  const parent = impliedBy(p, value);
                  const explicit = selected.has(p);
                  const grantable = canGrant(grantor, p);
                  const checked = isSuperTarget || explicit || !!parent;
                  const disabled = isSuperTarget || (!explicit && !!parent) || (!grantable && !explicit);
                  const id = `perm-${p}`;
                  return (
                    <label
                      key={p}
                      htmlFor={id}
                      className={cn(
                        'flex cursor-pointer items-start gap-2.5 rounded-lg px-2 py-1.5 transition-colors hover:bg-muted/60',
                        disabled && 'cursor-default hover:bg-transparent',
                        impliedBy(p, ['manage_activities']) && 'pl-5'
                      )}
                    >
                      <Checkbox
                        id={id}
                        className="mt-0.5"
                        checked={checked}
                        disabled={disabled}
                        onCheckedChange={() => toggle(p)}
                      />
                      <span className="min-w-0 flex-1">
                        <span className="flex flex-wrap items-center gap-1.5 text-sm font-medium">
                          {impliedBy(p, ['manage_activities']) && (
                            <CornerDownRight className="h-3 w-3 text-muted-foreground" />
                          )}
                          {meta.label}
                          {!grantable && !isSuperTarget && <Lock className="h-3 w-3 text-muted-foreground" />}
                          {parent && !explicit && !isSuperTarget && (
                            <Badge variant="secondary" className="px-1.5 py-0 text-[10px] font-normal">
                              รวมอยู่ใน {PERMISSION_META[parent].label.replace(' (ทั้งหมด)', '')}
                            </Badge>
                          )}
                        </span>
                        <span className="block text-xs leading-snug text-muted-foreground">{meta.desc}</span>
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
