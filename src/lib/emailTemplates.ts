/**
 * แม่แบบอีเมลแจ้งเตือน (HTML แบบ inline style ให้แสดงถูกในทุกโปรแกรมอีเมล)
 * ทุกข้อความจากผู้ใช้ผ่าน esc() ก่อนใส่ HTML เสมอ
 */

const FONT = "'Sarabun','Noto Sans Thai','Leelawadee UI',Tahoma,Arial,sans-serif";

export const esc = (s: unknown) =>
  String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

type Row = { label: string; value: string | null | undefined };

const rows = (items: Row[]) =>
  items
    .filter((r) => r.value)
    .map(
      (r) => `<tr>
        <td style="padding:6px 0;color:#64748b;font-size:13px;width:120px;vertical-align:top">${esc(r.label)}</td>
        <td style="padding:6px 0;color:#0f172a;font-size:14px;font-weight:600">${esc(r.value)}</td>
      </tr>`
    )
    .join('');

const button = (href: string, label: string, color = '#4f46e5') =>
  `<a href="${esc(href)}" style="display:inline-block;background:${color};color:#ffffff;text-decoration:none;font-weight:700;font-size:15px;padding:12px 22px;border-radius:12px">${esc(label)}</a>`;

/** โครงอีเมล: แถบหัวไล่สี + การ์ดเนื้อหา + ท้ายอีเมล */
function layout({ preheader, accent, icon, title, body }: { preheader: string; accent: string; icon: string; title: string; body: string }) {
  return `<!doctype html><html lang="th"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background:#f1f5f9;font-family:${FONT}">
<span style="display:none;max-height:0;overflow:hidden;opacity:0">${esc(preheader)}</span>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f1f5f9;padding:24px 12px">
<tr><td align="center">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:20px;overflow:hidden;border:1px solid #e2e8f0">
    <tr><td style="background:linear-gradient(135deg,${accent},#0ea5e9);background-color:${accent};padding:26px 28px;color:#ffffff">
      <div style="font-size:12px;letter-spacing:3px;font-weight:700;opacity:.85">SCC EVENT</div>
      <div style="margin-top:10px;font-size:22px;font-weight:800;line-height:1.35">${icon} ${esc(title)}</div>
    </td></tr>
    <tr><td style="padding:24px 28px;color:#0f172a;font-size:15px;line-height:1.7">${body}</td></tr>
    <tr><td style="padding:16px 28px 24px;color:#94a3b8;font-size:12px;line-height:1.6;border-top:1px solid #f1f5f9">
      อีเมลนี้ส่งอัตโนมัติจากระบบลงทะเบียนกิจกรรม ชุมนุมคอมพิวเตอร์ คณะวิทยาศาสตร์ ม.อ. (PSU SCC) — ไม่ต้องตอบกลับ<br>
      ดูการแจ้งเตือนทั้งหมดได้ที่กระดิ่งมุมขวาบนของเว็บไซต์
    </td></tr>
  </table>
</td></tr></table></body></html>`;
}

const hi = (name: string | null | undefined) => (name ? `<p style="margin:0 0 12px">สวัสดีคุณ ${esc(name)}</p>` : '');

/** สมัครงานแล้ว + บัตรเข้างาน (QR แนบแบบ cid:card-qr) */
export function signupSubmittedEmail(d: {
  name: string | null;
  formTitle: string;
  when: string | null;
  /** ห้อง / จุดจัดงานจริง (แสดงแยกบรรทัดจากตำแหน่งบนแผนที่เมื่อกรอกทั้งคู่) */
  room?: string | null;
  location: string | null;
  statusText: string;
  card: { serial: string; nickname: string | null; role: string } | null;
  pageUrl: string;
}) {
  const card = d.card
    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:18px 0;border-radius:18px;overflow:hidden;border:1px solid #e0e7ff">
        <tr><td style="background:#312e81;background-image:linear-gradient(135deg,#312e81,#4f46e5);padding:16px 20px;color:#ffffff">
          <div style="font-size:11px;letter-spacing:3px;font-weight:700;opacity:.8">ENTRY PASS · บัตรเข้างาน</div>
          <div style="margin-top:4px;font-size:18px;font-weight:800">${esc(d.formTitle)}</div>
        </td></tr>
        <tr><td style="padding:18px 20px" align="center">
          ${d.card.nickname ? `<div style="font-size:26px;font-weight:800;color:#4338ca">“${esc(d.card.nickname)}”</div>` : ''}
          ${d.name ? `<div style="font-size:15px;font-weight:700;margin-top:2px">${esc(d.name)}</div>` : ''}
          <div style="font-size:12px;color:#64748b;margin-top:2px">${esc(d.card.role)} · ${esc(d.card.serial)}</div>
          <img src="cid:card-qr" width="180" height="180" alt="QR เช็กอิน" style="display:block;margin:14px auto 6px;border:1px solid #e2e8f0;border-radius:12px;padding:8px;background:#fff">
          <div style="font-size:12px;color:#64748b">แสดง QR นี้ที่จุดลงทะเบียนหน้างาน</div>
        </td></tr>
      </table>`
    : '';
  return {
    subject: `สมัครเข้าร่วม “${d.formTitle}” เรียบร้อยแล้ว`,
    html: layout({
      preheader: `ระบบได้รับใบสมัครของคุณแล้ว — ${d.statusText}`,
      accent: '#4f46e5',
      icon: '✅',
      title: 'ได้รับใบสมัครของคุณแล้ว',
      body: `${hi(d.name)}<p style="margin:0 0 14px">ระบบบันทึกการสมัครเข้าร่วม <b>${esc(d.formTitle)}</b> เรียบร้อยแล้ว</p>
        <table role="presentation" cellpadding="0" cellspacing="0" width="100%">${rows([
          { label: 'สถานะ', value: d.statusText },
          { label: 'วันเวลา', value: d.when },
          ...(d.room?.trim()
            ? [
                { label: 'ห้อง / จุดจัดกิจกรรม', value: d.room.trim() },
                ...(d.location?.trim() && d.location.trim() !== d.room.trim()
                  ? [{ label: 'ตำแหน่งบนแผนที่', value: d.location.trim() }]
                  : []),
              ]
            : [{ label: 'สถานที่', value: d.location?.trim() || null }]),
        ])}</table>
        ${card}
        <p style="margin:18px 0 0">${button(d.pageUrl, d.card ? 'เปิดบัตรเข้างาน' : 'ดูใบสมัครของฉัน')}</p>`,
    }),
  };
}

/** ลงทะเบียนเข้าร่วมกิจกรรมแล้ว + เวลาที่จะเปิดแบบประเมิน */
export function activityRegisteredEmail(d: {
  name: string | null;
  activityName: string;
  sessionName: string | null;
  checkedInAt: string;
  surveyOpen: string | null;
  surveyClose: string | null;
  surveyOpenNow: boolean;
  pageUrl: string;
}) {
  const survey = d.surveyOpenNow
    ? `<p style="margin:16px 0 0;padding:12px 14px;border-radius:12px;background:#ecfdf5;color:#065f46">📝 <b>แบบประเมินเปิดแล้ว</b>${d.surveyClose ? ` — ทำได้ถึง ${esc(d.surveyClose)}` : ''}</p>`
    : d.surveyOpen
      ? `<p style="margin:16px 0 0;padding:12px 14px;border-radius:12px;background:#eff6ff;color:#1e3a8a">📝 แบบประเมินจะเปิดให้ทำเมื่อ <b>${esc(d.surveyOpen)}</b>${d.surveyClose ? ` และปิดเมื่อ ${esc(d.surveyClose)}` : ''} — ระบบจะแจ้งเตือนอีกครั้งเมื่อเปิด</p>`
      : '';
  return {
    subject: `ลงทะเบียนเข้าร่วม “${d.activityName}” แล้ว`,
    html: layout({
      preheader: d.surveyOpen ? `แบบประเมินจะเปิดเมื่อ ${d.surveyOpen}` : 'ลงทะเบียนเข้าร่วมกิจกรรมเรียบร้อยแล้ว',
      accent: '#059669',
      icon: '🎉',
      title: 'ลงทะเบียนเข้าร่วมกิจกรรมแล้ว',
      body: `${hi(d.name)}<p style="margin:0 0 14px">ระบบบันทึกการเข้าร่วม <b>${esc(d.activityName)}</b> ของคุณเรียบร้อยแล้ว</p>
        <table role="presentation" cellpadding="0" cellspacing="0" width="100%">${rows([
          { label: 'รอบ', value: d.sessionName },
          { label: 'เวลาเช็กอิน', value: d.checkedInAt },
        ])}</table>
        ${survey}
        <p style="margin:18px 0 0">${button(d.pageUrl, d.surveyOpenNow ? 'ทำแบบประเมิน' : 'ดูรายละเอียดกิจกรรม', '#059669')}</p>`,
    }),
  };
}

/** แบบประเมินเปิดแล้ว / ใกล้ปิด */
export function surveyOpenEmail(d: { name: string | null; activityName: string; closeAt: string | null; closingSoon: boolean; pageUrl: string }) {
  return {
    subject: d.closingSoon ? `⏰ แบบประเมิน “${d.activityName}” ใกล้ปิดแล้ว` : `📝 ทำแบบประเมิน “${d.activityName}” ได้แล้ว`,
    html: layout({
      preheader: d.closeAt ? `ทำได้ถึง ${d.closeAt}` : 'แบบประเมินเปิดแล้ว',
      accent: d.closingSoon ? '#d97706' : '#2563eb',
      icon: d.closingSoon ? '⏰' : '📝',
      title: d.closingSoon ? 'แบบประเมินใกล้ปิดแล้ว' : 'แบบประเมินเปิดแล้ว',
      body: `${hi(d.name)}<p style="margin:0 0 14px">${
        d.closingSoon ? 'คุณยังไม่ได้ทำแบบประเมินของ' : 'ขอบคุณที่เข้าร่วม'
      } <b>${esc(d.activityName)}</b> — ใช้เวลาไม่ถึง 3 นาที ความเห็นของคุณช่วยให้กิจกรรมครั้งต่อไปดีขึ้น</p>
        ${d.closeAt ? `<p style="margin:0 0 4px;color:#64748b;font-size:14px">ทำได้ถึง <b style="color:#0f172a">${esc(d.closeAt)}</b></p>` : ''}
        <p style="margin:18px 0 0">${button(d.pageUrl, 'ทำแบบประเมิน', d.closingSoon ? '#d97706' : '#2563eb')}</p>`,
    }),
  };
}

/** ได้รับแบบประเมินแล้ว */
export function surveyDoneEmail(d: { name: string | null; activityName: string; submittedAt: string; pageUrl: string }) {
  return {
    subject: `ได้รับแบบประเมิน “${d.activityName}” แล้ว ขอบคุณครับ`,
    html: layout({
      preheader: 'บันทึกแบบประเมินเรียบร้อย',
      accent: '#7c3aed',
      icon: '💜',
      title: 'ขอบคุณที่ทำแบบประเมิน',
      body: `${hi(d.name)}<p style="margin:0 0 14px">ระบบได้รับแบบประเมินของ <b>${esc(d.activityName)}</b> แล้วเมื่อ ${esc(d.submittedAt)}</p>
        <p style="margin:0 0 4px;color:#64748b;font-size:14px">ดูประวัติการเข้าร่วมและเอกสารต่าง ๆ ได้ที่หน้า “ประวัติของฉัน”</p>
        <p style="margin:18px 0 0">${button(d.pageUrl, 'ดูประวัติของฉัน', '#7c3aed')}</p>`,
    }),
  };
}
