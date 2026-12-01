/**
 * ทำความสะอาด HTML จาก rich-text editor (Quill) ก่อนแสดงด้วย dangerouslySetInnerHTML
 *
 * คำอธิบายกิจกรรมเขียนโดยแอดมินทุกระดับ (รวม moderator) และแสดงให้นักศึกษาทุกคน + แอดมินระดับสูงเห็น
 * ถ้าไม่กรอง แอดมินระดับล่างฝัง <script>/<img onerror> ขโมย session ของผู้ใช้คนอื่นได้ (stored XSS)
 *
 * ใช้ DOMParser ของเบราว์เซอร์ (เอกสาร inert — ไม่รันสคริปต์/ไม่โหลดรูประหว่าง parse)
 * แล้วเก็บเฉพาะแท็ก/แอตทริบิวต์ที่อนุญาต — เรียกได้เฉพาะฝั่ง client
 */

const ALLOWED_TAGS = new Set([
  'p', 'br', 'hr', 'div', 'span', 'strong', 'b', 'em', 'i', 'u', 's', 'strike', 'sub', 'sup', 'small', 'mark',
  'a', 'ul', 'ol', 'li', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'blockquote', 'pre', 'code', 'img',
  'table', 'thead', 'tbody', 'tr', 'th', 'td', 'figure', 'figcaption',
]);
// แท็กที่ลบทิ้งพร้อมเนื้อหาข้างใน (ไม่ใช่แค่แกะแท็กออก)
const DROP_WITH_CONTENT = new Set(['script', 'style', 'iframe', 'object', 'embed', 'noscript', 'template', 'svg', 'math', 'form', 'textarea', 'select', 'button', 'frame', 'frameset', 'link', 'meta', 'base']);

const GLOBAL_ATTRS = new Set(['class', 'style', 'title', 'dir', 'lang']);
const TAG_ATTRS: Record<string, Set<string>> = {
  a: new Set(['href', 'target', 'rel']),
  img: new Set(['src', 'alt', 'width', 'height']),
  td: new Set(['colspan', 'rowspan']),
  th: new Set(['colspan', 'rowspan']),
  ol: new Set(['start', 'type']),
  li: new Set(['data-list']),
};

const SAFE_HREF = /^(https?:|mailto:|tel:|\/(?!\/)|#)/i;
const SAFE_SRC = /^(https:|\/(?!\/)|data:image\/(png|jpe?g|gif|webp|avif);base64,)/i;
// style: อนุญาตเฉพาะค่าที่ไม่มี url()/expression()/import (Quill ใช้ color, background-color, text-align ฯลฯ)
const UNSAFE_STYLE = /(url\s*\(|expression\s*\(|@import|javascript:|behavior\s*:|-moz-binding)/i;

function cleanNode(node: Node, doc: Document): Node | null {
  if (node.nodeType === Node.TEXT_NODE) return doc.createTextNode(node.textContent ?? '');
  if (node.nodeType !== Node.ELEMENT_NODE) return null; // comment, processing instruction ฯลฯ

  const el = node as Element;
  const tag = el.tagName.toLowerCase();
  if (DROP_WITH_CONTENT.has(tag)) return null;

  const children = Array.from(el.childNodes)
    .map((c) => cleanNode(c, doc))
    .filter((c): c is Node => c !== null);

  if (!ALLOWED_TAGS.has(tag)) {
    // แท็กที่ไม่รู้จัก → เก็บเฉพาะเนื้อหาข้างใน
    const frag = doc.createDocumentFragment();
    children.forEach((c) => frag.appendChild(c));
    return frag;
  }

  const out = doc.createElement(tag);
  const allowed = TAG_ATTRS[tag];
  for (const attr of Array.from(el.attributes)) {
    const name = attr.name.toLowerCase();
    const value = attr.value.trim();
    if (!(GLOBAL_ATTRS.has(name) || allowed?.has(name))) continue;
    if (name === 'href' && !SAFE_HREF.test(value)) continue;
    if (name === 'src' && !SAFE_SRC.test(value)) continue;
    if (name === 'style' && UNSAFE_STYLE.test(value)) continue;
    out.setAttribute(name, value);
  }
  if (tag === 'a') {
    // ลิงก์ออกนอกเว็บ: เปิดแท็บใหม่โดยไม่ให้หน้าปลายทางควบคุมหน้าเรา (reverse tabnabbing)
    if (out.getAttribute('target') && out.getAttribute('target') !== '_blank') out.removeAttribute('target');
    if (out.getAttribute('target') === '_blank') out.setAttribute('rel', 'noopener noreferrer');
  }
  children.forEach((c) => out.appendChild(c));
  return out;
}

export function sanitizeRichHtml(html: string): string {
  if (!html) return '';
  if (typeof window === 'undefined' || typeof DOMParser === 'undefined') return '';
  const parsed = new DOMParser().parseFromString(String(html), 'text/html');
  const doc = document.implementation.createHTMLDocument('');
  const container = doc.createElement('div');
  Array.from(parsed.body.childNodes).forEach((n) => {
    const c = cleanNode(n, doc);
    if (c) container.appendChild(c);
  });
  return container.innerHTML;
}
