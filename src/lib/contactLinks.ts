/**
 * ตัวแยกและแปลงช่องทางติดต่อ (IG, Facebook, LINE, เบอร์โทร, TikTok) ให้สะอาดและกดเปิดลิงก์ได้ทันที
 * ฟังก์ชันบริสุทธิ์ — ใช้ร่วมกันได้ทั้งฝั่งเซิร์ฟเวอร์ หน้าเว็บ และ unit tests
 */

export type ContactPlatform = 'ig' | 'fb' | 'line' | 'phone' | 'tiktok' | 'other';

export type ParsedContact = {
  platform: ContactPlatform;
  /** ป้ายสั้น ๆ เช่น IG, FB, LINE, โทร, TikTok, ติดต่อ */
  label: string;
  /** ข้อความสำหรับแสดงผล (สะอาด ไม่ซ้ำป้าย เช่น @sekiro_iz, Hanif Doloh, 063-474-9179) */
  value: string;
  /** ข้อความสำหรับคัดลอกลงคลิปบอร์ด (เช่น sekiro_iz, Hanif Doloh, 0634749179) */
  copyValue: string;
  /** ลิงก์สำหรับกดเปิดโดยตรง (null หากไม่เหมาะจะสร้างลิงก์) */
  href: string | null;
  /** คำอธิบายการกดลิงก์ (ใช้กับ title / aria-label) */
  actionLabel: string;
};

const PLATFORM_LABELS: Record<ContactPlatform, string> = {
  ig: 'IG',
  fb: 'FB',
  line: 'LINE',
  phone: 'โทร',
  tiktok: 'TikTok',
  other: 'ติดต่อ',
};

const EMPTY_PLACEHOLDER_RE = /^[-–—_./\\•*]+$|^(ไม่มี|none|n\/a|null|ไม่ระบุ|ยังไม่มี)$/i;

/** ตรวจว่าข้อความเป็น username Instagram ที่ถูกต้องตามกฎ (a-z, 0-9, ., _ ไม่เกิน 30 ตัว ไม่มีช่องว่าง) */
export function isValidInstagramHandle(raw: string): boolean {
  const s = raw.trim().replace(/^@+/, '');
  if (!s || s.length > 30) return false;
  if (!/^[A-Za-z0-9._]+$/.test(s)) return false;
  if (s.startsWith('.') || s.endsWith('.') || s.includes('..')) return false;
  return true;
}

/** จัดรูปแบบเบอร์โทรไทย 9-10 หลักให้อ่านง่าย */
export function formatThaiPhone(digits: string): string {
  if (digits.length === 10) return `${digits.slice(0, 3)}-${digits.slice(3, 6)}-${digits.slice(6)}`;
  if (digits.length === 9) return `${digits.slice(0, 2)}-${digits.slice(2, 5)}-${digits.slice(5)}`;
  return digits;
}

function extractThaiPhoneDigits(raw: string): string | null {
  const trimmed = raw.trim();
  if (!/^[\d\s\-()+.]{9,18}$/.test(trimmed)) return null;
  let digits = trimmed.replace(/\D/g, '');
  if (digits.startsWith('66') && (digits.length === 10 || digits.length === 11)) {
    digits = '0' + digits.slice(2);
  }
  if (/^0[2-9]\d{7,8}$/.test(digits)) return digits;
  return null;
}

function normalizeUrl(raw: string): string | null {
  const s = raw.trim().replace(/[),.;]+$/, '');
  if (/^https?:\/\//i.test(s)) return s;
  if (/^(?:www\.|m\.)?(?:instagram\.com|facebook\.com|fb\.com|line\.me|tiktok\.com)\//i.test(s)) {
    return `https://${s}`;
  }
  return null;
}

function tryParseUrlContact(raw: string): ParsedContact | null {
  const urlStr = normalizeUrl(raw);
  if (!urlStr) return null;
  let url: URL;
  try {
    url = new URL(urlStr);
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase().replace(/^www\.|^m\./, '');
  const segs = url.pathname.split('/').filter(Boolean);

  if (host === 'instagram.com' || host === 'instagr.am') {
    const first = segs[0] || '';
    if (first && !['p', 'reel', 'reels', 'stories', 'explore', 'accounts'].includes(first.toLowerCase())) {
      const handle = first.replace(/^@+/, '');
      if (isValidInstagramHandle(handle)) {
        return {
          platform: 'ig',
          label: 'IG',
          value: `@${handle}`,
          copyValue: handle,
          href: `https://www.instagram.com/${encodeURIComponent(handle)}/`,
          actionLabel: `เปิด Instagram @${handle}`,
        };
      }
    }
    return {
      platform: 'ig',
      label: 'IG',
      value: url.pathname.replace(/^\/+|\/+$/g, '') || 'Instagram',
      copyValue: urlStr,
      href: urlStr,
      actionLabel: 'เปิดลิงก์ Instagram',
    };
  }

  if (host === 'facebook.com' || host === 'fb.com' || host === 'fb.me') {
    const first = segs[0] || '';
    const display =
      first && first.toLowerCase() !== 'profile.php' && first.toLowerCase() !== 'share'
        ? decodeURIComponent(first)
        : 'โปรไฟล์ Facebook';
    return {
      platform: 'fb',
      label: 'FB',
      value: display,
      copyValue: urlStr,
      href: urlStr,
      actionLabel: `เปิด Facebook (${display})`,
    };
  }

  if (host === 'line.me' || host === 'lin.ee') {
    const rawId = segs[segs.length - 1] || '';
    const id = rawId.replace(/^~/, '');
    return {
      platform: 'line',
      label: 'LINE',
      value: id || 'LINE',
      copyValue: id || urlStr,
      href: urlStr,
      actionLabel: 'เปิด LINE',
    };
  }

  if (host === 'tiktok.com') {
    const first = (segs[0] || '').replace(/^@+/, '');
    return {
      platform: 'tiktok',
      label: 'TikTok',
      value: first ? `@${first}` : 'TikTok',
      copyValue: first || urlStr,
      href: first ? `https://www.tiktok.com/@${encodeURIComponent(first)}` : urlStr,
      actionLabel: 'เปิด TikTok',
    };
  }

  return {
    platform: 'other',
    label: 'ลิงก์',
    value: host,
    copyValue: urlStr,
    href: urlStr,
    actionLabel: `เปิดลิงก์ ${host}`,
  };
}

type PrefixMarker = {
  platform: ContactPlatform;
  /** รูปแบบคำนำหน้าเมื่ออยู่ต้นข้อความ หรือแยกหลายช่องทางในคำตอบเดียว */
  re: RegExp;
};

/** ลำดับสำคัญ: คำยาวก่อนคำสั้น เพื่อไม่ให้ตัดคำกลางคัน */
const MARKER_PATTERNS: Array<{ platform: ContactPlatform; token: string }> = [
  { platform: 'ig', token: 'instagram' },
  { platform: 'ig', token: 'insta' },
  { platform: 'ig', token: 'ig' },
  { platform: 'ig', token: 'ไอจี' },
  { platform: 'ig', token: 'อจ\\.' },
  { platform: 'ig', token: 'อจ' },
  { platform: 'ig', token: 'จี' },
  { platform: 'fb', token: 'facebook' },
  { platform: 'fb', token: 'fb' },
  { platform: 'fb', token: 'เฟสบุ๊ค' },
  { platform: 'fb', token: 'เฟซบุ๊ค' },
  { platform: 'fb', token: 'เฟสบุค' },
  { platform: 'fb', token: 'เฟซบุค' },
  { platform: 'fb', token: 'เฟส' },
  { platform: 'fb', token: 'เฟซ' },
  { platform: 'line', token: 'line\\s*id' },
  { platform: 'line', token: 'id\\s*line' },
  { platform: 'line', token: 'line' },
  { platform: 'line', token: 'ไลน์' },
  { platform: 'tiktok', token: 'tiktok' },
  { platform: 'tiktok', token: 'ติ๊กต็อก' },
  { platform: 'phone', token: 'เบอร์โทร(?:ศัพท์)?' },
  { platform: 'phone', token: 'เบอร์' },
  { platform: 'phone', token: 'โทร(?:ศัพท์)?' },
  { platform: 'phone', token: 'phone' },
  { platform: 'phone', token: 'tel' },
];

const INLINE_MARKER_MAP: PrefixMarker[] = MARKER_PATTERNS.map(({ platform, token }) => ({
  platform,
  re: new RegExp(`^(?:${token})`, 'i'),
}));

/**
 * ตรวจจับตำแหน่งคำนำหน้าแพลตฟอร์มภายในข้อความเดียว เพื่อรองรับคนที่กรอกหลายช่องทางในช่องเดียว
 * เช่น "Ig: Iqque_ab facebook : Iqque ab", "FB : A, IG : B", "เฟส:สมชาย จี:somchai", "FB:A เบอร์:0634749179"
 */
const SPLIT_MARKER_RE = new RegExp(
  `(^|[\\s,;/|\\n]+)(` +
    [
      'instagram',
      'insta',
      'ig',
      'ไอจี',
      'อจ\\.',
      'facebook',
      'fb',
      'เฟสบุ๊ค',
      'เฟซบุ๊ค',
      'เฟสบุค',
      'เฟซบุค',
      'เฟส',
      'เฟซ',
      'line\\s*id',
      'id\\s*line',
      'line',
      'ไลน์',
      'tiktok',
      'ติ๊กต็อก',
      'เบอร์โทร(?:ศัพท์)?',
      'เบอร์',
      'โทร(?:ศัพท์)?',
      'phone',
      'tel',
    ].join('|') +
    `|จี(?=\\s*[:：=])` +
    `|อจ(?=\\s*[:：=])` +
    `)(?=\\s*[:：=]|\\s+(?![\\s,;/|]))`,
  'gi'
);

type RawSegment = {
  explicitPlatform: ContactPlatform | null;
  text: string;
};

function detectPlatformFromToken(token: string): ContactPlatform {
  const t = token.trim();
  for (const m of INLINE_MARKER_MAP) {
    if (m.re.test(t)) return m.platform;
  }
  return 'other';
}

function splitIntoSegments(raw: string): RawSegment[] {
  const input = raw.trim();
  if (!input || EMPTY_PLACEHOLDER_RE.test(input)) return [];

  // หากทั้งข้อความเป็น URL เดี่ยว (เช่น https://www.instagram.com/9thanz?...) ไม่ต้องแยกตามเครื่องหมายข้างใน
  if (/^https?:\/\/\S+$/i.test(input)) {
    return [{ explicitPlatform: null, text: input }];
  }

  const hits: Array<{ sepStart: number; tokenStart: number; tokenEnd: number; platform: ContactPlatform }> = [];
  SPLIT_MARKER_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = SPLIT_MARKER_RE.exec(input)) !== null) {
    const sep = m[1] || '';
    const tok = m[2] || '';
    const sepStart = m.index;
    const tokenStart = m.index + sep.length;
    const tokenEnd = tokenStart + tok.length;

    // กันกรณีคำว่า "ig" หรือ "fb" เป็นส่วนหนึ่งของ URL เช่น https://instagram.com/...
    const before = input.slice(0, tokenStart);
    if (/https?:\/\/\S*$/i.test(before)) continue;

    hits.push({
      sepStart,
      tokenStart,
      tokenEnd,
      platform: detectPlatformFromToken(tok),
    });
  }

  if (hits.length === 0) {
    // ไม่มีคำนำหน้าแพลตฟอร์ม — แยกตามบรรทัด หรือ comma/slash ถ้าไม่ได้อยู่ใน URL
    const parts = input
      .split(/\r?\n|\s+[|/]\s+|\s*,\s*(?=(?:https?:\/\/|@|0\d{8,9}\b))/)
      .map((s) => s.trim())
      .filter((s) => s && !EMPTY_PLACEHOLDER_RE.test(s));
    return parts.map((text) => ({ explicitPlatform: null, text }));
  }

  const segs: RawSegment[] = [];
  // ข้อความก่อน marker แรก (ถ้ามี เช่น "somchai_x, FB: Somchai")
  if (hits[0].sepStart > 0) {
    const head = input.slice(0, hits[0].sepStart).replace(/[\s,;/|]+$/g, '').trim();
    if (head && !EMPTY_PLACEHOLDER_RE.test(head)) {
      segs.push({ explicitPlatform: null, text: head });
    }
  }

  for (let i = 0; i < hits.length; i++) {
    const cur = hits[i];
    const nextStart = i + 1 < hits.length ? hits[i + 1].sepStart : input.length;
    let body = input.slice(cur.tokenEnd, nextStart);
    body = body.replace(/^[\s:：=.\-–—]+/, '').replace(/[\s,;/|]+$/g, '').trim();
    if (!body || EMPTY_PLACEHOLDER_RE.test(body)) continue;
    segs.push({ explicitPlatform: cur.platform, text: body });
  }

  return segs;
}

function questionPlatformHints(question: string): {
  mentionsIg: boolean;
  mentionsFb: boolean;
  mentionsLine: boolean;
  mentionsPhone: boolean;
  mentionsTiktok: boolean;
} {
  return {
    mentionsIg: /instagram|\big\b|ไอจี/i.test(question),
    mentionsFb: /facebook|\bfb\b|เฟซ|เฟส/i.test(question),
    mentionsLine: /\bline\b|ไลน์/i.test(question),
    mentionsPhone: /โทร|\bphone\b|\btel\b|เบอร์/i.test(question),
    mentionsTiktok: /tiktok|ติ๊กต็อก/i.test(question),
  };
}

function buildContactForPlatform(platform: ContactPlatform, rawBody: string): ParsedContact | null {
  const cleaned = rawBody.trim();
  if (!cleaned || EMPTY_PLACEHOLDER_RE.test(cleaned)) return null;

  // ถ้าเนื้อหาเป็น URL โดยตรง (เช่น IG: https://www.instagram.com/...)
  const asUrl = tryParseUrlContact(cleaned);
  if (asUrl) return asUrl;

  if (platform === 'phone') {
    const digits = extractThaiPhoneDigits(cleaned);
    if (digits) {
      return {
        platform: 'phone',
        label: 'โทร',
        value: formatThaiPhone(digits),
        copyValue: digits,
        href: `tel:${digits}`,
        actionLabel: `โทร ${formatThaiPhone(digits)}`,
      };
    }
    return {
      platform: 'phone',
      label: 'โทร',
      value: cleaned,
      copyValue: cleaned,
      href: null,
      actionLabel: 'คัดลอกเบอร์โทร',
    };
  }

  if (platform === 'ig') {
    const handle = cleaned.replace(/^@+/, '').trim();
    if (isValidInstagramHandle(handle)) {
      return {
        platform: 'ig',
        label: 'IG',
        value: `@${handle}`,
        copyValue: handle,
        href: `https://www.instagram.com/${encodeURIComponent(handle)}/`,
        actionLabel: `เปิด Instagram @${handle}`,
      };
    }
    // ชื่อที่มีช่องว่างหรือภาษาไทยภายใต้ป้าย IG (อาจเป็นชื่อแสดงผล) — ไม่ลิงก์ไป URL 404 ให้กดคัดลอกแทน
    return {
      platform: 'ig',
      label: 'IG',
      value: cleaned,
      copyValue: cleaned,
      href: null,
      actionLabel: `คัดลอก IG ${cleaned}`,
    };
  }

  if (platform === 'fb') {
    const name = cleaned.replace(/^@+/, '').trim();
    return {
      platform: 'fb',
      label: 'FB',
      value: name,
      copyValue: name,
      href: `https://www.facebook.com/search/people/?q=${encodeURIComponent(name)}`,
      actionLabel: `ค้นหา “${name}” ใน Facebook`,
    };
  }

  if (platform === 'line') {
    const id = cleaned.replace(/^@+/, '').trim();
    const validId = /^[A-Za-z0-9._-]{2,40}$/.test(id);
    return {
      platform: 'line',
      label: 'LINE',
      value: id,
      copyValue: id,
      href: validId ? `https://line.me/ti/p/~${encodeURIComponent(id)}` : null,
      actionLabel: validId ? `เพิ่มเพื่อน LINE (${id})` : `คัดลอก LINE ${id}`,
    };
  }

  if (platform === 'tiktok') {
    const handle = cleaned.replace(/^@+/, '').trim();
    const valid = /^[A-Za-z0-9._]{2,30}$/.test(handle);
    return {
      platform: 'tiktok',
      label: 'TikTok',
      value: valid ? `@${handle}` : handle,
      copyValue: handle,
      href: valid ? `https://www.tiktok.com/@${encodeURIComponent(handle)}` : null,
      actionLabel: valid ? `เปิด TikTok @${handle}` : `คัดลอก TikTok ${handle}`,
    };
  }

  return {
    platform: 'other',
    label: PLATFORM_LABELS.other,
    value: cleaned,
    copyValue: cleaned,
    href: null,
    actionLabel: `คัดลอก ${cleaned}`,
  };
}

function inferPlatformForUnlabeled(text: string, question: string): ContactPlatform {
  if (extractThaiPhoneDigits(text)) return 'phone';
  if (text.startsWith('@') && isValidInstagramHandle(text)) return 'ig';

  const hints = questionPlatformHints(question);
  const onlyOneHint =
    [hints.mentionsIg, hints.mentionsFb, hints.mentionsLine, hints.mentionsPhone, hints.mentionsTiktok].filter(Boolean)
      .length === 1;

  // มีช่องว่างหรืออักษรไทย -> ไม่สามารถเป็น username Instagram ได้ มักเป็นชื่อ Facebook
  const hasSpacesOrThai = /[\s\u0E00-\u0E7F]/.test(text);
  if (hasSpacesOrThai) {
    if (hints.mentionsFb || hints.mentionsIg) return 'fb';
    if (onlyOneHint && hints.mentionsLine) return 'line';
    return 'other';
  }

  // เป็น handle ภาษาอังกฤษเดี่ยว ๆ ไม่มีช่องว่าง (เช่น doralaikon_th, pxtch.pachara)
  if (isValidInstagramHandle(text)) {
    if (hints.mentionsIg) return 'ig';
    if (onlyOneHint && hints.mentionsLine) return 'line';
    if (onlyOneHint && hints.mentionsTiktok) return 'tiktok';
    if (onlyOneHint && hints.mentionsFb) return 'fb';
  }

  if (onlyOneHint) {
    if (hints.mentionsLine) return 'line';
    if (hints.mentionsPhone) return 'phone';
    if (hints.mentionsTiktok) return 'tiktok';
    if (hints.mentionsFb) return 'fb';
    if (hints.mentionsIg) return 'ig';
  }

  return 'other';
}

/**
 * แยกคำตอบช่องทางติดต่อ 1 ช่อง (อาจกรอกหลายช่องทางปนกัน) ออกเป็นรายการช่องทางที่สะอาดและกดลิงก์ได้ทันที
 */
export function parseContactsFromAnswer(question: string, rawAnswer: string): ParsedContact[] {
  const segs = splitIntoSegments(rawAnswer);
  if (segs.length === 0) return [];

  const out: ParsedContact[] = [];
  const seen = new Set<string>();

  for (const seg of segs) {
    // ถ้าเป็น URL โดยตรง ตรวจก่อนเลย
    const urlContact = tryParseUrlContact(seg.text);
    const parsed = urlContact
      ? urlContact
      : buildContactForPlatform(seg.explicitPlatform ?? inferPlatformForUnlabeled(seg.text, question), seg.text);

    if (!parsed) continue;
    const key = `${parsed.platform}:${parsed.copyValue.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(parsed);
  }

  return out;
}

/**
 * แปลง CardContact เดิม (จาก API หรือข้อมูลเก่าที่อาจยังไม่มี href/platform) ให้เป็น ParsedContact พร้อมลิงก์กดเปิดทันที
 */
export function resolveContactLink(contact: {
  label: string;
  value: string;
  platform?: ContactPlatform;
  href?: string | null;
  copyValue?: string;
}): ParsedContact[] {
  if (contact.platform && contact.copyValue !== undefined && contact.href !== undefined) {
    return [
      {
        platform: contact.platform,
        label: contact.label,
        value: contact.value,
        copyValue: contact.copyValue,
        href: contact.href,
        actionLabel:
          contact.platform === 'ig'
            ? `เปิด Instagram ${contact.value}`
            : contact.platform === 'fb'
              ? `เปิด Facebook (${contact.value})`
              : contact.platform === 'line'
                ? `เปิด LINE (${contact.value})`
                : contact.platform === 'phone'
                  ? `โทร ${contact.value}`
                  : contact.platform === 'tiktok'
                    ? `เปิด TikTok ${contact.value}`
                    : `คัดลอก ${contact.value}`,
      },
    ];
  }

  // ถ้ายังเป็นโครงสร้างเก่า { label, value } ให้ลองแยกและสร้างลิงก์สด ๆ ด้วย label เป็น hint
  const parsed = parseContactsFromAnswer(contact.label, contact.value);
  if (parsed.length > 0) return parsed;
  const fallbackVal = (contact.value || '').trim();
  if (!fallbackVal || EMPTY_PLACEHOLDER_RE.test(fallbackVal)) return [];
  return [
    {
      platform: 'other',
      label: contact.label || 'ติดต่อ',
      value: fallbackVal,
      copyValue: fallbackVal,
      href: null,
      actionLabel: `คัดลอก ${fallbackVal}`,
    },
  ];
}
