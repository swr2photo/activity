import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_PSU_NETWORK_ACCESS,
  evaluateNetworkAccess,
  extractClientIpFromHeaders,
  ipMatchesEntry,
  isValidIpOrCidr,
  isValidSingleIp,
  isVercelPreviewHost,
  normalizePsuNetworkAccess,
  parseIpEntryList,
  partitionIpEntries,
  suggestSubnetCidr,
} from './psuNetworkAccess.ts';

test('ipMatchesEntry รองรับ IPv4/IPv6 CIDR และ IPv4-mapped IPv6 ของ ม.อ. (AS9464) ครบถ้วน', () => {
  // อยู่ในช่วง AS9464
  assert.equal(ipMatchesEntry('202.29.144.25', '202.29.144.0/24'), true);
  assert.equal(ipMatchesEntry('202.29.151.254', '202.29.148.0/22'), true);
  assert.equal(ipMatchesEntry('122.154.61.10', '122.154.60.0/23'), true);
  assert.equal(ipMatchesEntry('::ffff:202.29.144.25', '202.29.144.0/24'), true);
  assert.equal(ipMatchesEntry('2001:3c8:9009:1a::42', '2001:3c8:9009::/48'), true);
  assert.equal(ipMatchesEntry('2001:c38:9718:ffff::1', '2001:c38:9718::/48'), true);

  // นอกช่วง
  assert.equal(ipMatchesEntry('202.29.152.1', '202.29.148.0/22'), false);
  assert.equal(ipMatchesEntry('184.22.10.5', '202.29.144.0/24'), false);
  assert.equal(ipMatchesEntry('2001:3c8:9008::1', '2001:3c8:9009::/48'), false);

  // Exact IP
  assert.equal(ipMatchesEntry('49.228.100.7', '49.228.100.7'), true);
  assert.equal(ipMatchesEntry('49.228.100.8', '49.228.100.7'), false);
});

test('isValidIpOrCidr, parseIpEntryList และ partitionIpEntries แยกค่าที่ถูกและผิดได้แม่นยำ', () => {
  const list = parseIpEntryList('202.29.144.0/24, 49.228.10.1 # home\nbad-ip\n2001:3c8:9009::/48\n999.1.1.1');
  const { valid, invalid } = partitionIpEntries(list);
  assert.deepEqual(valid, ['202.29.144.0/24', '49.228.10.1', '2001:3c8:9009::/48']);
  assert.deepEqual(invalid, ['bad-ip', '999.1.1.1']);
  assert.equal(isValidIpOrCidr('202.29.144.0/33'), false);
  assert.equal(isValidIpOrCidr('2001:3c8:9009::/129'), false);
});

test('evaluateNetworkAccess ตัดสินใจอนุญาต/บล็อกเน็ต ม.อ., ข้อยกเว้นแอดมิน, *.vercel.app และ noindex', () => {
  const strictPsu = normalizePsuNetworkAccess({
    enabled: true,
    includeDefaultPsuCidrs: true,
    extraCidrs: ['103.5.24.0/24'],
    adminAllowIps: ['49.228.55.12'],
    blockVercelPreviewHosts: true,
    blockSearchIndexing: true,
    allowAdminOutsidePsu: true,
  });

  // 1) นศ. ต่อเน็ต ม.อ. AS9464 ผ่านโดเมนหลัก -> ผ่าน
  const rPsu = evaluateNetworkAccess({
    settings: strictPsu,
    clientIp: '202.29.149.88',
    host: 'event.psuscc.club',
    pathname: '/signup/rubnong-69-7nod',
  });
  assert.equal(rPsu.allowed, true);
  assert.equal(rPsu.matchedBy, 'psu_default');
  assert.equal(rPsu.shouldNoIndex, true);

  // 1b) นศ. ต่อ PSU Wi-Fi / PSU VPN แล้วเกตเวย์ ม.อ. โยนออก Commercial Uplink (110.164.246.0/23 หรือ 2403:6200:7802::/48) -> ผ่าน
  const rPsuVpnV6 = evaluateNetworkAccess({
    settings: strictPsu,
    clientIp: '2403:6200:7802:85a8:b00a:458:b00a:459',
    host: 'event.psuscc.club',
    pathname: '/signup/rubnong-69-7nod',
  });
  assert.equal(rPsuVpnV6.allowed, true);
  assert.equal(rPsuVpnV6.matchedBy, 'psu_default');

  const rPsuWifiCommercialV4 = evaluateNetworkAccess({
    settings: strictPsu,
    clientIp: '110.164.246.195',
    host: 'event.psuscc.club',
    pathname: '/activities',
  });
  assert.equal(rPsuWifiCommercialV4.allowed, true);
  assert.equal(rPsuWifiCommercialV4.matchedBy, 'psu_default');
  assert.equal(rPsuWifiCommercialV4.matchedRule, '110.164.246.0/23');

  const rPsuVpnV4 = evaluateNetworkAccess({
    settings: strictPsu,
    clientIp: '110.164.247.24',
    host: 'event.psuscc.club',
    pathname: '/api/activities',
  });
  assert.equal(rPsuVpnV4.allowed, true);
  assert.equal(rPsuVpnV4.matchedBy, 'psu_default');

  // 1c) IP 3BB นอกช่วง /23 ของ ม.อ. ต้องยังถูกบล็อก
  const rOther3bb = evaluateNetworkAccess({
    settings: strictPsu,
    clientIp: '110.164.245.10',
    host: 'event.psuscc.club',
    pathname: '/activities',
  });
  assert.equal(rOther3bb.allowed, false);
  assert.equal(rOther3bb.reason, 'outside_psu_network');

  // 1d) คณะแพทยศาสตร์ ม.อ. (61.19.201.0/26 และ 61.19.201.128/26 จาก net.psu.ac.th) -> ผ่าน, ช่องว่างนอก /26 -> บล็อก
  const rMed1 = evaluateNetworkAccess({
    settings: strictPsu,
    clientIp: '61.19.201.42',
    host: 'event.psuscc.club',
    pathname: '/activities',
  });
  assert.equal(rMed1.allowed, true);
  assert.equal(rMed1.matchedRule, '61.19.201.0/26');

  const rMed2 = evaluateNetworkAccess({
    settings: strictPsu,
    clientIp: '61.19.201.155',
    host: 'event.psuscc.club',
    pathname: '/activities',
  });
  assert.equal(rMed2.allowed, true);
  assert.equal(rMed2.matchedRule, '61.19.201.128/26');

  const rMedGap = evaluateNetworkAccess({
    settings: strictPsu,
    clientIp: '61.19.201.64',
    host: 'event.psuscc.club',
    pathname: '/activities',
  });
  assert.equal(rMedGap.allowed, false);
  assert.equal(rMedGap.reason, 'outside_psu_network');

  // 2) นศ. ต่อเน็ตมือถือ 4G/5G นอก ม.อ. -> บล็อก
  const rOutside = evaluateNetworkAccess({
    settings: strictPsu,
    clientIp: '184.22.99.10',
    host: 'event.psuscc.club',
    pathname: '/signup/rubnong-69-7nod',
  });
  assert.equal(rOutside.allowed, false);
  assert.equal(rOutside.reason, 'outside_psu_network');

  // 3) แอดมินที่ใส่ IP บ้านใน adminAllowIps -> ผ่านทุกหน้า
  const rAdminIp = evaluateNetworkAccess({
    settings: strictPsu,
    clientIp: '49.228.55.12',
    host: 'event.psuscc.club',
    pathname: '/signup/rubnong-69-7nod',
  });
  assert.equal(rAdminIp.allowed, true);
  assert.equal(rAdminIp.matchedBy, 'admin_allow');

  // 4) แอดมินเข้า /admin จาก IP อื่นเมื่อ allowAdminOutsidePsu=true -> ผ่าน (กันล็อกตัวเอง)
  const rAdminBypass = evaluateNetworkAccess({
    settings: strictPsu,
    clientIp: '184.22.99.10',
    host: 'event.psuscc.club',
    pathname: '/admin',
  });
  assert.equal(rAdminBypass.allowed, true);
  assert.equal(rAdminBypass.matchedBy, 'admin_bypass');

  // 5) แอบเข้าผ่าน *.vercel.app -> บล็อกทันทีแม้จะอยู่ IP ม.อ.
  const rVercel = evaluateNetworkAccess({
    settings: strictPsu,
    clientIp: '202.29.149.88',
    host: 'activity-abc123-swr2photos-projects.vercel.app',
    pathname: '/signup',
  });
  assert.equal(rVercel.allowed, false);
  assert.equal(rVercel.reason, 'vercel_host_blocked');
  assert.equal(isVercelPreviewHost('event.psuscc.club'), false);

  // 6) โหมดปิดอยู่ -> เปิดปกติ และ extractClientIp ให้สิทธิ์ cf-connecting-ip ก่อน
  const rOpen = evaluateNetworkAccess({
    settings: DEFAULT_PSU_NETWORK_ACCESS,
    clientIp: '184.22.99.10',
    host: 'event.psuscc.club',
    pathname: '/',
  });
  assert.equal(rOpen.allowed, true);
  assert.equal(rOpen.shouldNoIndex, false);

  const headers: Record<string, string> = {
    'cf-connecting-ip': '202.29.145.9',
    'x-forwarded-for': '184.22.1.1, 10.0.0.1',
  };
  assert.equal(extractClientIpFromHeaders((k) => headers[k.toLowerCase()] ?? null), '202.29.145.9');

  // 7) Cron และ Webhook ทำงานได้เสมอ และพาธสื่อของหน้าแอดมินผ่านเมื่อ allowAdminOutsidePsu=true
  const rCron = evaluateNetworkAccess({
    settings: strictPsu,
    clientIp: '76.76.21.21',
    host: 'event.psuscc.club',
    pathname: '/api/cron/notifications',
  });
  assert.equal(rCron.allowed, true);
  assert.equal(rCron.matchedBy, 'always_allowed');

  const rWebhook = evaluateNetworkAccess({
    settings: strictPsu,
    clientIp: '35.191.0.10',
    host: 'event.psuscc.club',
    pathname: '/api/webhooks/survey-sheet',
  });
  assert.equal(rWebhook.allowed, true);
  assert.equal(rWebhook.matchedBy, 'always_allowed');

  const rAdminMedia = evaluateNetworkAccess({
    settings: strictPsu,
    clientIp: '184.22.99.10',
    host: 'event.psuscc.club',
    pathname: '/api/media/activity-banner/TEST/1',
  });
  assert.equal(rAdminMedia.allowed, true);
  assert.equal(rAdminMedia.matchedBy, 'admin_bypass');

  // 8) header ที่ส่งมาเป็น CIDR แทน IP เดี่ยวต้องถูกข้าม และ suggestSubnetCidr แนะนำช่วงถูก
  const badHeaders: Record<string, string> = {
    'cf-connecting-ip': '202.29.144.0/24',
    'x-vercel-forwarded-for': '110.164.246.195',
  };
  assert.equal(isValidSingleIp('202.29.144.0/24'), false);
  assert.equal(extractClientIpFromHeaders((k) => badHeaders[k.toLowerCase()] ?? null), '110.164.246.195');
  assert.equal(suggestSubnetCidr('110.164.246.195'), '110.164.246.0/24');
  assert.equal(suggestSubnetCidr('2403:6200:7802:85a8::1'), '2403:6200:7802::/48');
});
