import { NextRequest, NextResponse } from 'next/server';
import {
  getLocalRealtimeVersion,
  isLocalRealtimeEnabled,
  subscribeLocalRealtime,
} from '@/lib/realtimeBus';
import { parseRealtimeChannelsParam } from '@/lib/realtimeChannels';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** ส่ง heartbeat ทุก 20 วินาที เพื่อรักษาการเชื่อมต่อผ่าน proxy (timeout 120s) และ Cloudflare Tunnel */
const HEARTBEAT_MS = 20_000;

const SSE_HEADERS: Record<string, string> = {
  'Content-Type': 'text/event-stream; charset=utf-8',
  'Cache-Control': 'no-cache, no-transform',
  Connection: 'keep-alive',
  'X-Accel-Buffering': 'no',
};

export async function GET(req: NextRequest) {
  const channels = parseRealtimeChannelsParam(req.nextUrl.searchParams.get('channels'), 24);
  if (channels.length === 0) {
    return NextResponse.json({ ok: false, error: 'Missing valid channels' }, { status: 400 });
  }

  // บน Vercel Serverless ให้แจ้งฝั่ง client อย่างสุภาพเพื่อสลับไปใช้ Firestore onSnapshot โดยไม่มี network error ใน console
  if (!isLocalRealtimeEnabled()) {
    return new Response('event: fallback\ndata: {"mode":"firestore"}\n\n', {
      status: 200,
      headers: SSE_HEADERS,
    });
  }

  const encoder = new TextEncoder();
  let cleanup: (() => void) | null = null;

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      let closed = false;
      const send = (chunk: string) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(chunk));
        } catch {
          doCleanup();
        }
      };

      const versions: Record<string, number> = {};
      for (const ch of channels) {
        versions[ch] = getLocalRealtimeVersion(ch);
      }

      const unsub = subscribeLocalRealtime(channels, (channel, v) => {
        send(`event: signal\ndata: ${JSON.stringify({ channel, v })}\n\n`);
      });

      const timer = setInterval(() => {
        send(': ping\n\n');
      }, HEARTBEAT_MS);

      const doCleanup = () => {
        if (closed) return;
        closed = true;
        clearInterval(timer);
        unsub();
        req.signal.removeEventListener('abort', doCleanup);
        try {
          controller.close();
        } catch {
          /* already closed */
        }
      };

      cleanup = doCleanup;
      req.signal.addEventListener('abort', doCleanup);

      // แจ้งพร้อมใช้งานทันทีพร้อมเลขเวอร์ชันปัจจุบันของแต่ละช่อง
      send(`: connected\n\nevent: ready\ndata: ${JSON.stringify({ versions })}\n\n`);
    },
    cancel() {
      cleanup?.();
    },
  });

  return new Response(stream, {
    status: 200,
    headers: SSE_HEADERS,
  });
}
