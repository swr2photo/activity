// ===== Roles / Permissions =====
export type AdminRole = 'super_admin' | 'department_admin' | 'moderator' | 'viewer';

export type AdminPermission =
  | 'manage_users'
  | 'manage_activities'
  | 'view_reports'
  | 'export_data'
  | 'manage_admins'
  | 'system_settings'
  | 'moderate_content'
  // ── สิทธิ์ย่อย (ให้แยกได้ทีละอย่าง หรือได้มาพร้อมสิทธิ์หลักที่ครอบไว้) ──
  | 'checkin_scan'
  | 'manage_signup_forms'
  | 'manage_short_links'
  | 'view_audit_logs';

export interface AdminProfile {
  uid: string;
  email: string;
  displayName: string;
  firstName: string;
  lastName: string;
  role: AdminRole;
  department: AdminDepartment;
  permissions: AdminPermission[];
  isActive: boolean;
  createdAt: any;
  updatedAt: any;
  createdBy?: string;
  lastLoginAt?: any;
  profileImage?: string;
}

// ===== Departments =====
export type AdminDepartment =
  | 'student_union'
  | 'science_faculty'
  | 'engineering_faculty'
  | 'business_faculty'
  | 'liberal_arts_faculty'
  | 'education_faculty'
  | 'clubs'
  | 'communities'
  | 'all';

export const DEPARTMENT_LABELS: Record<AdminDepartment, string> = {
  student_union: 'สโมสรนักศึกษา',
  science_faculty: 'คณะวิทยาศาสตร์',
  engineering_faculty: 'คณะวิศวกรรมศาสตร์',
  business_faculty: 'คณะบริหารธุรกิจ',
  liberal_arts_faculty: 'คณะศิลปศาสตร์',
  education_faculty: 'คณะครุศาสตร์',
  clubs: 'ชมรม',
  communities: 'ชุมชน',
  all: 'ทุกสังกัด',
};

export const DEPARTMENTS: AdminDepartment[] = [
  'student_union',
  'science_faculty',
  'engineering_faculty',
  'business_faculty',
  'liberal_arts_faculty',
  'education_faculty',
  'clubs',
  'communities',
  'all',
];

export const ROLE_LABELS: Record<AdminRole, string> = {
  super_admin: 'ผู้ดูแลระบบสูงสุด',
  department_admin: 'ผู้ดูแลแผนก',
  moderator: 'ผู้ดูแล',
  viewer: 'ผู้ดู',
};

export const ROLE_PERMISSIONS: Record<AdminRole, AdminPermission[]> = {
  super_admin: [
    'manage_users', 'manage_activities', 'view_reports',
    'export_data', 'manage_admins', 'system_settings', 'moderate_content',
  ],
  department_admin: [
    'manage_users', 'manage_activities', 'view_reports',
    'export_data', 'moderate_content',
  ],
  moderator: ['manage_activities', 'view_reports', 'moderate_content'],
  viewer: ['view_reports'],
};

// ===== Permission catalog (ใช้ทั้งฝั่ง client และ server) =====

export type PermissionGroupId = 'activities' | 'people' | 'reports' | 'system';

export const PERMISSION_GROUPS: Array<{ id: PermissionGroupId; label: string }> = [
  { id: 'activities', label: 'กิจกรรมและหน้างาน' },
  { id: 'people', label: 'ผู้ใช้และทีมแอดมิน' },
  { id: 'reports', label: 'รายงานและข้อมูล' },
  { id: 'system', label: 'ระบบ' },
];

export const PERMISSION_META: Record<
  AdminPermission,
  { label: string; en: string; desc: string; group: PermissionGroupId; superOnlyGrant?: boolean }
> = {
  manage_activities: {
    label: 'จัดการกิจกรรม (ทั้งหมด)', en: 'Manage Activities', group: 'activities',
    desc: 'สร้าง/แก้ไข/ปิดกิจกรรมและ QR รวมถึงฟอร์มสมัคร ลิงก์ย่อ และสแกนเช็กอิน',
  },
  manage_signup_forms: {
    label: 'ฟอร์มสมัครเข้าร่วมงาน', en: 'Signup Forms', group: 'activities',
    desc: 'สร้างและแก้ไขฟอร์มสมัคร ดู/อนุมัติใบสมัคร ประกาศ บัตรเข้างาน และจับคู่สายรหัส',
  },
  manage_short_links: {
    label: 'ลิงก์ย่อ & Dynamic QR', en: 'Short Links', group: 'activities',
    desc: 'สร้างและแก้ไขลิงก์ย่อ และ QR ที่เปลี่ยนอัตโนมัติ',
  },
  checkin_scan: {
    label: 'สแกนเช็กอินเข้างาน', en: 'Check-in Scanner', group: 'activities',
    desc: 'เปิดกล้องสแกนบัตรเข้างาน/รหัสนักศึกษา เพื่อเช็กอินหน้างานทันที',
  },
  moderate_content: {
    label: 'กลั่นกรองเนื้อหา', en: 'Moderate Content', group: 'activities',
    desc: 'จัดการเนื้อหาที่ถูกรายงานหรือไม่เหมาะสม',
  },
  manage_users: {
    label: 'จัดการผู้ใช้', en: 'Manage Users', group: 'people',
    desc: 'ดู/แก้ไขบัญชีผู้ใช้และรายชื่อนักศึกษา',
  },
  manage_admins: {
    label: 'จัดการทีมแอดมิน', en: 'Manage Admins', group: 'people',
    desc: 'เพิ่ม แก้ไขสิทธิ์ เชิญ และลบผู้ดูแล (ในสังกัดตัวเอง)',
  },
  view_reports: {
    label: 'ดูรายงาน', en: 'View Reports', group: 'reports',
    desc: 'เข้าถึงรายชื่อผู้เข้าร่วม ผลแบบประเมิน และสถิติ',
  },
  export_data: {
    label: 'ส่งออกข้อมูล', en: 'Export Data', group: 'reports',
    desc: 'ดาวน์โหลดข้อมูลเป็นไฟล์ Excel/CSV',
  },
  view_audit_logs: {
    label: 'ดูบันทึกการใช้งาน', en: 'Audit Logs', group: 'system',
    desc: 'ดูประวัติการกระทำของแอดมินทั้งหมด (Audit Logs)',
  },
  system_settings: {
    label: 'ตั้งค่าระบบ', en: 'System Settings', group: 'system', superOnlyGrant: true,
    desc: 'แก้ไขการตั้งค่าส่วนกลาง โหมดปิดปรับปรุง และหน้าปก',
  },
};

export const ALL_PERMISSIONS = Object.keys(PERMISSION_META) as AdminPermission[];

/**
 * สิทธิ์หลักที่ "ครอบ" สิทธิ์ย่อย — เช่น ใครมี manage_activities อยู่แล้วก็ใช้ฟอร์มสมัคร/ลิงก์ย่อ/สแกนเช็กอินได้ต่อ
 * (คงพฤติกรรมเดิมของแอดมินที่มีอยู่) แต่จะให้เฉพาะสิทธิ์ย่อยกับทีมงานบางคนก็ได้
 */
export const PERMISSION_IMPLIES: Partial<Record<AdminPermission, AdminPermission[]>> = {
  manage_activities: ['manage_signup_forms', 'manage_short_links', 'checkin_scan'],
};

const toPermList = (v: unknown): AdminPermission[] =>
  Array.isArray(v) ? (v.filter((p) => (ALL_PERMISSIONS as string[]).includes(p)) as AdminPermission[]) : [];

/**
 * สิทธิ์ที่ใช้ได้จริง: super_admin ได้ทุกอย่าง / มีรายการ permissions → ใช้ตามนั้น (+ สิทธิ์ย่อยที่ถูกครอบ)
 * / ไม่มีรายการเลย (บัญชีเก่า) → ใช้ค่าเริ่มต้นของบทบาท
 */
export function effectivePermissions(
  role: AdminRole | string | undefined,
  permissions: unknown
): Set<AdminPermission> {
  if (role === 'super_admin') return new Set(ALL_PERMISSIONS);
  const base = Array.isArray(permissions)
    ? toPermList(permissions)
    : (ROLE_PERMISSIONS[role as AdminRole] ?? []);
  const out = new Set<AdminPermission>(base);
  for (const p of base) for (const c of PERMISSION_IMPLIES[p] ?? []) out.add(c);
  return out;
}

/** ตรวจสิทธิ์แบบเดียวกันทั้งระบบ */
export const can = (
  admin: { role?: AdminRole | string; permissions?: unknown } | null | undefined,
  perm?: AdminPermission
) => !perm || (!!admin && effectivePermissions(admin.role, admin.permissions).has(perm));

/** สิทธิ์นี้ถูกครอบโดยสิทธิ์หลักตัวไหนในรายการ (ไว้แสดง "รวมอยู่ใน …") */
export function impliedBy(perm: AdminPermission, list: AdminPermission[]): AdminPermission | null {
  for (const p of list) if (PERMISSION_IMPLIES[p]?.includes(perm)) return p;
  return null;
}

/** ชุดสิทธิ์สำเร็จรูป — กดครั้งเดียวได้ทั้งบทบาท + สิทธิ์ */
export const PERMISSION_PRESETS: Array<{
  id: string;
  label: string;
  desc: string;
  role: AdminRole;
  permissions: AdminPermission[];
}> = [
  {
    id: 'checkin_staff', label: 'ทีมงานหน้างาน', role: 'viewer',
    desc: 'สแกนเช็กอินเข้างานได้อย่างเดียว',
    permissions: ['checkin_scan'],
  },
  {
    id: 'event_organizer', label: 'ผู้จัดงาน', role: 'moderator',
    desc: 'ดูแลฟอร์มสมัคร สแกนเช็กอิน และดูรายงาน',
    permissions: ['manage_signup_forms', 'checkin_scan', 'view_reports', 'export_data'],
  },
  {
    id: 'activity_manager', label: 'ผู้จัดการกิจกรรม', role: 'moderator',
    desc: 'จัดการกิจกรรมทั้งหมด รวมฟอร์มสมัคร ลิงก์ย่อ และเช็กอิน',
    permissions: ['manage_activities', 'view_reports', 'export_data', 'moderate_content'],
  },
  {
    id: 'reporter', label: 'ฝ่ายรายงาน', role: 'viewer',
    desc: 'ดูและส่งออกรายงานเท่านั้น',
    permissions: ['view_reports', 'export_data'],
  },
  {
    id: 'dept_admin', label: 'แอดมินสังกัด', role: 'department_admin',
    desc: 'ค่าเริ่มต้นของแอดมินสังกัด',
    permissions: [...ROLE_PERMISSIONS.department_admin],
  },
];

export const hasPermission = (admin: AdminProfile, perm: AdminPermission) => can(admin, perm);

// ===== Helpers (normalize/compare department) =====

// ช่วย normalize string
const norm = (v: string) => String(v ?? '').trim().toLowerCase();

// reverse map: label(TH) -> key
const LABEL_TO_KEY: Record<string, AdminDepartment> = Object.entries(DEPARTMENT_LABELS)
  .reduce((acc, [k, v]) => {
    acc[norm(v)] = k as AdminDepartment;
    return acc;
  }, {} as Record<string, AdminDepartment>);

// คำพ้อง/คีย์เวิร์ดที่เจอบ่อย (TH/EN) -> key
const KEYWORDS: Array<[AdminDepartment, string[]]> = [
  ['science_faculty', [
    'คณะวิทยาศาสตร์', 'วิทยาศาสตร์', 'วิทยา', 'วิทย์',
    'วิทยาการคอมพิวเตอร์', 'วิทยาการคำนวณ', 'คอมพิวเตอร์', 'computer', 'science', 'sci'
  ]],
  ['engineering_faculty', [
    'คณะวิศวกรรมศาสตร์', 'วิศวกรรม', 'วิศว', 'engineering', 'engineer', 'eng'
  ]],
  ['business_faculty', [
    'คณะบริหารธุรกิจ', 'บริหารธุรกิจ', 'บริหาร', 'การบัญชี', 'การเงิน',
    'business', 'management', 'account', 'finance', 'biz'
  ]],
  ['liberal_arts_faculty', [
    'คณะศิลปศาสตร์', 'ศิลปศาสตร์', 'มนุษยศาสตร์', 'liberal arts', 'arts', 'la'
  ]],
  ['education_faculty', [
    'คณะครุศาสตร์', 'ครุศาสตร์', 'ศึกษาศาสตร์', 'education', 'edu'
  ]],
  ['student_union', [
    'สโมสรนักศึกษา', 'สโมสร', 'student union', 'union', 'student'
  ]],
  ['clubs', ['ชมรม', 'club', 'clubs']],
  ['communities', ['ชุมชน', 'community', 'communities']],
  ['all', ['ทุกสังกัด', 'ทั้งหมด', 'all']]
];

// legacy map แบบตรงตัว (คีย์สั้น ๆ เก่า)
const LEGACY_DEPARTMENT_MAP: Record<string, AdminDepartment> = {
  it: 'science_faculty',
  sci: 'science_faculty',
  eng: 'engineering_faculty',
  biz: 'business_faculty',
  arts: 'liberal_arts_faculty',
  edu: 'education_faculty',
  student: 'student_union',
  union: 'student_union',
  club: 'clubs',
  community: 'communities',
  all: 'all',
};

/**
 * รับค่ามาหลายรูปแบบ (คีย์, ชื่อไทย, คำพ้อง, คำย่อ)
 * แล้วแปลงเป็นคีย์มาตรฐานของระบบ
 */
export const normalizeDepartment = (input: string | null | undefined): AdminDepartment => {
  if (!input) return 'all';
  const raw = String(input).trim();
  const lower = norm(raw);

  // 1) ถ้าเป็น key ที่ระบบรู้จักอยู่แล้ว
  if ((DEPARTMENTS as string[]).includes(raw)) return raw as AdminDepartment;

  // 2) ถ้าตรงกับ label ไทยแบบ exact
  if (LABEL_TO_KEY[lower]) return LABEL_TO_KEY[lower];

  // 3) legacy สั้น ๆ
  if (LEGACY_DEPARTMENT_MAP[lower]) return LEGACY_DEPARTMENT_MAP[lower];

  // 4) keyword matching (contains)
  for (const [key, kws] of KEYWORDS) {
    if (kws.some(k => lower.includes(norm(k)))) return key;
  }

  // ไม่แมตช์อะไรเลย -> all (กันพัง)
  return 'all';
};

/** เทียบสองค่าที่อาจมาคนละรูปแบบ ว่าเป็นสังกัดเดียวกันหรือไม่ */
export const deptEquals = (a: string | null | undefined, b: string | null | undefined) =>
  normalizeDepartment(a) === normalizeDepartment(b);

/** คืน label ไทยตามคีย์/อินพุตที่ให้มา */
export const getDepartmentLabel = (dep: string | AdminDepartment): string =>
  DEPARTMENT_LABELS[normalizeDepartment(dep as string)];

/**
 * ตรวจว่าแอดมินมีสิทธิ์เข้าถึงรายการของสังกัดนี้หรือไม่
 * - super_admin หรือแอดมินสังกัด 'all' เข้าถึงได้ทุกสังกัด
 * - รายการส่วนกลางที่มีสังกัดเป็น 'all' ("ทุกสังกัด") เปิดให้แอดมินที่มีสิทธิ์เข้าถึงร่วมกันได้
 */
export function canAccessDepartment(
  admin: { role?: AdminRole | string | null; department?: string | null },
  itemDepartment: string | null | undefined
): boolean {
  if (admin.role === 'super_admin' || normalizeDepartment(admin.department) === 'all') {
    return true;
  }
  const itemDept = normalizeDepartment(itemDepartment);
  return itemDept === 'all' || itemDept === normalizeDepartment(admin.department);
}

export interface AdminProfile {
  uid: string;
  email: string;
  displayName: string;
  firstName: string;
  lastName: string;
  role: AdminRole;
  department: AdminDepartment;
  permissions: AdminPermission[];
  isActive: boolean;
  createdAt: any;
  updatedAt: any;
  createdBy?: string;
  lastLoginAt?: any;
  profileImage?: string;

  /** พิกัดโฟกัสรูปโปรไฟล์ (เปอร์เซ็นต์ 0–100), ใช้จัดตำแหน่งรูป 1:1 */
  profileImagePosX?: number;
  profileImagePosY?: number;
}