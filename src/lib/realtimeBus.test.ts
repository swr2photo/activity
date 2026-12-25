import assert from 'node:assert/strict';
import test from 'node:test';
import {
  RealtimeChannel,
  isValidRealtimeChannel,
  parseRealtimeChannelsParam,
} from './realtimeChannels.ts';
import {
  emitLocalRealtime,
  getLocalRealtimeStats,
  getLocalRealtimeVersion,
  isLocalRealtimeEnabled,
  subscribeLocalRealtime,
} from './realtimeBus.ts';

test('isValidRealtimeChannel & parseRealtimeChannelsParam validate and deduplicate', () => {
  assert.equal(isValidRealtimeChannel('activities'), true);
  assert.equal(isValidRealtimeChannel(RealtimeChannel.adminUser('uid_123-ABC')), true);
  assert.equal(isValidRealtimeChannel('../bad'), false);
  assert.equal(isValidRealtimeChannel('has space'), false);
  assert.equal(isValidRealtimeChannel(''), false);

  assert.deepEqual(
    parseRealtimeChannelsParam('activities, roster, activities, ../hack, admin-logs'),
    ['activities', 'roster', 'admin-logs']
  );
  assert.deepEqual(parseRealtimeChannelsParam('a,b,c,d', 2), ['a', 'b']);
  assert.deepEqual(parseRealtimeChannelsParam(null), []);
});

test('isLocalRealtimeEnabled selects SSE on Thaan/Node and Firestore on Vercel', () => {
  assert.equal(isLocalRealtimeEnabled({}), true);
  // VERCEL_ENV=production บนฐาน (ไม่มี VERCEL=1) ต้องยังใช้ SSE ได้
  assert.equal(isLocalRealtimeEnabled({ VERCEL_ENV: 'production' }), true);
  // บน Vercel จริงจะมี VERCEL=1
  assert.equal(isLocalRealtimeEnabled({ VERCEL: '1', VERCEL_ENV: 'production' }), false);
  assert.equal(isLocalRealtimeEnabled({ AWS_LAMBDA_FUNCTION_NAME: 'fn' }), false);
  assert.equal(isLocalRealtimeEnabled({ REALTIME_TRANSPORT: 'firestore' }), false);
  assert.equal(isLocalRealtimeEnabled({ VERCEL: '1', REALTIME_TRANSPORT: 'sse' }), true);
});

test('realtimeBus emits monotonically, isolates listener errors, and cleans up subscriptions', () => {
  const ch = `test-ch-${Date.now()}`;
  const received: Array<{ channel: string; version: number }> = [];
  const before = getLocalRealtimeStats().listenerCount;

  const unsub1 = subscribeLocalRealtime([ch], (channel, version) => {
    received.push({ channel, version });
  });
  const unsub2 = subscribeLocalRealtime([ch], () => {
    throw new Error('listener boom');
  });

  assert.equal(getLocalRealtimeStats().listenerCount, before + 2);
  assert.equal(getLocalRealtimeVersion(ch), 0);

  const v1 = emitLocalRealtime(ch);
  const v2 = emitLocalRealtime(ch);
  assert.equal(v1, 1);
  assert.equal(v2, 2);
  assert.equal(getLocalRealtimeVersion(ch), 2);
  assert.deepEqual(received, [
    { channel: ch, version: 1 },
    { channel: ch, version: 2 },
  ]);

  // การยกเลิกซ้ำต้องปลอดภัยและไม่รั่ว listener
  unsub1();
  unsub1();
  unsub2();
  assert.equal(getLocalRealtimeStats().listenerCount, before);

  emitLocalRealtime(ch);
  assert.equal(received.length, 2);
});
