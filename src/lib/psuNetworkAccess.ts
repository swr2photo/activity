/**
 * โหมดจำกัดการเข้าถึงเฉพาะเครือข่ายมหาวิทยาลัยสงขลานครินทร์ (เน็ต ม.อ. — AS9464 Sritrang'NET)
 * - รองรับทั้ง IPv4 / IPv4 CIDR และ IPv6 / IPv6 CIDR (รวม IPv4-mapped IPv6 ::ffff:x.x.x.x)
 * - รองรับบล็อกการเข้าผ่านโดเมน *.vercel.app โดยตรง และบล็อก Search Engine (noindex / robots.txt)
 * ฟังก์ชันบริสุทธิ์ — ใช้ได้ทั้งใน Next.js 16 proxy.ts, API, Admin UI และ unit tests
 */

/**
 * ช่วง IP ทางการของมหาวิทยาลัยสงขลานครินทร์ (AS9464 — PSU-TH-AS-AP / Sritrang'NET)
 * อ้างอิง: https://net.psu.ac.th/local/backbone/psu-pub-ip.jpg (Last Update: Oct 2026)
 * - PSU: 192.100.77.0/24, 202.12.73.0/24, 202.12.74.0/24
 * - ISP1 (UniNet): 202.29.144.0/21 (ครอบคลุม 202.29.144.0 – 202.29.151.255)
 * - ISP2 (NT): 122.154.60.0/23 (สัญญา 1 ต.ค. 2026 – 30 ก.ย. 2027)
 */
export const PSU_AS9464_IPV4_CIDRS: readonly string[] = [
  '192.100.77.0/24',
  '202.12.73.0/24',
  '202.12.74.0/24',
  '202.29.144.0/21',
  '122.154.60.0/23',
];

/** Global IPv6 ทางการของ ม.อ. (UniNet + NT สัญญา 1 ต.ค. 2026 – 30 ก.ย. 2027) */
export const PSU_AS9464_IPV6_CIDRS: readonly string[] = [
  '2001:3c8:9009::/48',
  '2001:c38:9718::/48',
];

/**
 * ช่วง IP ขาออก ISP3 (3BB / AWN Leased Line · AS45758) ผ่าน SD-WAN ของ ม.อ.
 * อ้างอิง: https://net.psu.ac.th/local/backbone/psu-pub-ip.jpg (สัญญา 1 ต.ค. 2026 – 30 ก.ย. 2027)
 */
export const PSU_COMMERCIAL_UPLINK_CIDRS: readonly string[] = [
  '110.164.246.0/23',
  '2403:6200:7802::/48',
];

/** ช่วง Public IPv4 ของคณะแพทยศาสตร์ ม.อ. (Faculty of Medicine @PSU — จากตารางทางการ net.psu.ac.th) */
export const PSU_FACULTY_OF_MEDICINE_CIDRS: readonly string[] = [
  '61.19.201.0/26',
  '61.19.201.128/26',
];

export const PSU_AS9464_CIDRS: readonly string[] = [
  ...PSU_AS9464_IPV4_CIDRS,
  ...PSU_AS9464_IPV6_CIDRS,
  ...PSU_COMMERCIAL_UPLINK_CIDRS,
  ...PSU_FACULTY_OF_MEDICINE_CIDRS,
];

type CompiledRule =
  | { kind: 'v4'; rule: string; net: number; mask: number }
  | { kind: 'v6'; rule: string; groups: number[]; prefix: number };

let compiledDefaultPsuRules: CompiledRule[] | null = null;
function getCompiledDefaultPsuRules(): CompiledRule[] {
  if (compiledDefaultPsuRules) return compiledDefaultPsuRules;
  const out: CompiledRule[] = [];
  for (const raw of PSU_AS9464_CIDRS) {
    const slashIdx = raw.indexOf('/');
    const entryIp = normalizeIp(slashIdx === -1 ? raw : raw.slice(0, slashIdx));
    const prefixRaw = slashIdx === -1 ? null : raw.slice(slashIdx + 1).trim();
    const v4 = parseIpv4ToInt(entryIp);
    if (v4 !== null) {
      const prefix = prefixRaw === null ? 32 : Number(prefixRaw);
      const mask = prefix === 0 ? 0 : prefix === 32 ? 0xffffffff : (~0 << (32 - prefix)) >>> 0;
      out.push({ kind: 'v4', rule: raw, net: (v4 & mask) >>> 0, mask });
      continue;
    }
    const v6 = parseIpv6ToGroups(entryIp);
    if (v6 !== null) {
      const prefix = prefixRaw === null ? 128 : Number(prefixRaw);
      out.push({ kind: 'v6', rule: raw, groups: v6, prefix });
    }
  }
  compiledDefaultPsuRules = out;
  return out;
}

export const PRIMARY_PUBLIC_ORIGIN = 'https://event.psuscc.club';

export type PsuNetworkAccessSettings = {
  /** เปิดโหมดอนุญาตเฉพาะเครือข่าย ม.อ. */
  enabled: boolean;
  /** รวมช่วง IP มาตรฐานของ ม.อ. (AS9464) อัตโนมัติ */
  includeDefaultPsuCidrs: boolean;
  /** ช่วง IP / CIDR ของเครือข่าย ม.อ. เพิ่มเติม (เช่น NAT เฉพาะจุดของ PSU Wi-Fi / หอพัก) */
  extraCidrs: string[];
  /** IP หรือ CIDR ข้อยกเว้นสำหรับแอดมิน / ทีมงาน */
  adminAllowIps: string[];
  /** บล็อกการเข้าถึงผ่านโดเมน *.vercel.app โดยตรง (บังคับใช้ event.psuscc.club) */
  blockVercelPreviewHosts: boolean;
  /** บล็อกไม่ให้ Search Engine เก็บข้อมูล (X-Robots-Tag: noindex, nofollow + robots.txt) */
  blockSearchIndexing: boolean;
  /** อนุญาตเข้าหน้า /admin และ /api/admin/* จากนอกเน็ต ม.อ. ได้ (ป้องกันแอดมินล็อกตัวเอง) */
  allowAdminOutsidePsu: boolean;
  /** ข้อความแจ้งเตือนภาษาไทยเพิ่มเติมบนหน้าแจ้งเตือน */
  customMessage: string;
};

export const DEFAULT_PSU_NETWORK_ACCESS: PsuNetworkAccessSettings = {
  enabled: false,
  includeDefaultPsuCidrs: true,
  extraCidrs: [],
  adminAllowIps: [],
  blockVercelPreviewHosts: false,
  blockSearchIndexing: false,
  allowAdminOutsidePsu: true,
  customMessage: '',
};

/** ทำความสะอาดสตริง IP (ตัดพอร์ต, ช่องว่าง, และแปลง ::ffff:a.b.c.d -> a.b.c.d) */
export function normalizeIp(raw: string | null | undefined): string {
  if (!raw) return '';
  let s = raw.trim();
  if (!s) return '';
  // กรณี [2001:...]:443
  if (s.startsWith('[')) {
    const end = s.indexOf(']');
    if (end > 1) s = s.slice(1, end);
  } else if (/^\d{1,3}(?:\.\d{1,3}){3}:\d+$/.test(s)) {
    s = s.split(':')[0];
  }
  // ตัด zone index เช่น fe80::1%eth0
  const pct = s.indexOf('%');
  if (pct !== -1) s = s.slice(0, pct);
  s = s.toLowerCase();
  const mapped = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/.exec(s);
  if (mapped) return mapped[1];
  return s;
}

/** แปลง IPv4 เป็น unsigned 32-bit integer (null หากไม่ถูกต้อง) */
export function parseIpv4ToInt(ip: string): number | null {
  const parts = ip.split('.');
  if (parts.length !== 4) return null;
  let val = 0;
  for (const p of parts) {
    if (!/^\d{1,3}$/.test(p)) return null;
    if (p.length > 1 && p.startsWith('0')) return null;
    const n = Number(p);
    if (n < 0 || n > 255) return null;
    val = (val << 8) | n;
  }
  return val >>> 0;
}

/** แปลง IPv6 (รองรับ :: ย่อ และ IPv4-embedded ท้าย) เป็นอาเรย์ 8 กลุ่ม 16-bit (null หากไม่ถูกต้อง) */
export function parseIpv6ToGroups(rawIp: string): number[] | null {
  const ip = rawIp.trim().toLowerCase();
  if (!ip.includes(':')) return null;
  const doubleColonParts = ip.split('::');
  if (doubleColonParts.length > 2) return null;

  const expandSide = (side: string): number[] | null => {
    if (!side) return [];
    const tokens = side.split(':');
    const groups: number[] = [];
    for (let i = 0; i < tokens.length; i++) {
      const tok = tokens[i];
      if (!tok) return null;
      if (i === tokens.length - 1 && tok.includes('.')) {
        const v4 = parseIpv4ToInt(tok);
        if (v4 === null) return null;
        groups.push((v4 >>> 16) & 0xffff, v4 & 0xffff);
      } else {
        if (!/^[0-9a-f]{1,4}$/.test(tok)) return null;
        groups.push(parseInt(tok, 16));
      }
    }
    return groups;
  };

  if (doubleColonParts.length === 2) {
    const left = expandSide(doubleColonParts[0]);
    const right = expandSide(doubleColonParts[1]);
    if (!left || !right) return null;
    const missing = 8 - (left.length + right.length);
    if (missing < 1) return null;
    return [...left, ...Array<number>(missing).fill(0), ...right];
  }
  const full = expandSide(ip);
  if (!full || full.length !== 8) return null;
  return full;
}

function ipv6GroupsMatchPrefix(a: readonly number[], b: readonly number[], prefix: number): boolean {
  const fullGroups = Math.floor(prefix / 16);
  for (let i = 0; i < fullGroups; i++) {
    if (a[i] !== b[i]) return false;
  }
  const remBits = prefix % 16;
  if (remBits > 0) {
    const mask = (0xffff << (16 - remBits)) & 0xffff;
    if ((a[fullGroups] & mask) !== (b[fullGroups] & mask)) return false;
  }
  return true;
}

/** ตรวจว่าข้อความเป็น IP เดี่ยว (IPv4 หรือ IPv6 ไม่มี /prefix) ที่ถูกต้องหรือไม่ */
export function isValidSingleIp(raw: string): boolean {
  const ip = normalizeIp(raw);
  if (!ip || ip.includes('/')) return false;
  return parseIpv4ToInt(ip) !== null || parseIpv6ToGroups(ip) !== null;
}

/** สร้างช่วง CIDR แนะนำจาก IP เดี่ยว (IPv4 -> /24, IPv6 -> /48) สำหรับปุ่มเพิ่มช่วงในหน้าแอดมิน */
export function suggestSubnetCidr(rawIp: string): string | null {
  const ip = normalizeIp(rawIp);
  if (!ip || ip.includes('/')) return null;
  const v4 = parseIpv4ToInt(ip);
  if (v4 !== null) {
    const a = (v4 >>> 24) & 0xff;
    const b = (v4 >>> 16) & 0xff;
    const c = (v4 >>> 8) & 0xff;
    return `${a}.${b}.${c}.0/24`;
  }
  const v6 = parseIpv6ToGroups(ip);
  if (v6 !== null) {
    return `${v6[0].toString(16)}:${v6[1].toString(16)}:${v6[2].toString(16)}::/48`;
  }
  return null;
}

/** ตรวจว่าข้อความเป็น IP เดี่ยว หรือ CIDR (IPv4/IPv6) ที่ถูกต้องหรือไม่ */
export function isValidIpOrCidr(entry: string): boolean {
  const s = entry.trim();
  if (!s) return false;
  const slashIdx = s.indexOf('/');
  const ipPart = normalizeIp(slashIdx === -1 ? s : s.slice(0, slashIdx));
  const prefixRaw = slashIdx === -1 ? null : s.slice(slashIdx + 1).trim();

  const v4 = parseIpv4ToInt(ipPart);
  if (v4 !== null) {
    if (prefixRaw === null) return true;
    if (!/^\d{1,2}$/.test(prefixRaw)) return false;
    const p = Number(prefixRaw);
    return p >= 0 && p <= 32;
  }

  const v6 = parseIpv6ToGroups(ipPart);
  if (v6 !== null) {
    if (prefixRaw === null) return true;
    if (!/^\d{1,3}$/.test(prefixRaw)) return false;
    const p = Number(prefixRaw);
    return p >= 0 && p <= 128;
  }

  return false;
}

/** ตรวจว่า IP เป้าหมายตรงกับ IP เดี่ยว หรืออยู่ในช่วง CIDR หรือไม่ */
export function ipMatchesEntry(rawClientIp: string, rawEntry: string): boolean {
  const clientIp = normalizeIp(rawClientIp);
  const entry = rawEntry.trim();
  if (!clientIp || !entry) return false;

  const slashIdx = entry.indexOf('/');
  const entryIp = normalizeIp(slashIdx === -1 ? entry : entry.slice(0, slashIdx));
  const prefixRaw = slashIdx === -1 ? null : entry.slice(slashIdx + 1).trim();

  const clientV4 = parseIpv4ToInt(clientIp);
  const entryV4 = parseIpv4ToInt(entryIp);
  if (clientV4 !== null && entryV4 !== null) {
    const prefix = prefixRaw === null ? 32 : Number(prefixRaw);
    if (!Number.isInteger(prefix) || prefix < 0 || prefix > 32) return false;
    if (prefix === 0) return true;
    const mask = prefix === 32 ? 0xffffffff : (~0 << (32 - prefix)) >>> 0;
    return ((clientV4 & mask) >>> 0) === ((entryV4 & mask) >>> 0);
  }

  const clientV6 = parseIpv6ToGroups(clientIp);
  const entryV6 = parseIpv6ToGroups(entryIp);
  if (clientV6 !== null && entryV6 !== null) {
    const prefix = prefixRaw === null ? 128 : Number(prefixRaw);
    if (!Number.isInteger(prefix) || prefix < 0 || prefix > 128) return false;
    if (prefix === 0) return true;
    return ipv6GroupsMatchPrefix(clientV6, entryV6, prefix);
  }

  return false;
}

/** แปลงข้อความหลายบรรทัดหรือคั่นจุลภาคเป็นรายการ IP/CIDR ที่สะอาด (ตัดคอมเมนต์หลัง #) */
export function parseIpEntryList(raw: string): string[] {
  const lines = raw.split(/\r?\n/);
  const items: string[] = [];
  for (const line of lines) {
    const noComment = line.split('#')[0] ?? '';
    for (const part of noComment.split(/[,;\s]+/)) {
      const cleaned = part.trim();
      if (cleaned) items.push(cleaned);
    }
  }
  return Array.from(new Set(items)).slice(0, 200);
}

/** แยก IP/CIDR ที่ถูกต้องและไม่ถูกต้อง (ใช้แจ้งเตือนบนหน้า Admin UI) */
export function partitionIpEntries(entries: readonly string[]): { valid: string[]; invalid: string[] } {
  const valid: string[] = [];
  const invalid: string[] = [];
  for (const e of entries) {
    const s = e.trim();
    if (!s) continue;
    if (isValidIpOrCidr(s)) valid.push(s);
    else invalid.push(s);
  }
  return { valid, invalid };
}

export function normalizePsuNetworkAccess(raw: unknown): PsuNetworkAccessSettings {
  const d = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const cleanList = (v: unknown) =>
    Array.isArray(v)
      ? Array.from(new Set(v.map((x) => String(x ?? '').trim()).filter((x) => isValidIpOrCidr(x)))).slice(0, 200)
      : [];
  return {
    enabled: d.enabled === true,
    includeDefaultPsuCidrs: d.includeDefaultPsuCidrs !== false,
    extraCidrs: cleanList(d.extraCidrs),
    adminAllowIps: cleanList(d.adminAllowIps),
    blockVercelPreviewHosts: d.blockVercelPreviewHosts === true,
    blockSearchIndexing: d.blockSearchIndexing === true,
    allowAdminOutsidePsu: d.allowAdminOutsidePsu !== false,
    customMessage: typeof d.customMessage === 'string' ? d.customMessage.trim().slice(0, 400) : '',
  };
}

/**
 * ดึง IP จริงของผู้ใช้จาก Request Headers
 * - ผ่าน Cloudflare (event.psuscc.club): ให้สิทธิ์ CF-Connecting-IP / True-Client-IP ก่อน (เพราะ x-real-ip บน Vercel จะเป็น IP ของ Cloudflare Edge)
 * - ผ่าน Vercel โดยตรง: ใช้ x-vercel-forwarded-for / x-real-ip / x-forwarded-for
 */
export function extractClientIpFromHeaders(getHeader: (name: string) => string | null): string {
  for (const h of ['cf-connecting-ip', 'true-client-ip']) {
    const ip = normalizeIp(getHeader(h));
    if (ip && isValidSingleIp(ip)) return ip;
  }

  for (const h of ['x-vercel-forwarded-for', 'x-real-ip']) {
    const raw = getHeader(h) || '';
    for (const part of raw.split(',')) {
      const ip = normalizeIp(part);
      if (ip && isValidSingleIp(ip)) return ip;
    }
  }

  const xff = getHeader('x-forwarded-for') || '';
  for (const part of xff.split(',')) {
    const ip = normalizeIp(part);
    if (ip && isValidSingleIp(ip)) return ip;
  }

  return '';
}

/** ตรวจว่า Host เป็นโดเมน *.vercel.app ที่ควรถูกบล็อกหรือไม่ */
export function isVercelPreviewHost(rawHost: string | null | undefined): boolean {
  const first = (rawHost || '').split(',')[0] ?? '';
  const host = first.trim().toLowerCase().split(':')[0];
  if (!host) return false;
  return host === 'vercel.app' || host.endsWith('.vercel.app');
}

/** ตรวจว่า IP เป็น localhost (สำหรับรันพัฒนาในเครื่อง) */
export function isLocalhostIp(rawIp: string): boolean {
  const ip = normalizeIp(rawIp);
  return ip === '127.0.0.1' || ip === '::1';
}

/** ตรวจว่า IP นี้ได้รับอนุญาตตามกฎเครือข่าย ม.อ. และข้อยกเว้นแอดมินหรือไม่ */
export function checkIpAgainstPsuSettings(
  clientIp: string,
  settings: PsuNetworkAccessSettings
): { allowed: boolean; matchedBy: 'localhost' | 'admin_allow' | 'psu_default' | 'psu_extra' | null; matchedRule: string | null } {
  const ip = normalizeIp(clientIp);
  if (!ip) {
    return { allowed: false, matchedBy: null, matchedRule: null };
  }
  if (ip === '127.0.0.1' || ip === '::1') {
    return { allowed: true, matchedBy: 'localhost', matchedRule: ip };
  }
  for (const rule of settings.adminAllowIps) {
    if (ipMatchesEntry(ip, rule)) {
      return { allowed: true, matchedBy: 'admin_allow', matchedRule: rule };
    }
  }
  if (settings.includeDefaultPsuCidrs) {
    const v4 = parseIpv4ToInt(ip);
    if (v4 !== null) {
      for (const r of getCompiledDefaultPsuRules()) {
        if (r.kind === 'v4' && ((v4 & r.mask) >>> 0) === r.net) {
          return { allowed: true, matchedBy: 'psu_default', matchedRule: r.rule };
        }
      }
    } else {
      const v6 = parseIpv6ToGroups(ip);
      if (v6 !== null) {
        for (const r of getCompiledDefaultPsuRules()) {
          if (r.kind === 'v6' && (r.prefix === 0 || ipv6GroupsMatchPrefix(v6, r.groups, r.prefix))) {
            return { allowed: true, matchedBy: 'psu_default', matchedRule: r.rule };
          }
        }
      }
    }
  }
  for (const rule of settings.extraCidrs) {
    if (ipMatchesEntry(ip, rule)) {
      return { allowed: true, matchedBy: 'psu_extra', matchedRule: rule };
    }
  }
  return { allowed: false, matchedBy: null, matchedRule: null };
}

/** พาธที่ต้องเข้าได้เสมอเพื่อไม่ให้หน้าแจ้งเตือนหรือระบบงานเบื้องหลังพัง */
function isAlwaysAllowedPath(pathname: string): boolean {
  return (
    pathname === '/psu-network-only' ||
    pathname === '/maintenance' ||
    pathname === '/robots.txt' ||
    pathname === '/manifest.json' ||
    pathname.startsWith('/_next/') ||
    // Vercel Cron และ Webhook ป้องกันด้วยรหัสลับใน route handler อยู่แล้ว
    pathname.startsWith('/api/cron/') ||
    pathname.startsWith('/api/webhooks/')
  );
}

/** พาธที่อนุญาตให้แอดมินเข้าจากนอกเน็ต ม.อ. ได้เมื่อเปิด allowAdminOutsidePsu */
function isAdminBypassPath(pathname: string): boolean {
  return (
    pathname === '/admin' ||
    pathname.startsWith('/admin/') ||
    pathname.startsWith('/api/admin/') ||
    pathname.startsWith('/api/auth/') ||
    pathname.startsWith('/api/invites/') ||
    pathname === '/api/site-config' ||
    pathname === '/api/realtime' ||
    pathname === '/api/dynamic-qr/current' ||
    pathname === '/api/places/search' ||
    pathname === '/api/ai-image' ||
    pathname === '/api/images' ||
    pathname.startsWith('/api/media/') ||
    pathname.startsWith('/api/signup-cover/') ||
    pathname.startsWith('/api/card-art/') ||
    pathname.startsWith('/api/card-photo/')
  );
}

export type NetworkAccessDecision = {
  allowed: boolean;
  reason: 'ok' | 'vercel_host_blocked' | 'outside_psu_network';
  matchedBy: 'always_allowed' | 'admin_bypass' | 'localhost' | 'admin_allow' | 'psu_default' | 'psu_extra' | 'open' | null;
  matchedRule: string | null;
  clientIp: string;
  shouldNoIndex: boolean;
};

/** ตัดสินใจอนุญาต/บล็อกสำหรับ 1 HTTP Request (ใช้โดยตรงใน src/proxy.ts) */
export function evaluateNetworkAccess(input: {
  settings: PsuNetworkAccessSettings;
  clientIp: string;
  host: string;
  pathname: string;
}): NetworkAccessDecision {
  const { settings, clientIp, host, pathname } = input;
  const shouldNoIndex = settings.blockSearchIndexing || settings.enabled;

  if (isAlwaysAllowedPath(pathname)) {
    return {
      allowed: true,
      reason: 'ok',
      matchedBy: 'always_allowed',
      matchedRule: null,
      clientIp,
      shouldNoIndex,
    };
  }

  // 1) บล็อกการเข้าผ่าน *.vercel.app โดยตรง (ทำงานได้แม้ยังไม่เปิดโหมดเฉพาะเน็ต ม.อ.)
  if (settings.blockVercelPreviewHosts && isVercelPreviewHost(host)) {
    return {
      allowed: false,
      reason: 'vercel_host_blocked',
      matchedBy: null,
      matchedRule: host,
      clientIp,
      shouldNoIndex: true,
    };
  }

  // 2) โหมดเฉพาะเน็ต ม.อ. ปิดอยู่ → เปิดให้เข้าตามปกติ
  if (!settings.enabled) {
    return {
      allowed: true,
      reason: 'ok',
      matchedBy: 'open',
      matchedRule: null,
      clientIp,
      shouldNoIndex,
    };
  }

  // 3) อนุญาตหน้าแอดมินจากนอกเน็ต ม.อ. (กันล็อกตัวเอง)
  if (settings.allowAdminOutsidePsu && isAdminBypassPath(pathname)) {
    return {
      allowed: true,
      reason: 'ok',
      matchedBy: 'admin_bypass',
      matchedRule: null,
      clientIp,
      shouldNoIndex,
    };
  }

  // 4) ตรวจ IP กับ AS9464 + extraCidrs + adminAllowIps
  const check = checkIpAgainstPsuSettings(clientIp, settings);
  if (check.allowed) {
    return {
      allowed: true,
      reason: 'ok',
      matchedBy: check.matchedBy,
      matchedRule: check.matchedRule,
      clientIp,
      shouldNoIndex,
    };
  }

  return {
    allowed: false,
    reason: 'outside_psu_network',
    matchedBy: null,
    matchedRule: null,
    clientIp,
    shouldNoIndex: true,
  };
}
