// src/lib/email.ts
// ใช้ Google Workspace (Service Account + Domain-Wide Delegation) ส่งอีเมลผ่าน Gmail API
// ต้องตั้งค่า GOOGLE_WORKSPACE_SA_JSON และ GOOGLE_WORKSPACE_SENDER ใน .env (ดูตัวอย่างด้านล่าง)
//
// GOOGLE_WORKSPACE_SENDER = ผู้ใช้จริงใน Workspace ที่ระบบ "สวมสิทธิ์" ส่งเมล (ต้องเป็นบัญชีผู้ใช้ ไม่ใช่กลุ่ม/alias)
// MAIL_FROM_ADDRESS (ไม่บังคับ) = ที่อยู่ที่ผู้รับเห็นในช่อง From เช่น no-reply@psuscc.club
//   ต้องเป็น alias ของผู้ใช้ข้างบน หรือเพิ่มไว้ใน Gmail → ตั้งค่า → บัญชี → "ส่งอีเมลในชื่อ" แล้ว

import { google } from 'googleapis';

// ===== ENV =====
const SA_JSON_RAW =
  process.env.GOOGLE_WORKSPACE_SA_JSON || // แนะนำใช้ตัวนี้
  process.env.FIREBASE_SERVICE_ACCOUNT_KEY_JSON; // สำรอง: ใช้ตัวเดียวกับ Firebase Admin ได้

const EMAIL_RE = /^[^\s@"'<>()\\,;:]+@[^\s@"'<>()\\,;:]+\.[A-Za-z]{2,}$/;

/** ตัดช่องว่าง/เครื่องหมายคำพูดที่ติดมา แล้วคืนค่าอีเมลผู้ส่ง (ยังไม่ validate) */
function readSender(): string {
  return (process.env.GOOGLE_WORKSPACE_SENDER || '').trim().replace(/^["']+|["']+$/g, '').trim();
}

/**
 * ตรวจว่าอีเมลผู้ส่งเป็นอีเมลจริงของผู้ใช้ใน Workspace
 * ถ้าไม่ผ่าน Google จะตอบ `invalid_grant: Invalid email or User ID`
 * (เช่น ค่าที่คัดลอกมาจากหน้าจอที่ซ่อนค่าไว้เป็น "••••••")
 */
export function getWorkspaceSenderIssue(): string | null {
  const sender = readSender();
  if (!sender) return 'GOOGLE_WORKSPACE_SENDER is not set';
  if (/[•*]{3,}/.test(sender) || /[^\x21-\x7E]/.test(sender)) {
    return 'GOOGLE_WORKSPACE_SENDER contains masked/non-ASCII characters (e.g. "••••"). Paste the real mailbox address, e.g. no-reply@your-domain.';
  }
  if (!EMAIL_RE.test(sender)) {
    return `GOOGLE_WORKSPACE_SENDER is not a valid email address: "${sender}"`;
  }
  if (/@(gmail|googlemail)\.com$/i.test(sender)) {
    return 'GOOGLE_WORKSPACE_SENDER must be a Google Workspace user in your own domain; Domain-Wide Delegation cannot impersonate @gmail.com accounts.';
  }
  return null;
}

const WORKSPACE_SENDER = readSender(); // ผู้ใช้จริง เช่น admin@psuscc.club
// ที่อยู่ในช่อง From (alias/send-as ของ WORKSPACE_SENDER) — ไม่ตั้ง = ใช้ WORKSPACE_SENDER
const MAIL_FROM_ADDRESS = (() => {
  const v = (process.env.MAIL_FROM_ADDRESS || '').trim().replace(/^["']+|["']+$/g, '').trim();
  return EMAIL_RE.test(v) ? v : WORKSPACE_SENDER;
})();
// ชื่อผู้ส่ง: ตัด CR/LF (รวมถึง "\r\n" ที่พิมพ์ไว้ใน .env) ออก เพื่อไม่ให้หัวอีเมลพัง
const MAIL_FROM_NAME =
  (process.env.MAIL_FROM_NAME || '')
    .replace(/\\[rn]/g, ' ')
    .replace(/[\r\n]+/g, ' ')
    .trim() || 'Activity Admin';

// ===== Helpers =====
function parseServiceAccount() {
  if (!SA_JSON_RAW) throw new Error('Service account JSON is missing.');
  const raw = SA_JSON_RAW.trim();
  const jsonStr = raw.startsWith('{')
    ? raw
    : Buffer.from(raw, 'base64').toString('utf8'); // รองรับกรณีเก็บเป็น base64
  const key = JSON.parse(jsonStr);
  if (!key.client_email || !key.private_key) {
    throw new Error('Invalid service account JSON (missing client_email/private_key).');
  }
  return key as { client_email: string; private_key: string };
}

// เข้ารหัสหัวเรื่องตาม RFC 2047
function encodeSubjectRFC2047(subject: string) {
  const b64 = Buffer.from(subject, 'utf8').toString('base64');
  return `=?UTF-8?B?${b64}?=`;
}

let jwtClient: InstanceType<typeof google.auth.JWT> | null = null;
function getJwtClient() {
  if (!jwtClient) {
    const sa = parseServiceAccount();
    jwtClient = new google.auth.JWT({
      email: sa.client_email,
      key: sa.private_key,
      scopes: ['https://www.googleapis.com/auth/gmail.send'],
      subject: WORKSPACE_SENDER, // impersonate ผู้ส่งในโดเมน (ต้องเปิด DWD)
    });
  }
  return jwtClient;
}

export type SendMailInput = {
  to: string;
  subject: string;
  html: string;
  text?: string;
  cc?: string;
  bcc?: string;
  replyTo?: string;
};

export async function sendMail({ to, subject, html, text, cc, bcc, replyTo }: SendMailInput) {
  const senderIssue = getWorkspaceSenderIssue();
  if (senderIssue) throw new Error(senderIssue);
  const auth = getJwtClient();

  // ขอ access token ด้วย Domain-Wide Delegation
  await auth.authorize().catch((e) => {
    jwtClient = null; // ให้ลองสร้างใหม่ในครั้งถัดไป (เช่น หลังแก้สิทธิ์ DWD)
    const msg = String(e?.message || e);
    let hint = '';
    if (/Invalid email or User ID/i.test(msg)) {
      hint = ` — "${WORKSPACE_SENDER}" is not an existing user in the Workspace domain. Set GOOGLE_WORKSPACE_SENDER to a real user mailbox (not a group or alias); to keep showing an alias such as no-reply@ to recipients, put it in MAIL_FROM_ADDRESS.`;
    } else if (/unauthorized_client/i.test(msg)) {
      hint = ' — Domain-Wide Delegation is not granted for this service account\'s client ID with scope https://www.googleapis.com/auth/gmail.send (Admin console → Security → API controls → Domain-wide delegation).';
    }
    throw new Error(`Workspace JWT authorize failed: ${msg}${hint}`);
  });

  const gmail = google.gmail({ version: 'v1', auth });

  // สร้าง MIME (simple HTML; ถ้าต้อง multipart/alternative ก็ประกอบเพิ่มได้)
  const lines: string[] = [
    `From: "${MAIL_FROM_NAME.replace(/"/g, '\\"')}" <${MAIL_FROM_ADDRESS}>`,
    `To: ${to}`,
    ...(cc ? [`Cc: ${cc}`] : []),
    ...(bcc ? [`Bcc: ${bcc}`] : []),
    ...(replyTo ? [`Reply-To: ${replyTo}`] : []),
    `Subject: ${encodeSubjectRFC2047(subject)}`,
    'MIME-Version: 1.0',
    'Content-Type: text/html; charset="UTF-8"',
    '',
    html,
  ];

  // base64url ตามข้อกำหนดของ Gmail API
  const raw = Buffer.from(lines.join('\r\n'), 'utf8')
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');

  await gmail.users.messages.send({
    userId: 'me', // เมื่อใช้ subject impersonation, 'me' = WORKSPACE_SENDER
    requestBody: { raw },
  });
}
