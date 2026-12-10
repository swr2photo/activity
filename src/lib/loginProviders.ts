export interface LoginProvidersSettings {
  microsoft: boolean;
  google: boolean;
}

export const DEFAULT_LOGIN_PROVIDERS: LoginProvidersSettings = {
  microsoft: true,
  google: true,
};

/**
 * ตรวจสอบและปรับค่าช่องทางเข้าสู่ระบบให้ปลอดภัยเสมอ
 * - ถ้าไม่ได้ตั้งค่า จะเปิดทั้ง Microsoft และ Google
 * - กันปิดพร้อมกันทั้งคู่ (ต้องเหลืออย่างน้อย 1 ช่องทางเสมอ)
 */
export function normalizeLoginProviders(raw: unknown): LoginProvidersSettings {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_LOGIN_PROVIDERS };
  }
  const src = raw as Record<string, unknown>;
  const microsoft = typeof src.microsoft === 'boolean' ? src.microsoft : true;
  const google = typeof src.google === 'boolean' ? src.google : true;
  if (!microsoft && !google) {
    return { microsoft: true, google: false };
  }
  return { microsoft, google };
}

/**
 * คืนช่องทางที่แอดมินเปิดใช้งาน (ใช้ได้ทั้งบัญชี @psu.ac.th และบุคคลภายนอก เพราะ @psu.ac.th รองรับทั้ง Microsoft และ Google)
 */
export function resolveAvailableLoginProviders(
  settings?: LoginProvidersSettings | null
): LoginProvidersSettings {
  return normalizeLoginProviders(settings);
}

export function getLoginProvidersHint(
  providers: LoginProvidersSettings,
  opts: { universityOnly?: boolean } = {}
): string {
  const available = normalizeLoginProviders(providers);
  if (available.microsoft && available.google) {
    return opts.universityOnly
      ? 'ใช้บัญชีมหาวิทยาลัย (@psu.ac.th) ผ่าน Microsoft หรือ Google'
      : 'นักศึกษา/บุคลากร ม.อ. แนะนำใช้ Microsoft · ม.อ. หรือบุคคลภายนอกใช้ Google ได้';
  }
  if (available.microsoft) {
    return opts.universityOnly
      ? 'สำหรับนักศึกษาและบุคลากร ม.อ. (@psu.ac.th) ผ่านบัญชี Microsoft'
      : 'เข้าสู่ระบบด้วยบัญชี PSU Microsoft (@psu.ac.th)';
  }
  return opts.universityOnly
    ? 'สำหรับนักศึกษาและบุคลากร ม.อ. (@psu.ac.th) ผ่านบัญชี Google'
    : 'เข้าสู่ระบบด้วยบัญชี Google';
}
