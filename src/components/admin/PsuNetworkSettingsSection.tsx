'use client';

import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ExternalLink,
  EyeOff,
  GlobeLock,
  Plus,
  ShieldCheck,
  Wifi,
} from 'lucide-react';
import {
  checkIpAgainstPsuSettings,
  DEFAULT_PSU_NETWORK_ACCESS,
  parseIpEntryList,
  partitionIpEntries,
  PSU_AS9464_IPV4_CIDRS,
  PSU_AS9464_IPV6_CIDRS,
  PSU_COMMERCIAL_UPLINK_CIDRS,
  PSU_FACULTY_OF_MEDICINE_CIDRS,
  suggestSubnetCidr,
  type PsuNetworkAccessSettings,
} from '@/lib/psuNetworkAccess';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { cn } from '@/lib/utils';

type Props = {
  value: PsuNetworkAccessSettings;
  clientIp?: string;
  onChange: (next: PsuNetworkAccessSettings) => void;
};

export default function PsuNetworkSettingsSection({ value, clientIp, onChange }: Props) {
  const cfg = value ?? DEFAULT_PSU_NETWORK_ACCESS;
  const [extraDraft, setExtraDraft] = useState<string | null>(null);
  const [adminDraft, setAdminDraft] = useState<string | null>(null);
  const [showDefaultCidrs, setShowDefaultCidrs] = useState(false);

  const extraText = extraDraft ?? cfg.extraCidrs.join('\n');
  const adminText = adminDraft ?? cfg.adminAllowIps.join('\n');

  const extraParsed = useMemo(() => partitionIpEntries(parseIpEntryList(extraText)), [extraText]);
  const adminParsed = useMemo(() => partitionIpEntries(parseIpEntryList(adminText)), [adminText]);

  const liveSettings: PsuNetworkAccessSettings = useMemo(
    () => ({
      ...cfg,
      extraCidrs: extraParsed.valid,
      adminAllowIps: adminParsed.valid,
    }),
    [cfg, extraParsed.valid, adminParsed.valid]
  );

  const selfCheck = useMemo(
    () => (clientIp ? checkIpAgainstPsuSettings(clientIp, liveSettings) : null),
    [clientIp, liveSettings]
  );

  const suggestedSubnet = useMemo(
    () => (clientIp ? suggestSubnetCidr(clientIp) : null),
    [clientIp]
  );

  const selfLockoutRisk = Boolean(
    liveSettings.enabled && !liveSettings.allowAdminOutsidePsu && clientIp && selfCheck && !selfCheck.allowed
  );

  const update = (patch: Partial<PsuNetworkAccessSettings>) => {
    onChange({ ...liveSettings, ...patch });
  };

  const addMyIpToAdminAllow = () => {
    if (!clientIp) return;
    const nextList = Array.from(new Set([...adminParsed.valid, clientIp]));
    setAdminDraft(nextList.join('\n'));
    onChange({ ...liveSettings, adminAllowIps: nextList });
  };

  const addMySubnetToPsuExtra = () => {
    const entry = suggestedSubnet || clientIp;
    if (!entry) return;
    const nextList = Array.from(new Set([...extraParsed.valid, entry]));
    setExtraDraft(nextList.join('\n'));
    onChange({ ...liveSettings, extraCidrs: nextList });
  };

  const syncExtra = (raw: string) => {
    setExtraDraft(raw);
    const { valid } = partitionIpEntries(parseIpEntryList(raw));
    onChange({ ...liveSettings, extraCidrs: valid });
  };

  const syncAdmin = (raw: string) => {
    setAdminDraft(raw);
    const { valid } = partitionIpEntries(parseIpEntryList(raw));
    onChange({ ...liveSettings, adminAllowIps: valid });
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Wifi className="h-5 w-5 text-primary" />
            <h3 className="font-semibold">โหมดเฉพาะเน็ต ม.อ. & การป้องกันการเข้าถึงสาธารณะ</h3>
          </div>
          <p className="text-sm text-muted-foreground">
            จำกัดให้เข้าเว็บได้เฉพาะเครือข่าย ม.อ. (AS9464 · PSU Wi-Fi / LAN / PSU VPN), บล็อกลิงก์สำรอง{' '}
            <code className="rounded bg-muted px-1 py-0.5 text-xs">*.vercel.app</code> และป้องกัน Search Engine (noindex)
          </p>
        </div>
        <Button asChild size="sm" variant="outline" className="h-8 gap-1.5 text-xs">
          <a href="/psu-network-only" target="_blank" rel="noopener noreferrer">
            ดูตัวอย่างหน้าแจ้งเตือน
            <ExternalLink className="h-3.5 w-3.5" />
          </a>
        </Button>
      </div>

      {/* แสดง IP ปัจจุบันของแอดมิน + ปุ่มเพิ่มเข้าข้อยกเว้นใน 1 คลิก */}
      {clientIp && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-muted/50 px-4 py-3 text-xs dark:border-border dark:bg-muted/30">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-muted-foreground">IP ปัจจุบันของคุณ:</span>
            <code className="rounded-md bg-background px-2 py-0.5 font-mono text-xs font-bold text-foreground shadow-2xs">
              {clientIp}
            </code>
            {selfCheck?.allowed ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/12 px-2.5 py-0.5 font-semibold text-emerald-700 dark:text-emerald-300">
                <CheckCircle2 className="h-3.5 w-3.5" />
                {selfCheck.matchedBy === 'admin_allow'
                  ? `อยู่ในข้อยกเว้นแอดมินแล้ว${selfCheck.matchedRule ? ` (${selfCheck.matchedRule})` : ''}`
                  : selfCheck.matchedBy === 'localhost'
                    ? 'Localhost'
                    : `อยู่ในเครือข่าย ม.อ. แล้ว${selfCheck.matchedRule ? ` (${selfCheck.matchedRule})` : ''}`}
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2.5 py-0.5 font-semibold text-amber-800 dark:text-amber-300">
                <AlertTriangle className="h-3.5 w-3.5" />
                อยู่นอกเครือข่าย ม.อ.
              </span>
            )}
          </div>
          {!selfCheck?.allowed && (
            <div className="flex flex-wrap items-center gap-2">
              {suggestedSubnet && (
                <Button type="button" size="sm" variant="outline" onClick={addMySubnetToPsuExtra} className="h-7 gap-1 text-xs">
                  <Plus className="h-3.5 w-3.5" />
                  เพิ่มช่วง {suggestedSubnet} เป็นเน็ต ม.อ.
                </Button>
              )}
              <Button type="button" size="sm" variant="outline" onClick={addMyIpToAdminAllow} className="h-7 gap-1 text-xs">
                <Plus className="h-3.5 w-3.5" />
                เพิ่ม IP นี้เข้าข้อยกเว้นแอดมิน
              </Button>
            </div>
          )}
        </div>
      )}

      {/* กล่องหลัก: โหมดเฉพาะเน็ต ม.อ. */}
      <div
        className={cn(
          'space-y-5 rounded-xl border p-5 transition-colors',
          cfg.enabled
            ? 'border-primary/30 bg-primary/10 '
            : 'border-border bg-card dark:border-border dark:bg-card'
        )}
      >
        <div className="flex items-center justify-between gap-4">
          <div className="space-y-0.5">
            <Label htmlFor="psu-network-only-switch" className={cn('cursor-pointer text-sm', cfg.enabled && 'font-bold text-primary ')}>
              {cfg.enabled ? 'กำลังเปิดใช้งาน「โหมดเฉพาะเน็ต ม.อ.」' : 'โหมดเฉพาะเน็ต ม.อ. (ปิดอยู่ — เข้าได้จากเน็ตทั่วไป)'}
            </Label>
            <p className="text-xs text-muted-foreground">
              เมื่อเปิด ผู้ที่ต่อเน็ตมือถือ 4G/5G หรือเน็ตบ้านนอก ม.อ. จะเจอหน้าแจ้งเตือนให้ต่อ PSU Wi-Fi / PSU VPN
            </p>
          </div>
          <Switch
            id="psu-network-only-switch"
            checked={cfg.enabled}
            onCheckedChange={(checked) => update({ enabled: checked })}
            className={cfg.enabled ? 'data-[state=checked]:bg-sky-600' : ''}
          />
        </div>

        {selfLockoutRisk && (
          <Alert variant="destructive">
            <AlertDescription className="text-xs leading-relaxed">
              <b>คำเตือนกันล็อกตัวเอง:</b> IP ปัจจุบันของคุณ ({clientIp}) ไม่ได้อยู่ในเครือข่าย ม.อ. และคุณปิดสิทธิ์เข้าหน้า{' '}
              <code>/admin</code> จากนอก ม.อ. ไว้ กรุณากดปุ่ม <b>“เพิ่ม IP นี้เข้าข้อยกเว้นแอดมิน”</b> ด้านบน หรือเปิดข้อยกเว้นหน้า{' '}
              <code>/admin</code> ก่อนบันทึก
            </AlertDescription>
          </Alert>
        )}

        <div className={cn('space-y-4 transition-opacity', cfg.enabled ? 'opacity-100' : 'opacity-65')}>
          {/* ช่วง IP มาตรฐาน AS9464 */}
          <div className="rounded-xl border border-border bg-background/80 p-3.5 dark:border-border">
            <div className="flex items-center justify-between gap-3">
              <div className="space-y-0.5">
                <Label htmlFor="psu-as9464-switch" className="cursor-pointer text-xs font-bold">
                  ใช้ช่วง IP มาตรฐานของ ม.อ. (AS9464 — Sritrang’NET)
                </Label>
                <p className="text-[11px] text-muted-foreground">
                  อ้างอิง net.psu.ac.th (อัปเดต ต.ค. 2026): รวม {PSU_AS9464_IPV4_CIDRS.length} ช่วง IPv4 (PSU/UniNet/NT),{' '}
                  {PSU_AS9464_IPV6_CIDRS.length} ช่วง IPv6, {PSU_COMMERCIAL_UPLINK_CIDRS.length} ช่วง 3BB SD-WAN และ{' '}
                  {PSU_FACULTY_OF_MEDICINE_CIDRS.length} ช่วงคณะแพทยศาสตร์ ม.อ.
                </p>
              </div>
              <Switch
                id="psu-as9464-switch"
                checked={cfg.includeDefaultPsuCidrs}
                onCheckedChange={(checked) => update({ includeDefaultPsuCidrs: checked })}
              />
            </div>

            <button
              type="button"
              onClick={() => setShowDefaultCidrs((v) => !v)}
              className="mt-2 inline-flex cursor-pointer items-center gap-1 text-[11px] font-semibold text-primary hover:underline"
            >
              <ChevronDown className={cn('h-3.5 w-3.5 transition-transform', showDefaultCidrs && 'rotate-180')} />
              {showDefaultCidrs ? 'ซ่อนรายการ CIDR (AS9464)' : 'ดูรายการ CIDR ทั้งหมดของ AS9464'}
            </button>

            {showDefaultCidrs && (
              <div className="mt-2.5 space-y-2 border-t border-border/60 pt-2.5">
                <div className="flex flex-wrap gap-1.5">
                  {[
                    ...PSU_AS9464_IPV4_CIDRS,
                    ...PSU_AS9464_IPV6_CIDRS,
                    ...PSU_COMMERCIAL_UPLINK_CIDRS,
                    ...PSU_FACULTY_OF_MEDICINE_CIDRS,
                  ].map((cidr) => (
                    <code key={cidr} className="rounded-md bg-muted px-2 py-0.5 font-mono text-[11px] text-foreground">
                      {cidr}
                    </code>
                  ))}
                </div>
                <p className="text-[11px] text-muted-foreground">
                  ที่มา:{' '}
                  <a
                    href="https://net.psu.ac.th/local/backbone/psu-pub-ip.jpg"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-medium text-primary hover:underline"
                  >
                    net.psu.ac.th (Public IP Address — ต.ค. 2026)
                  </a>{' '}
                  · ช่วง NT และ 3BB ใช้ตามสัญญา 1 ต.ค. 2026 – 30 ก.ย. 2027
                </p>
              </div>
            )}
          </div>

          {/* Extra CIDRs + Admin Allow IPs */}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <Label htmlFor="psu-extra-cidrs" className="text-xs font-semibold">
                  ช่วง IP / CIDR ของเครือข่าย ม.อ. เพิ่มเติม
                </Label>
                {suggestedSubnet && !extraParsed.valid.includes(suggestedSubnet) && !selfCheck?.allowed && (
                  <button
                    type="button"
                    onClick={addMySubnetToPsuExtra}
                    className="cursor-pointer text-[11px] font-semibold text-primary hover:underline"
                  >
                    + ใส่ช่วงนี้ ({suggestedSubnet})
                  </button>
                )}
              </div>
              <Textarea
                id="psu-extra-cidrs"
                placeholder={'เช่น 103.x.x.0/24\nใส่บรรทัดละ 1 รายการ หรือคั่นด้วยจุลภาค (,)'}
                value={extraText}
                onChange={(e) => syncExtra(e.target.value)}
                rows={3}
                className="font-mono text-xs"
              />
              {extraParsed.invalid.length > 0 ? (
                <p className="text-[11px] font-semibold text-rose-600">
                  รูปแบบ IP/CIDR ไม่ถูกต้อง (จะไม่ถูกบันทึก): {extraParsed.invalid.join(', ')}
                </p>
              ) : (
                <p className="text-[11px] text-muted-foreground">
                  เผื่อโซน PSU Wi-Fi หรือหอพักที่มี IP NAT ขาออกนอกเหนือจาก AS9464 ({extraParsed.valid.length} รายการ)
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <Label htmlFor="psu-admin-allow-ips" className="text-xs font-semibold">
                  IP / CIDR ข้อยกเว้นของแอดมินและทีมงาน
                </Label>
                {clientIp && !adminParsed.valid.includes(clientIp) && (
                  <button
                    type="button"
                    onClick={addMyIpToAdminAllow}
                    className="cursor-pointer text-[11px] font-semibold text-primary hover:underline"
                  >
                    + ใส่ IP ฉัน ({clientIp})
                  </button>
                )}
              </div>
              <Textarea
                id="psu-admin-allow-ips"
                placeholder={'เช่น 49.228.xxx.xxx\nใส่ IP บ้านหรือมือถือของแอดมิน'}
                value={adminText}
                onChange={(e) => syncAdmin(e.target.value)}
                rows={3}
                className="font-mono text-xs"
              />
              {adminParsed.invalid.length > 0 ? (
                <p className="text-[11px] font-semibold text-rose-600">
                  รูปแบบ IP/CIDR ไม่ถูกต้อง (จะไม่ถูกบันทึก): {adminParsed.invalid.join(', ')}
                </p>
              ) : (
                <p className="text-[11px] text-muted-foreground">
                  IP ในรายการนี้เข้าเว็บได้ทุกหน้าแม้ไม่ได้ต่อเน็ต ม.อ. ({adminParsed.valid.length} รายการ)
                </p>
              )}
            </div>
          </div>

          {/* อนุญาตหน้า /admin จากนอกเน็ต ม.อ. */}
          <div className="flex items-center justify-between gap-3 rounded-xl border border-border bg-background/80 p-3.5 dark:border-border">
            <div className="flex items-start gap-2.5">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
              <div>
                <Label htmlFor="psu-admin-bypass-switch" className="cursor-pointer text-xs font-bold">
                  อนุญาตให้เข้าหน้า /admin จากนอกเน็ต ม.อ. ได้ (แนะนำเพื่อกันล็อกตัวเอง)
                </Label>
                <p className="text-[11px] text-muted-foreground">
                  หน้าแอดมินยังต้องล็อกอินด้วยบัญชี Admin + 2FA ตามเดิม แต่ช่วยป้องกันกรณี IP บ้านแอดมินเปลี่ยนแล้วเข้าปิดโหมดไม่ได้
                </p>
              </div>
            </div>
            <Switch
              id="psu-admin-bypass-switch"
              checked={cfg.allowAdminOutsidePsu}
              onCheckedChange={(checked) => update({ allowAdminOutsidePsu: checked })}
            />
          </div>

          {/* ข้อความภาษาไทยเพิ่มเติม */}
          <div className="space-y-1.5">
            <Label htmlFor="psu-custom-msg" className="text-xs font-semibold">
              ข้อความแจ้งเตือนภาษาไทยเพิ่มเติม (ไม่บังคับ)
            </Label>
            <Textarea
              id="psu-custom-msg"
              placeholder="เช่น ระบบรับสมัครเปิดให้เข้าใช้งานเฉพาะในเครือข่าย PSU Wi-Fi เท่านั้น ติดต่อสอบถามได้ที่เพจชมรมฯ"
              value={cfg.customMessage}
              onChange={(e) => update({ customMessage: e.target.value })}
              rows={2}
              className="text-xs"
            />
          </div>
        </div>
      </div>

      {/* สวิตช์เสริม: บล็อก *.vercel.app และ บล็อก Search Engine (เปิดใช้แยกอิสระได้ทันที) */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div
          className={cn(
            'flex items-start justify-between gap-3 rounded-xl border p-4 transition-colors',
            cfg.blockVercelPreviewHosts
              ? 'border-primary/30 bg-primary/10 '
              : 'border-border bg-card dark:border-border dark:bg-card'
          )}
        >
          <div className="flex items-start gap-2.5">
            <GlobeLock className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
            <div>
              <Label htmlFor="block-vercel-host-switch" className="cursor-pointer text-xs font-bold">
                บล็อกเข้าทาง *.vercel.app โดยตรง
              </Label>
              <p className="mt-0.5 text-[11px] text-muted-foreground">
                บังคับเข้าใช้งานผ่านโดเมนหลัก <code>event.psuscc.club</code> เท่านั้น (ป้องกันการเลี่ยง Cloudflare)
              </p>
            </div>
          </div>
          <Switch
            id="block-vercel-host-switch"
            checked={cfg.blockVercelPreviewHosts}
            onCheckedChange={(checked) => update({ blockVercelPreviewHosts: checked })}
          />
        </div>

        <div
          className={cn(
            'flex items-start justify-between gap-3 rounded-xl border p-4 transition-colors',
            cfg.blockSearchIndexing || cfg.enabled
              ? 'border-amber-300 bg-amber-50/40 dark:border-amber-500/40 dark:bg-amber-950/20'
              : 'border-border bg-card dark:border-border dark:bg-card'
          )}
        >
          <div className="flex items-start gap-2.5">
            <EyeOff className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
            <div>
              <Label htmlFor="block-noindex-switch" className="cursor-pointer text-xs font-bold">
                ป้องกัน Google / Search Engine (noindex)
              </Label>
              <p className="mt-0.5 text-[11px] text-muted-foreground">
                ส่ง <code>X-Robots-Tag: noindex, nofollow</code> และตั้ง <code>robots.txt</code> ปิดทุกบอท
                {cfg.enabled && !cfg.blockSearchIndexing && ' (เปิดอัตโนมัติระหว่างเปิดโหมดเฉพาะเน็ต ม.อ.)'}
              </p>
            </div>
          </div>
          <Switch
            id="block-noindex-switch"
            checked={cfg.blockSearchIndexing || cfg.enabled}
            disabled={cfg.enabled}
            onCheckedChange={(checked) => update({ blockSearchIndexing: checked })}
          />
        </div>
      </div>
    </div>
  );
}
