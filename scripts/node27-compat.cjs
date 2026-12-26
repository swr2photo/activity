'use strict';

/**
 * Node.js 27+ compatibility preload for Next.js 16.x
 *
 * ใน Node.js 27 (ตั้งแต่ alpha), `http.IncomingMessage.headers` ถูกเปลี่ยนเป็น
 * null-prototype object (`Object.create(null)`) เพื่อกัน prototype pollution
 * แต่ Next.js 16 (`next/dist/server/api-utils/index.js`) ยังเรียก
 * `headers.hasOwnProperty(...)` ตรง ๆ ทำให้คืน 500 ทุกคำขอ
 *
 * ไฟล์นี้แนบ `hasOwnProperty` แบบ non-enumerable ลงบน `req.headers` เฉพาะเมื่อยังไม่มี
 * โดยยังคง `Object.getPrototypeOf(req.headers) === null` ไว้เหมือนเดิม
 * บน Node 20/22/24/26 จะไม่ทำอะไรเลย (no-op)
 */

const PATCH_FLAG = Symbol.for('activity.node27IncomingHeadersCompat');
const ownHas = Object.prototype.hasOwnProperty;

function ensureHeadersHasOwnProperty(headers) {
  if (headers && typeof headers === 'object' && typeof headers.hasOwnProperty !== 'function') {
    Object.defineProperty(headers, 'hasOwnProperty', {
      value: ownHas,
      enumerable: false,
      configurable: true,
      writable: true,
    });
  }
  return headers;
}

function patchHttpServer() {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const http = require('node:http');
  const proto = http.Server && http.Server.prototype;
  if (!proto || proto[PATCH_FLAG]) return;

  const origEmit = proto.emit;
  proto.emit = function patchedEmit(event, req, ...rest) {
    if ((event === 'request' || event === 'upgrade') && req && req.headers) {
      ensureHeadersHasOwnProperty(req.headers);
    }
    return origEmit.call(this, event, req, ...rest);
  };
  Object.defineProperty(proto, PATCH_FLAG, { value: true, enumerable: false });
}

patchHttpServer();

module.exports = { ensureHeadersHasOwnProperty, patchHttpServer };
