'use client';

import React, { useMemo, useState } from 'react';
import {
  Ban,
  Building2,
  Check,
  CheckCircle2,
  ChevronDown,
  ClipboardList,
  FlaskConical,
  Globe,
  GraduationCap,
  Plus,
  SlidersHorizontal,
  UserCheck,
  X,
  XCircle,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  PSU_FACULTY_PRESETS,
  describeEligibility,
  evaluateEligibility,
  getEffectiveRosterCohorts,
  normalizeDomainToken,
  normalizeEligibilityRules,
  parseIdentifierTokens,
  type Eligibility,
  type EligibilityRules,
  type PsuAccountType,
} from '@/lib/signupEligibility';
import { Field, Segmented, firstYearCohort, yearLabel } from './shared';

const MODE_CARDS: {
  value: Eligibility;
  title: string;
  desc: string;
  icon: React.ElementType;
}[] = [
  {
    value: 'roster',
    title: 'เฉพาะรายชื่อที่นำเข้า',
    desc: 'ตรวจสิทธิ์จากฐานข้อมูลรายชื่อนักศึกษา เลือกรุ่นและรหัสคณะเพิ่มได้',
    icon: ClipboardList,
  },
  {
    value: 'prefix',
    title: 'ตามชั้นปี / รหัสนักศึกษา',
    desc: 'เลือกได้หลายรุ่นหรือระบุรหัสขึ้นต้นและรหัสคณะ ไม่ต้องนำเข้ารายชื่อ',
    icon: GraduationCap,
  },
  {
    value: 'psu',
    title: 'บัญชี ม.อ. (@psu.ac.th)',
    desc: 'เปิดให้ทุกคนใน ม.อ. หรือจำกัดเฉพาะนักศึกษา / เฉพาะบุคลากร',
    icon: Building2,
  },
  {
    value: 'anyone',
    title: 'ทุกคนที่เข้าสู่ระบบ',
    desc: 'รองรับทั้ง PSU และ Google (เลือกจำกัดโดเมนอีเมลเพิ่มเติมได้)',
    icon: Globe,
  },
];

const DOMAIN_PRESETS = ['psu.ac.th', 'gmail.com', 'outlook.com'];

interface EligibilityConfiguratorProps {
  eligibility: Eligibility;
  cohort: number | null;
  idPrefixes: string[];
  rules: EligibilityRules;
  onChange: (patch: {
    eligibility?: Eligibility;
    cohort?: number | null;
    idPrefixes?: string[];
    eligibilityRules?: EligibilityRules;
  }) => void;
}

export default function EligibilityConfigurator({
  eligibility,
  cohort,
  idPrefixes,
  rules: rawRules,
  onChange,
}: EligibilityConfiguratorProps) {
  const rules = useMemo(() => normalizeEligibilityRules(rawRules), [rawRules]);
  const firstCohort = useMemo(() => firstYearCohort(), []);
  const quickCohorts = useMemo(
    () => [0, 1, 2, 3, 4].map((offset) => firstCohort - offset),
    [firstCohort]
  );

  const [customPrefix, setCustomPrefix] = useState('');
  const [customCohort, setCustomCohort] = useState('');
  const [customFaculty, setCustomFaculty] = useState('');
  const [customDomain, setCustomDomain] = useState('');
  const [allowInput, setAllowInput] = useState('');
  const [denyInput, setDenyInput] = useState('');
  const [showAdvanced, setShowAdvanced] = useState(() =>
    Boolean(rules.allowList?.length || rules.denyList?.length || rules.ineligibleMessage)
  );
  const [showTester, setShowTester] = useState(false);
  const [testInput, setTestInput] = useState('');

  const patchRules = (patch: Partial<EligibilityRules>) => {
    const next = normalizeEligibilityRules({ ...rules, ...patch });
    onChange({ eligibilityRules: next });
  };

  // ── Roster cohorts (multi-select) ──
  const activeRosterCohorts = getEffectiveRosterCohorts(cohort, rules);
  const setRosterCohorts = (nextCohorts: number[]) => {
    const sorted = Array.from(new Set(nextCohorts.filter((n) => n >= 50 && n <= 99))).sort((a, b) => b - a);
    const nextRules = normalizeEligibilityRules({
      ...rules,
      cohorts: sorted.length > 0 ? sorted : undefined,
    });
    onChange({
      cohort: sorted.length === 1 ? sorted[0] : null,
      eligibilityRules: nextRules,
    });
  };

  // ── Prefix list helpers ──
  const togglePrefix = (p: string) => {
    const next = idPrefixes.includes(p)
      ? idPrefixes.filter((x) => x !== p)
      : [...idPrefixes, p].slice(0, 12);
    onChange({ idPrefixes: next });
  };
  const addCustomPrefixes = (raw: string) => {
    const tokens = raw
      .split(/[\s,;]+/)
      .map((t) => t.replace(/\D/g, '').slice(0, 6))
      .filter((t) => /^\d{1,6}$/.test(t));
    if (tokens.length === 0) return;
    const next = Array.from(new Set([...idPrefixes, ...tokens])).slice(0, 12);
    onChange({ idPrefixes: next });
    setCustomPrefix('');
  };

  // ── Faculty code helpers ──
  const facultyCodes = rules.facultyCodes ?? [];
  const toggleFacultyCode = (code: string) => {
    const next = facultyCodes.includes(code)
      ? facultyCodes.filter((c) => c !== code)
      : [...facultyCodes, code].slice(0, 12);
    patchRules({ facultyCodes: next.length ? next : undefined });
  };
  const addCustomFaculty = () => {
    const code = customFaculty.replace(/\D/g, '').slice(0, 6);
    if (code.length < 2) return;
    if (!facultyCodes.includes(code)) {
      patchRules({ facultyCodes: [...facultyCodes, code].slice(0, 12) });
    }
    setCustomFaculty('');
  };

  // ── Domain helpers ──
  const allowedDomains = rules.allowedDomains ?? [];
  const toggleDomain = (domain: string) => {
    const next = allowedDomains.includes(domain)
      ? allowedDomains.filter((d) => d !== domain)
      : [...allowedDomains, domain].slice(0, 20);
    patchRules({ allowedDomains: next.length ? next : undefined });
  };
  const addCustomDomain = () => {
    const d = normalizeDomainToken(customDomain);
    if (!d) return;
    if (!allowedDomains.includes(d)) {
      patchRules({ allowedDomains: [...allowedDomains, d].slice(0, 20) });
    }
    setCustomDomain('');
  };

  // ── Allowlist / Denylist helpers ──
  const allowList = rules.allowList ?? [];
  const denyList = rules.denyList ?? [];
  const addAllowTokens = () => {
    const tokens = parseIdentifierTokens(allowInput);
    if (!tokens.length) return;
    patchRules({ allowList: Array.from(new Set([...allowList, ...tokens])).slice(0, 300) });
    setAllowInput('');
  };
  const addDenyTokens = () => {
    const tokens = parseIdentifierTokens(denyInput);
    if (!tokens.length) return;
    patchRules({ denyList: Array.from(new Set([...denyList, ...tokens])).slice(0, 300) });
    setDenyInput('');
  };

  const advancedCount =
    (allowList.length > 0 ? 1 : 0) +
    (denyList.length > 0 ? 1 : 0) +
    (rules.ineligibleMessage ? 1 : 0);

  const summary = describeEligibility({ eligibility, cohort, idPrefixes, rules });

  // ── Live Tester ──
  const testResult = useMemo(() => {
    const raw = testInput.trim();
    if (!raw) return null;
    const email = /^\d{8,12}$/.test(raw) ? `${raw}@psu.ac.th` : raw;
    const fakeSid = /^\d{8,12}$/.test(raw)
      ? raw
      : email.toLowerCase().endsWith('@psu.ac.th') && /^\d{8,12}@/.test(email)
        ? email.split('@')[0]
        : null;
    const simulatedRoster =
      eligibility === 'roster' && fakeSid
        ? { studentId: fakeSid, cohort: Number(fakeSid.slice(0, 2)) }
        : null;
    return {
      email,
      verdict: evaluateEligibility({
        eligibility,
        cohort,
        idPrefixes,
        rules,
        email,
        roster: simulatedRoster,
      }),
      isRosterSimulated: eligibility === 'roster' && Boolean(simulatedRoster),
    };
  }, [testInput, eligibility, cohort, idPrefixes, rules]);

  return (
    <div className="space-y-4">
      {/* 1) Interactive 2x2 Mode Cards */}
      <div className="space-y-1.5">
        <p className="text-sm font-semibold">ใครสมัครได้</p>
        <div role="radiogroup" aria-label="ประเภทผู้มีสิทธิ์สมัคร" className="grid gap-2.5 sm:grid-cols-2">
          {MODE_CARDS.map((card) => {
            const selected = eligibility === card.value;
            const Icon = card.icon;
            return (
              <button
                key={card.value}
                type="button"
                role="radio"
                aria-checked={selected}
                onClick={() => onChange({ eligibility: card.value })}
                className={cn(
                  'group relative flex items-start gap-3 rounded-2xl border p-3.5 text-left transition-all cursor-pointer',
                  selected
                    ? 'border-primary bg-primary/[0.06] ring-2 ring-primary/15 shadow-xs'
                    : 'border-border bg-background/70 hover:border-primary/40 hover:bg-muted/30'
                )}
              >
                <span
                  className={cn(
                    'mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl transition-colors',
                    selected
                      ? 'bg-primary text-primary-foreground shadow-xs'
                      : 'bg-muted text-muted-foreground group-hover:bg-primary/10 group-hover:text-primary'
                  )}
                >
                  <Icon className="h-4.5 w-4.5" />
                </span>
                <span className="min-w-0 flex-1 pr-5">
                  <span className="block text-sm font-bold leading-snug text-foreground">{card.title}</span>
                  <span className="mt-0.5 block text-xs leading-relaxed text-muted-foreground">{card.desc}</span>
                </span>
                <span
                  aria-hidden
                  className={cn(
                    'absolute right-3 top-3 flex h-5 w-5 items-center justify-center rounded-full border transition-all',
                    selected
                      ? 'border-primary bg-primary text-primary-foreground'
                      : 'border-border bg-background'
                  )}
                >
                  {selected && <Check className="h-3 w-3 stroke-[3]" />}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* 2) Mode-specific detailed rules */}
      <div className="space-y-4 rounded-2xl border border-border/80 bg-muted/25 p-4">
        {eligibility === 'roster' && (
          <>
            <Field
              label="เลือกรุ่นในรายชื่อที่อนุญาต"
              hint="เลือกได้มากกว่า 1 รุ่น หรือกด “ทุกรุ่นในรายชื่อ” เพื่อเปิดให้ทุกคนที่นำเข้าไว้"
            >
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => setRosterCohorts([])}
                  className={cn(
                    'rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer',
                    activeRosterCohorts.length === 0
                      ? 'border-primary bg-primary text-primary-foreground shadow-xs'
                      : 'border-border bg-background text-muted-foreground hover:border-primary/40 hover:text-foreground'
                  )}
                >
                  ทุกรุ่นในรายชื่อ
                </button>
                {Array.from(new Set([...quickCohorts.slice(0, 4), ...activeRosterCohorts]))
                  .sort((a, b) => b - a)
                  .map((c) => {
                    const on = activeRosterCohorts.includes(c);
                    return (
                      <button
                        key={c}
                        type="button"
                        aria-pressed={on}
                        onClick={() =>
                          setRosterCohorts(
                            on ? activeRosterCohorts.filter((x) => x !== c) : [...activeRosterCohorts, c]
                          )
                        }
                        className={cn(
                          'rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer',
                          on
                            ? 'border-primary/50 bg-primary/12 text-primary'
                            : 'border-border bg-background text-muted-foreground hover:border-primary/40 hover:text-foreground'
                        )}
                      >
                        {yearLabel(c)} · รหัส {c}
                      </button>
                    );
                  })}
              </div>
              <div className="mt-2 flex max-w-xs gap-2">
                <Input
                  value={customCohort}
                  inputMode="numeric"
                  placeholder="เพิ่มรุ่นอื่น เช่น 64"
                  className="h-9 rounded-xl bg-background text-xs"
                  onChange={(e) => setCustomCohort(e.target.value.replace(/\D/g, '').slice(0, 2))}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      const n = Number(customCohort);
                      if (n >= 50 && n <= 99) {
                        setRosterCohorts([...activeRosterCohorts, n]);
                        setCustomCohort('');
                      }
                    }
                  }}
                />
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-9 rounded-xl bg-background px-3 text-xs"
                  disabled={Number(customCohort) < 50 || Number(customCohort) > 99}
                  onClick={() => {
                    const n = Number(customCohort);
                    if (n >= 50 && n <= 99) {
                      setRosterCohorts([...activeRosterCohorts, n]);
                      setCustomCohort('');
                    }
                  }}
                >
                  <Plus className="h-3.5 w-3.5" />
                  เพิ่มรุ่น
                </Button>
              </div>
            </Field>

            <FacultyCodeSelector
              facultyCodes={facultyCodes}
              customFaculty={customFaculty}
              onCustomFacultyChange={setCustomFaculty}
              onToggle={toggleFacultyCode}
              onClear={() => patchRules({ facultyCodes: undefined })}
              onAddCustom={addCustomFaculty}
            />
          </>
        )}

        {eligibility === 'prefix' && (
          <>
            <Field
              label="เลือกชั้นปี หรือรหัสนักศึกษาที่ขึ้นต้นด้วย"
              hint="คลิกเลือกชั้นปีได้หลายรุ่นพร้อมกัน (เช่น รุ่นพี่รหัส 66 และ 67) หรือพิมพ์รหัสขึ้นต้นเฉพาะเจาะจงด้านล่าง"
            >
              <div className="flex flex-wrap gap-1.5">
                {quickCohorts.map((c) => {
                  const p = String(c);
                  const on = idPrefixes.includes(p);
                  return (
                    <button
                      key={p}
                      type="button"
                      aria-pressed={on}
                      onClick={() => togglePrefix(p)}
                      className={cn(
                        'inline-flex items-center gap-1 rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer',
                        on
                          ? 'border-primary bg-primary text-primary-foreground shadow-xs'
                          : 'border-border bg-background text-muted-foreground hover:border-primary/40 hover:text-foreground'
                      )}
                    >
                      {on && <Check className="h-3 w-3 stroke-[2.5]" />}
                      {yearLabel(c)} · รหัส {p}
                    </button>
                  );
                })}
              </div>

              {/* Active custom / all prefix chips */}
              {idPrefixes.length > 0 && (
                <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] font-medium text-muted-foreground">รหัสที่เลือก:</span>
                  {idPrefixes.map((p) => (
                    <span
                      key={p}
                      className="inline-flex items-center gap-1 rounded-lg border border-primary/25 bg-primary/10 px-2.5 py-1 font-mono text-xs font-semibold text-primary"
                    >
                      {p}*
                      <button
                        type="button"
                        aria-label={`ลบรหัส ${p}`}
                        onClick={() => togglePrefix(p)}
                        className="rounded p-0.5 hover:bg-primary/15 cursor-pointer"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </span>
                  ))}
                </div>
              )}

              <div className="mt-2 flex flex-col gap-2 sm:flex-row sm:max-w-md">
                <Input
                  value={customPrefix}
                  inputMode="numeric"
                  placeholder="พิมพ์รหัสขึ้นต้น เช่น 671021 หรือ 66, 67"
                  className="h-9 rounded-xl bg-background text-xs"
                  onChange={(e) => setCustomPrefix(e.target.value.replace(/[^\d,\s]/g, ''))}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ',') {
                      e.preventDefault();
                      addCustomPrefixes(customPrefix);
                    }
                  }}
                />
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-9 shrink-0 rounded-xl bg-background px-3 text-xs"
                  disabled={!customPrefix.trim()}
                  onClick={() => addCustomPrefixes(customPrefix)}
                >
                  <Plus className="h-3.5 w-3.5" />
                  เพิ่มรหัส
                </Button>
              </div>
            </Field>

            <FacultyCodeSelector
              facultyCodes={facultyCodes}
              customFaculty={customFaculty}
              onCustomFacultyChange={setCustomFaculty}
              onToggle={toggleFacultyCode}
              onClear={() => patchRules({ facultyCodes: undefined })}
              onAddCustom={addCustomFaculty}
            />
          </>
        )}

        {eligibility === 'psu' && (
          <>
            <Field
              label="ประเภทบัญชี ม.อ. (@psu.ac.th)"
              hint="ระบบแยกนักศึกษาจากอีเมลที่ขึ้นต้นด้วยรหัสนักศึกษา 8–12 หลัก"
            >
              <Segmented<PsuAccountType>
                value={rules.psuAccountType ?? 'all'}
                onChange={(v) =>
                  patchRules({
                    psuAccountType: v,
                    ...(v !== 'student' ? { facultyCodes: undefined } : {}),
                  })
                }
                options={[
                  { value: 'all', label: 'ทั้งหมด (นักศึกษา + บุคลากร)' },
                  { value: 'student', label: 'เฉพาะนักศึกษา' },
                  { value: 'staff', label: 'เฉพาะบุคลากร / อาจารย์' },
                ]}
              />
            </Field>

            {rules.psuAccountType === 'student' && (
              <FacultyCodeSelector
                facultyCodes={facultyCodes}
                customFaculty={customFaculty}
                onCustomFacultyChange={setCustomFaculty}
                onToggle={toggleFacultyCode}
                onClear={() => patchRules({ facultyCodes: undefined })}
                onAddCustom={addCustomFaculty}
              />
            )}
          </>
        )}

        {eligibility === 'anyone' && (
          <Field
            label="จำกัดโดเมนอีเมล (ไม่บังคับ)"
            hint="เว้นว่าง = อนุญาตทุกอีเมลที่เข้าสู่ระบบผ่าน PSU หรือ Google"
          >
            <div className="flex flex-wrap gap-1.5">
              {Array.from(new Set([...DOMAIN_PRESETS, ...allowedDomains])).map((d) => {
                const on = allowedDomains.includes(d);
                return (
                  <button
                    key={d}
                    type="button"
                    aria-pressed={on}
                    onClick={() => toggleDomain(d)}
                    className={cn(
                      'inline-flex items-center gap-1 rounded-full border px-3 py-1.5 font-mono text-xs font-semibold transition-colors cursor-pointer',
                      on
                        ? 'border-primary bg-primary text-primary-foreground shadow-xs'
                        : 'border-border bg-background text-muted-foreground hover:border-primary/40 hover:text-foreground'
                    )}
                  >
                    {on && <Check className="h-3 w-3 stroke-[2.5]" />}
                    @{d}
                  </button>
                );
              })}
            </div>
            <div className="mt-2 flex flex-col gap-2 sm:flex-row sm:max-w-md">
              <Input
                value={customDomain}
                placeholder="เพิ่มโดเมนอื่น เช่น sci.psu.ac.th"
                className="h-9 rounded-xl bg-background text-xs"
                onChange={(e) => setCustomDomain(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    addCustomDomain();
                  }
                }}
              />
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-9 shrink-0 rounded-xl bg-background px-3 text-xs"
                disabled={!normalizeDomainToken(customDomain)}
                onClick={addCustomDomain}
              >
                <Plus className="h-3.5 w-3.5" />
                เพิ่มโดเมน
              </Button>
            </div>
          </Field>
        )}
      </div>

      {/* 3) Advanced Exceptions & Custom Rejection Message (Collapsible) */}
      <div className="rounded-2xl border border-border/80 bg-background/60">
        <button
          type="button"
          onClick={() => setShowAdvanced((v) => !v)}
          className="flex w-full items-center justify-between gap-2 px-4 py-3 text-left text-xs font-semibold text-foreground hover:bg-muted/30 transition-colors rounded-2xl cursor-pointer"
        >
          <span className="flex items-center gap-2">
            <SlidersHorizontal className="h-4 w-4 text-primary" />
            <span>ข้อยกเว้น &amp; ข้อความแจ้งเตือนขั้นสูง</span>
            {advancedCount > 0 && (
              <span className="rounded-full bg-primary/12 px-2 py-0.5 text-[10px] font-bold text-primary">
                ตั้งค่าแล้ว {advancedCount} รายการ
              </span>
            )}
          </span>
          <ChevronDown
            className={cn('h-4 w-4 text-muted-foreground transition-transform duration-200', showAdvanced && 'rotate-180')}
          />
        </button>

        {showAdvanced && (
          <div className="space-y-4 border-t border-border/70 p-4">
            {/* Allowlist */}
            <Field
              label="อนุญาตเป็นกรณีพิเศษ (Allowlist)"
              hint="ใส่รหัสนักศึกษาหรืออีเมลที่ต้องการให้สมัครได้เสมอ แม้ไม่ตรงเงื่อนไขหลัก (วางหลายรายการคั่นด้วยเว้นวรรคหรือจุลภาคได้)"
            >
              <div className="flex flex-col gap-2 sm:flex-row">
                <Input
                  value={allowInput}
                  placeholder="เช่น 6510210001, advisor@psu.ac.th"
                  className="h-9 rounded-xl bg-background text-xs"
                  onChange={(e) => setAllowInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      addAllowTokens();
                    }
                  }}
                />
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-9 shrink-0 rounded-xl bg-background px-3 text-xs text-emerald-600 dark:text-emerald-400"
                  disabled={parseIdentifierTokens(allowInput).length === 0}
                  onClick={addAllowTokens}
                >
                  <UserCheck className="h-3.5 w-3.5" />
                  อนุญาตพิเศษ
                </Button>
              </div>
              {allowList.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {allowList.map((item) => (
                    <span
                      key={item}
                      className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 font-mono text-[11px] font-medium text-emerald-700 dark:text-emerald-300"
                    >
                      {item}
                      <button
                        type="button"
                        aria-label={`ลบ ${item}`}
                        onClick={() =>
                          patchRules({
                            allowList: allowList.filter((x) => x !== item),
                          })
                        }
                        className="rounded p-0.5 hover:bg-emerald-500/20 cursor-pointer"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </Field>

            {/* Denylist */}
            <Field
              label="ไม่อนุญาต / ยกเว้นรายบุคคล (Denylist)"
              hint="บัญชีหรือรหัสในรายการนี้จะถูกบล็อกไม่ให้สมัคร แม้ตรงกับเงื่อนไขหลัก"
            >
              <div className="flex flex-col gap-2 sm:flex-row">
                <Input
                  value={denyInput}
                  placeholder="เช่น 6810210999, user@psu.ac.th"
                  className="h-9 rounded-xl bg-background text-xs"
                  onChange={(e) => setDenyInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      addDenyTokens();
                    }
                  }}
                />
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-9 shrink-0 rounded-xl bg-background px-3 text-xs text-rose-600 dark:text-rose-400"
                  disabled={parseIdentifierTokens(denyInput).length === 0}
                  onClick={addDenyTokens}
                >
                  <Ban className="h-3.5 w-3.5" />
                  เพิ่มรายการบล็อก
                </Button>
              </div>
              {denyList.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {denyList.map((item) => (
                    <span
                      key={item}
                      className="inline-flex items-center gap-1 rounded-lg border border-rose-500/30 bg-rose-500/10 px-2 py-0.5 font-mono text-[11px] font-medium text-rose-700 dark:text-rose-300"
                    >
                      {item}
                      <button
                        type="button"
                        aria-label={`ลบ ${item}`}
                        onClick={() =>
                          patchRules({
                            denyList: denyList.filter((x) => x !== item),
                          })
                        }
                        className="rounded p-0.5 hover:bg-rose-500/20 cursor-pointer"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </Field>

            {/* Custom ineligible message */}
            <Field
              label="ข้อความแจ้งเตือนเมื่อไม่มีสิทธิ์สมัคร (ไม่บังคับ)"
              hint="เว้นว่าง = แสดงข้อความอัตโนมัติตามเงื่อนไขที่ตั้งไว้"
            >
              <Input
                value={rules.ineligibleMessage ?? ''}
                maxLength={300}
                placeholder="เช่น ฟอร์มนี้สำหรับรุ่นพี่คณะวิทยาศาสตร์เท่านั้น หากติดปัญหาติดต่อสโมสรนักศึกษา"
                className="h-9 rounded-xl bg-background text-xs"
                onChange={(e) => patchRules({ ineligibleMessage: e.target.value || undefined })}
              />
            </Field>
          </div>
        )}
      </div>

      {/* 4) Live Summary Bar + Quick Tester */}
      <div className="rounded-2xl border border-border/80 bg-card/80 p-3.5 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="min-w-0">
            <span className="font-semibold text-muted-foreground">สรุปสิทธิ์ปัจจุบัน: </span>
            <span className="font-bold text-foreground">{summary}</span>
            {(allowList.length > 0 || denyList.length > 0) && (
              <span className="ml-1.5 text-muted-foreground">
                ({[allowList.length ? `+อนุญาตพิเศษ ${allowList.length}` : '', denyList.length ? `-บล็อก ${denyList.length}` : ''].filter(Boolean).join(', ')})
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={() => setShowTester((v) => !v)}
            className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-border bg-background px-2.5 py-1 text-[11px] font-semibold text-primary hover:bg-primary/5 transition-colors cursor-pointer"
          >
            <FlaskConical className="h-3.5 w-3.5" />
            {showTester ? 'ซ่อนตัวทดสอบ' : 'ลองทดสอบรหัส/อีเมล'}
          </button>
        </div>

        {showTester && (
          <div className="space-y-2 border-t border-border/60 pt-2.5">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <Input
                value={testInput}
                onChange={(e) => setTestInput(e.target.value)}
                placeholder="พิมพ์รหัสนักศึกษา (เช่น 6710210123) หรืออีเมล เพื่อทดสอบกฎ"
                className="h-9 rounded-xl bg-background text-xs sm:max-w-sm"
              />
              {testResult && (
                <div
                  className={cn(
                    'flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold',
                    testResult.verdict.eligible
                      ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
                      : 'bg-rose-500/12 text-rose-700 dark:text-rose-300'
                  )}
                >
                  {testResult.verdict.eligible ? (
                    <>
                      <CheckCircle2 className="h-4 w-4 shrink-0" />
                      <span>
                        ผ่านเงื่อนไข
                        {testResult.verdict.matchedBy === 'allowlist' ? ' (จาก Allowlist)' : ''}
                        {testResult.isRosterSimulated ? ' · ต้องมีชื่ออยู่ในตารางรายชื่อด้วย' : ''}
                      </span>
                    </>
                  ) : (
                    <>
                      <XCircle className="h-4 w-4 shrink-0" />
                      <span>{testResult.verdict.reason}</span>
                    </>
                  )}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function FacultyCodeSelector({
  facultyCodes,
  customFaculty,
  onCustomFacultyChange,
  onToggle,
  onClear,
  onAddCustom,
}: {
  facultyCodes: string[];
  customFaculty: string;
  onCustomFacultyChange: (v: string) => void;
  onToggle: (code: string) => void;
  onClear: () => void;
  onAddCustom: () => void;
}) {
  const extraCodes = facultyCodes.filter((c) => !PSU_FACULTY_PRESETS.some((p) => p.code === c));

  return (
    <Field
      label="จำกัดรหัสคณะ / วิทยาเขต (ไม่บังคับ)"
      hint="ตรวจจากหลักที่ 3–6 ของรหัสนักศึกษา ม.อ. เช่น 68[1021]0123 = คณะวิทยาศาสตร์ · เว้นว่าง = รับทุกคณะ"
    >
      <div className="flex flex-wrap gap-1.5">
        <button
          type="button"
          onClick={onClear}
          className={cn(
            'rounded-full border px-3 py-1 text-xs font-semibold transition-colors cursor-pointer',
            facultyCodes.length === 0
              ? 'border-primary/40 bg-primary/10 text-primary'
              : 'border-border bg-background text-muted-foreground hover:text-foreground'
          )}
        >
          ทุกคณะ
        </button>
        {PSU_FACULTY_PRESETS.map((p) => {
          const on = facultyCodes.includes(p.code);
          return (
            <button
              key={p.code}
              type="button"
              aria-pressed={on}
              onClick={() => onToggle(p.code)}
              className={cn(
                'inline-flex items-center gap-1 rounded-full border px-3 py-1 text-xs font-semibold transition-colors cursor-pointer',
                on
                  ? 'border-primary bg-primary text-primary-foreground shadow-xs'
                  : 'border-border bg-background text-muted-foreground hover:border-primary/40 hover:text-foreground'
              )}
            >
              {on && <Check className="h-3 w-3 stroke-[2.5]" />}
              {p.label}
            </button>
          );
        })}
        {extraCodes.map((code) => (
          <span
            key={code}
            className="inline-flex items-center gap-1 rounded-full border border-primary bg-primary px-3 py-1 font-mono text-xs font-semibold text-primary-foreground"
          >
            {code}
            <button
              type="button"
              aria-label={`ลบรหัสคณะ ${code}`}
              onClick={() => onToggle(code)}
              className="rounded-full p-0.5 hover:bg-white/20 cursor-pointer"
            >
              <X className="h-3 w-3" />
            </button>
          </span>
        ))}
      </div>
      <div className="mt-2 flex max-w-xs gap-2">
        <Input
          value={customFaculty}
          inputMode="numeric"
          placeholder="รหัสคณะอื่น เช่น 1021 หรือ 1031"
          className="h-9 rounded-xl bg-background text-xs"
          onChange={(e) => onCustomFacultyChange(e.target.value.replace(/\D/g, '').slice(0, 6))}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              onAddCustom();
            }
          }}
        />
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="h-9 shrink-0 rounded-xl bg-background px-3 text-xs"
          disabled={customFaculty.length < 2}
          onClick={onAddCustom}
        >
          <Plus className="h-3.5 w-3.5" />
          เพิ่ม
        </Button>
      </div>
    </Field>
  );
}
