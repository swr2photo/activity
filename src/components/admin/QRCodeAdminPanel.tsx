
// components/admin/QRCodeAdminPanel.tsx
'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Spinner } from '@/components/ui/spinner';
import { CardGridSkeleton, ListSkeleton } from '@/components/ui/loading-skeletons';
import { Switch } from '@/components/ui/switch';
import { Checkbox } from '@/components/ui/checkbox';
import { Separator } from '@/components/ui/separator';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog';
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from '@/components/ui/select';
import {
  Tooltip,
  TooltipTrigger,
  TooltipContent,
  TooltipProvider,
} from '@/components/ui/tooltip';
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
} from '@/components/ui/dropdown-menu';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import ActivityAccessConfigurator from './ActivityAccessConfigurator';
import { DEFAULT_GEO_GUARD, normalizeGeoGuard, type GeoGuardConfig } from '@/lib/geoGuardCore';
import GeoGuardSettings from './GeoGuardSettings';
import {
  DEFAULT_ACTIVITY_ACCESS_RULES,
  normalizeActivityAccessRules,
  type ActivityAccessRules,
} from '@/lib/activityEligibility';
import { cn } from '@/lib/utils';
import {
  MonitorPlay,
  QrCode as QrCodeIcon,
  Plus as AddIcon,
  Pencil as EditIcon,
  Trash2 as DeleteIcon,
  Eye as ViewIcon,
  Image as ImageIcon,
  X as ClearIcon,
  Shuffle as ShuffleIcon,
  Copy as CopyIcon,
  Eye as PreviewIcon,
  MapPin as PlaceIcon,
  Download as DownloadIcon,
  Users as PeopleIcon,
  LayoutGrid as GridIcon,
  Rows3 as TableIcon,
  LocateFixed as MyLocationIcon,
  Tag as BadgeIcon,
  X as CloseIcon,
  Paperclip as AttachFileIcon,
  History as HistoryIcon,
  RotateCcw as RotateCcwIcon,
  Sparkles as SparklesIcon,
} from 'lucide-react';


import dayjs, { Dayjs } from 'dayjs';

import {
  getAllActivities,
  getActivitiesByDepartment,
  subscribeActivities,
  toggleActivityLive,
  reopenEndedActivity,
  createActivity,
  deleteActivity,
  notifyActivitiesChanged,
  listActivityVersions,
  restoreActivityVersion,
  compareActivityVersionWithCurrent,
  type Activity,
  type ActivityFile,
  type SurveyQuestion,
  type SurveySection,
  type ActivityVersionMeta,
  type ActivityVersionDiffRow,
} from '../../lib/adminFirebase';
import {
  buildActivityPosterCanvas,
  downloadCanvasPng,
  type PosterVariant,
} from '../../lib/activityPoster';
import { DEPARTMENT_LABELS, type AdminProfile, type AdminDepartment } from '../../types/admin';
import { QuillEditor } from './QuillEditor';
import { ActivityTable } from './qr/ActivityTable';
import SurveyBuilder from './SurveyBuilder';
import type { ExternalFormConfig } from '@/lib/externalSurveyCore';
import AIImageDialog from './AIImageDialog';
import { clearLocalDraft, formatDraftTime, loadLocalDraft, saveLocalDraft } from '@/lib/formDraft';

import { adminAuth as auth } from '../../lib/firebaseAdminClient';
import { adminFetchJson } from '@/lib/adminApiClient';
import { adminStorage as storage } from '../../lib/firebaseAdminStorage';
import { ref, uploadBytes, getDownloadURL, deleteObject } from 'firebase/storage';
import { blobToDataUrl, compressImageFile } from '../../utils/cropImage';
import { DateTimeField } from '@/components/ui/date-time-field';

import GeofenceMap from '../maps/GeofenceMap';
import PlaceSearchInput, { reverseGeocodePlace } from '../maps/PlaceSearchInput';
import { useLoadScript } from '@react-google-maps/api';
import { PageHeader } from './shared/PageHeader';
import { useConfirm } from '@/components/providers/ConfirmDialogProvider';
import { useSnackbar } from '@/lib/toast';

const BANNER_COLOR_PRESETS = [
  '#0ea5e9',
  '#0284c7',
  '#4f46e5',
  '#7c3aed',
  '#06b6d4',
  '#14b8a6',
  '#10b981',
  '#22c55e',
  '#f59e0b',
  '#f97316',
  '#ef4444',
  '#e11d48',
  '#ec4899',
  '#d946ef',
  '#8b5cf6',
  '#6366f1',
  '#0f172a',
  '#334155',
  '#64748b',
  '#ffffff',
] as const;

const COLOR_PRESET_GROUPS = [
  {
    label: 'แนะนำ',
    colors: [...BANNER_COLOR_PRESETS],
  },
  {
    label: 'Sky / Blue',
    colors: ['#f0f9ff', '#bae6fd', '#38bdf8', '#0ea5e9', '#0284c7', '#075985'],
  },
  {
    label: 'Indigo / Violet',
    colors: ['#eef2ff', '#c7d2fe', '#818cf8', '#6366f1', '#4f46e5', '#7c3aed'],
  },
  {
    label: 'Emerald / Teal',
    colors: ['#ecfdf5', '#a7f3d0', '#34d399', '#10b981', '#059669', '#0f766e'],
  },
  {
    label: 'Amber / Rose',
    colors: ['#fffbeb', '#fde68a', '#f59e0b', '#ea580c', '#fb7185', '#e11d48'],
  },
  {
    label: 'Neutral',
    colors: ['#ffffff', '#f8fafc', '#cbd5e1', '#64748b', '#334155', '#0f172a'],
  },
];

type EditSectionId =
  | 'basics'
  | 'banner'
  | 'content'
  | 'location'
  | 'schedule'
  | 'regcodes'
  | 'sessions'
  | 'survey'
  | 'files';

const EDIT_SECTIONS: { id: EditSectionId; label: string }[] = [
  { id: 'basics', label: 'ข้อมูลพื้นฐาน' },
  { id: 'banner', label: 'แบนเนอร์และสี' },
  { id: 'content', label: 'รายละเอียด' },
  { id: 'location', label: 'สถานที่' },
  { id: 'schedule', label: 'เวลาและตัวเลือก' },
  { id: 'regcodes', label: 'รหัสลงทะเบียน' },
  { id: 'sessions', label: 'รอบกิจกรรม' },
  { id: 'survey', label: 'แบบประเมิน' },
  { id: 'files', label: 'ไฟล์แนบ' },
];

function toHexColor(value?: string, fallback = '#0ea5e9'): string {
  if (!value) return fallback;
  const v = value.trim();
  if (/^#[0-9A-Fa-f]{6}$/.test(v)) return v;
  if (/^#[0-9A-Fa-f]{3}$/.test(v)) {
    const r = v[1];
    const g = v[2];
    const b = v[3];
    return `#${r}${r}${g}${g}${b}${b}`;
  }
  if (/^#[0-9A-Fa-f]{8}$/.test(v)) return `#${v.slice(1, 7)}`;
  return fallback;
}

const GRADIENT_PRESETS: { color: string; percent: number }[][] = [
  [
    { color: '#4f46e5', percent: 0 },
    { color: '#06b6d4', percent: 100 },
  ],
  [
    { color: '#0ea5e9', percent: 0 },
    { color: '#8b5cf6', percent: 100 },
  ],
  [
    { color: '#10b981', percent: 0 },
    { color: '#06b6d4', percent: 100 },
  ],
  [
    { color: '#f59e0b', percent: 0 },
    { color: '#ef4444', percent: 100 },
  ],
  [
    { color: '#ec4899', percent: 0 },
    { color: '#8b5cf6', percent: 100 },
  ],
  [
    { color: '#0f172a', percent: 0 },
    { color: '#334155', percent: 50 },
    { color: '#0ea5e9', percent: 100 },
  ],
];

function DayjsDateTimeInput({
  value,
  onChange,
  placeholder,
  className,
}: {
  value?: Dayjs | null;
  onChange: (v: Dayjs | null) => void;
  placeholder?: string;
  className?: string;
}) {
  const formatted =
    value && dayjs.isDayjs(value) && value.isValid()
      ? value.format('YYYY-MM-DDTHH:mm')
      : '';
  return (
    <DateTimeField
      aria-label={placeholder}
      placeholder={placeholder}
      value={formatted}
      onChange={(raw) => onChange(raw ? dayjs(raw) : null)}
      className={cn('w-full', className)}
    />
  );
}

function ColorPickerField({
  label,
  value,
  onChange,
  placeholder,
  allowCssGradient,
}: {
  label: string;
  value?: string;
  onChange: (v: string) => void;
  placeholder?: string;
  allowCssGradient?: boolean;
}) {
  const raw = (value || '').trim();
  const hexValue = toHexColor(raw);
  const previewBg = raw || hexValue;

  return (
    <div className="space-y-2">
      <Label>{label}</Label>
      <div className="flex flex-wrap items-center gap-2">
        <label className="relative flex h-10 cursor-pointer items-center gap-2 rounded-lg border border-input bg-background px-2.5 text-xs font-mono shadow-sm hover:bg-muted/40">
          <input
            type="color"
            value={hexValue}
            onChange={(e) => onChange(e.target.value.toLowerCase())}
            className="h-6 w-6 cursor-pointer rounded border-0 bg-transparent p-0"
            aria-label={label}
          />
          <span>{/gradient\(/i.test(raw) ? 'ไล่สี' : hexValue.toUpperCase()}</span>
        </label>

        <Input
          className="min-w-[10rem] flex-1 font-mono text-sm"
          value={value || ''}
          onChange={(e) => onChange(e.target.value)}
          placeholder={
            placeholder ||
            (allowCssGradient ? '#0ea5e9 หรือ linear-gradient(...)' : '#0ea5e9')
          }
        />

        <div
          className="h-10 w-10 shrink-0 rounded-lg border border-border shadow-inner"
          style={{ background: previewBg }}
          title="ตัวอย่างสี"
        />
      </div>

      <div className="flex flex-wrap gap-1.5">
        {BANNER_COLOR_PRESETS.map((c) => (
          <button
            key={c}
            type="button"
            title={c}
            onClick={() => onChange(c.toLowerCase())}
            className={cn(
              'h-7 w-7 rounded-md border border-black/10 transition-transform hover:scale-110',
              raw.toLowerCase() === c.toLowerCase() && 'ring-2 ring-primary ring-offset-2'
            )}
            style={{ background: c }}
          />
        ))}
        {allowCssGradient &&
          GRADIENT_PRESETS.slice(0, 4).map((g, i) => {
            const css = `linear-gradient(90deg, ${g
              .map((s) => `${s.color} ${s.percent}%`)
              .join(', ')})`;
            return (
              <button
                key={`g-${i}`}
                type="button"
                title="ไล่สี"
                onClick={() => onChange(css)}
                className={cn(
                  'h-7 w-10 rounded-md border border-black/10 transition-transform hover:scale-105',
                  raw === css && 'ring-2 ring-primary ring-offset-2'
                )}
                style={{ background: css }}
              />
            );
          })}
      </div>

      {allowCssGradient && (
        <p className="text-xs text-muted-foreground">
          ในจานสีสลับแท็บ <span className="font-medium text-foreground">สีเดียว / ไล่สี</span> เพื่อตั้ง gradient ได้
        </p>
      )}
    </div>
  );
}

/* ===================== Small utils ===================== */
const clean = <T extends Record<string, any>>(obj: T): T => {
  const out: any = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined || v === null || (typeof v === 'string' && v.trim() === '')) continue;
    out[k] = v;
  }
  return out as T;
};
const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

// อ่าน baseUrl จาก ENV (fallback เป็น window.location.origin)
const envBase = (process.env.NEXT_PUBLIC_SITE_URL || process.env.NEXT_PUBLIC_BASE_URL || '').toString();

const getBaseUrl = () => {
  if (typeof window !== 'undefined' && window.location.origin) {
    const origin = window.location.origin;
    const isLocalhost = origin.includes('localhost') || origin.includes('127.0.0.1') || origin.includes('[::1]');
    if (isLocalhost && envBase) {
      return envBase.replace(/\/$/, '');
    }
    return origin.replace(/\/$/, '');
  }
  if (envBase) return envBase.replace(/\/$/, '');
  return '';
};

// สร้าง URL ที่จะ encode ลง QR (สั้น เพื่อไม่ให้ข้อมูลเยอะเกิน)
const makeShortUrl = (code: string) => `${getBaseUrl()}/r/${encodeURIComponent(code.trim().toUpperCase())}`;

// URL หน้าลงทะเบียน (ไว้แสดง/เปิดดูหน้า)
const makeRegisterUrl = (code: string) => `${getBaseUrl()}/register?activity=${encodeURIComponent(code.trim().toUpperCase())}`;

const pathFromStorageUrl = (url?: string | null): string | null => {
  if (!url) return null;
  const i = url.indexOf('/o/');
  if (i === -1) return null;
  const after = url.substring(i + 3);
  const path = after.split('?')[0];
  return decodeURIComponent(path);
};

const randomHex = (bytes: number) =>
  Array.from(crypto.getRandomValues(new Uint8Array(bytes)))
    .map((x) => x.toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase();
const randomActivityCode = () => randomHex(16);
const randomUserCode = () => randomHex(8);

const downloadDataUrl = (dataUrl: string, filename: string) => {
  const a = document.createElement('a');
  a.href = dataUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
};

// ปลอดภัยเวลา index DEPARTMENT_LABELS
const deptLabelOf = (dept: string | undefined | null) =>
  (DEPARTMENT_LABELS as Record<string, string>)[String(dept ?? '')] ?? String(dept ?? '');

/* ===================== Registration Code Series helpers ===================== */
const padNum = (n: number, digits: number) => String(Math.max(0, n)).padStart(digits, '0');
const formatRegCode = (prefix: string, seq: number, digits: number) =>
  `${String(prefix || '').toUpperCase()}${padNum(seq, digits)}`;
const isValidPrefix = (v: string) => /^[A-Z]{1,6}$/.test(String(v || '').toUpperCase().trim());
const regRangeText = (prefix: string, start: number, total: number, digits: number) => {
  const p = String(prefix || '').toUpperCase().trim();
  const s = Math.max(1, Number(start || 1));
  const t = Math.max(0, Number(total || 0));
  const d = clamp(Number(digits || 2), 1, 6);
  if (!p || !isValidPrefix(p) || t <= 0) return '-';
  return `${formatRegCode(p, s, d)} - ${formatRegCode(p, s + t - 1, d)}`;
};

/* ===================== QR helpers ===================== */
// PNG DataURL
const generateQrPng = async (text: string, size = 600) => {
  const QR = await import('qrcode');
  return QR.toDataURL(text, { margin: 1, width: size, errorCorrectionLevel: 'M' });
};

/* ===================== Time helpers ===================== */
const INVALID_DJ = dayjs(new Date(NaN)); // invalid instance (หลบ TS ไม่มี dayjs.invalid())
const toDay = (v: any | undefined) => {
  if (v == null) return INVALID_DJ;
  const d = typeof v?.toDate === 'function' ? v.toDate() : v;
  return dayjs(d);
};
const fmt = (v: any, f = 'DD MMM YYYY HH:mm') => {
  const d = toDay(v);
  return d.isValid() ? d.format(f) : '-';
};

/* ===================== Types for local use ===================== */
type BannerMode = 'image' | 'color' | 'none';

type CreateForm = {
  activityName: string;
  activityCode: string;
  headerTitle: string;
  description: string;
  location: string;
  /** ห้อง / จุดจัดกิจกรรมจริง (แยกจากตำแหน่งบนแผนที่) */
  venueRoom?: string;
  latitude?: number;
  longitude?: number;
  checkInRadius: number;
  /** ระบบกันโกงตอนเช็กอิน (เก็บใน extra.geoGuard) */
  geoGuard: GeoGuardConfig;
  startDateTime: Dayjs | null;
  endDateTime: Dayjs | null;
  isActive: boolean;
  scanEnabled: boolean;
  requiresUniversityLogin: boolean;
  singleUserMode: boolean;
  maxParticipants?: number;
  targetUrl: string;
  qrDataUrl: string; // preview QR
  userCode: string;
  bannerMode: BannerMode;
  bannerUrl?: string;
  bannerFile?: File | null;
  bannerColor?: string;
  bannerTintColor?: string;
  bannerTintOpacity: number; // 0..1

  // ✅ Registration code series (เช่น CS01 - CS92)
  regCodeEnabled: boolean;
  regCodePrefix: string;
  regCodeDigits: number; // 1..6
  regCodeStart: number; // >= 1
  regCodeTotal: number; // >= 0
  regCodeNext: number; // internal tracking (read-only for admin)
  regCodeAssigned: number; // internal tracking (read-only for admin)
  
  // Dynamic QR Code (Rolling QR)
  dynamicQREnabled: boolean;
  /** ชื่อจุดลงทะเบียนหน้างาน (แสดงตอน QR หมดอายุ) */
  onsiteRegistrationPoint: string;

  // กิจกรรมย่อย (Sessions)
  sessions: { id: string; name: string; startDateTime: Dayjs | null; endDateTime: Dayjs | null; files?: ActivityFile[] }[];

  // แบบประเมิน (Survey)
  surveyConfig: {
    enabled: boolean;
    title?: string;
    description?: string;
    bannerUrl?: string;
    privacyNote?: string;
    sections?: SurveySection[];
    openAt: Dayjs | null;
    closeAt: Dayjs | null;
    sessionEligibility: 'any' | 'all' | 'specific';
    requiredSessionIds: string[];
    questions: SurveyQuestion[];
    forceOpenUntil?: any;
    userForceOpenUntil?: Record<string, any>;
    externalForm?: ExternalFormConfig;
  };

  // ไฟล์/เอกสารแนบกิจกรรมหลัก
  files: ActivityFile[];

  // สิทธิ์ผู้ลงทะเบียนเข้าร่วมกิจกรรม (บังคับสมัครล่วงหน้า / ชั้นปี / กลุ่มผู้ใช้ / ข้อยกเว้น)
  accessRules: ActivityAccessRules;
};

const defaultForm: CreateForm = {
  activityName: '',
  activityCode: '',
  headerTitle: '',
  description: '',
  location: '',
  venueRoom: '',
  latitude: undefined,
  longitude: undefined,
  checkInRadius: 100,
  geoGuard: DEFAULT_GEO_GUARD,
  startDateTime: dayjs().startOf('minute'),
  endDateTime: dayjs().add(2, 'hour').startOf('minute'),
  isActive: false,
  scanEnabled: true,
  requiresUniversityLogin: true,
  singleUserMode: false,
  maxParticipants: undefined,
  targetUrl: '',
  qrDataUrl: '',
  userCode: '',
  bannerMode: 'none',
  bannerUrl: undefined,
  bannerFile: null,
  bannerColor: '#0ea5e9',
  bannerTintColor: '#0ea5e9',
  bannerTintOpacity: 0.42,

  // ✅ defaults (แก้ตามต้องการ)
  regCodeEnabled: false,
  regCodePrefix: 'CS',
  regCodeDigits: 2,
  regCodeStart: 1,
  regCodeTotal: 0,
  regCodeNext: 1,
  regCodeAssigned: 0,
  
  dynamicQREnabled: false,
  onsiteRegistrationPoint: '',
  accessRules: { ...DEFAULT_ACTIVITY_ACCESS_RULES },
  sessions: [],
  surveyConfig: {
    enabled: false,
    openAt: dayjs().add(2, 'hour').startOf('minute'),
    closeAt: dayjs().add(1, 'day').add(2, 'hour').startOf('minute'),
    sessionEligibility: 'any',
    requiredSessionIds: [],
    questions: [],
  },
  files: [],
};

/** แปลง surveyConfig จากฟอร์ม → บันทึก Firestore */
const serializeSurveyConfig = (cfg: CreateForm['surveyConfig']) => {
  const cleanQuestion = (q: SurveyQuestion) => {
    const outQ: Record<string, any> = {};
    for (const [k, v] of Object.entries(q)) {
      if (v !== undefined) outQ[k] = v;
    }
    return outQ;
  };
  const out: Record<string, any> = {
    enabled: !!cfg.enabled,
    questions: (cfg.questions || []).map(cleanQuestion),
    sessionEligibility: cfg.sessionEligibility || 'any',
    requiredSessionIds: cfg.requiredSessionIds || [],
  };
  if (cfg.title?.trim()) out.title = cfg.title.trim();
  if (cfg.description?.trim()) out.description = cfg.description.trim();
  if (cfg.bannerUrl?.trim()) out.bannerUrl = cfg.bannerUrl.trim();
  if (cfg.privacyNote?.trim()) out.privacyNote = cfg.privacyNote.trim();
  if (Array.isArray(cfg.sections) && cfg.sections.length > 0) {
    out.sections = cfg.sections.map((s, idx) => ({
      id: s.id,
      label: s.label,
      ...(s.description ? { description: s.description } : {}),
      order: typeof s.order === 'number' ? s.order : idx,
    }));
  }
  if (cfg.openAt) out.openAt = cfg.openAt.toDate();
  if (cfg.closeAt) out.closeAt = cfg.closeAt.toDate();
  if (cfg.forceOpenUntil != null) out.forceOpenUntil = cfg.forceOpenUntil;
  if (cfg.userForceOpenUntil && Object.keys(cfg.userForceOpenUntil).length > 0) {
    out.userForceOpenUntil = cfg.userForceOpenUntil;
  }
  if (cfg.externalForm && (cfg.externalForm.enabled || cfg.externalForm.formUrl?.trim())) {
    out.externalForm = cfg.externalForm;
  }
  return out;
};

interface Props {
  currentAdmin: AdminProfile;
}

const toDayjsSafe = (v: any): Dayjs | null => {
  if (!v) return null;
  if (dayjs.isDayjs(v)) return v;
  if (v.toDate) return dayjs(v.toDate());
  if (v instanceof Date) return dayjs(v);
  if (typeof v === 'object' && typeof v.seconds === 'number') {
    return dayjs(new Date(v.seconds * 1000));
  }
  const d = dayjs(v);
  return d.isValid() ? d : null;
};

const FileConfigSection: React.FC<{
  title: string;
  files: ActivityFile[];
  onChange: (files: ActivityFile[]) => void;
  activityCode: string;
  department: string;
}> = ({ title, files = [], onChange, activityCode, department }) => {
  const { enqueueSnackbar } = useSnackbar();
  const [uploadingId, setUploadingId] = useState<string | null>(null);

  const addFile = () => {
    const newFile: ActivityFile = {
      id: Date.now().toString(),
      name: '',
      url: '',
      type: 'pdf',
      description: '',
    };
    onChange([...files, newFile]);
  };

  const updateFile = (index: number, key: keyof ActivityFile, value: any) => {
    const newFiles = [...files];
    newFiles[index] = { ...newFiles[index], [key]: value };
    onChange(newFiles);
  };

  const removeFile = (index: number) => {
    onChange(files.filter((_, idx) => idx !== index));
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>, idx: number, fileId: string) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setUploadingId(fileId);
    try {
      let downloadUrl = '';
      if (file.type.startsWith('image/')) {
        const { blob, dataUrl } = await compressImageFile(file, {
          maxEdge: 1200,
          quality: 0.75,
          mimeType: 'image/jpeg',
        });
        try {
          const storagePath = `banners/${department}/file_${activityCode || 'temp'}_${Date.now()}_${Math.random().toString(36).substring(2, 7)}.jpg`;
          const r = ref(storage, storagePath);
          await uploadBytes(r, blob, {
            contentType: 'image/jpeg',
            cacheControl: 'public,max-age=31536000',
          });
          downloadUrl = await getDownloadURL(r);
        } catch {
          downloadUrl = dataUrl;
        }
      } else {
        try {
          const ext = file.name.split('.').pop() || 'file';
          const storagePath = `banners/${department}/file_${activityCode || 'temp'}_${Date.now()}_${Math.random().toString(36).substring(2, 7)}.${ext}`;
          const r = ref(storage, storagePath);
          await uploadBytes(r, file);
          downloadUrl = await getDownloadURL(r);
        } catch (storageErr: any) {
          if (file.size <= 450 * 1024) {
            downloadUrl = await blobToDataUrl(file);
          } else {
            throw storageErr;
          }
        }
      }

      const newFiles = [...files];
      newFiles[idx] = {
        ...newFiles[idx],
        url: downloadUrl,
        name: newFiles[idx].name || file.name,
      };
      onChange(newFiles);
    } catch (err: any) {
      enqueueSnackbar('อัปโหลดไฟล์ล้มเหลว: ' + err.message, { variant: 'error' });
    } finally {
      setUploadingId(null);
    }
  };

  return (
    <div className="mt-3">
      <p className="mb-2 text-sm font-medium flex items-center gap-1">
        <AttachFileIcon className="h-4 w-4" /> {title} ({files.length})
      </p>

      {files.length > 0 && (
        <div className="mb-3 flex flex-col gap-3">
          {files.map((file, idx) => (
            <div
              key={file.id}
              className="p-3 border border-dashed border-border rounded-lg bg-muted/50"
            >
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
                <div className="sm:col-span-4 flex flex-col gap-1.5">
                  <Label className="text-xs">ชื่อเอกสาร/หัวข้อข้อความ</Label>
                  <Input
                    value={file.name}
                    onChange={(e) => updateFile(idx, 'name', e.target.value)}
                    placeholder="เช่น คู่มืออบรม.pdf"
                  />
                </div>
                <div className="sm:col-span-3 flex flex-col gap-1.5">
                  <Label className="text-xs">ประเภท</Label>
                  <Select value={file.type} onValueChange={(v) => updateFile(idx, 'type', v)}>
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="pdf">ไฟล์ PDF</SelectItem>
                      <SelectItem value="image">รูปภาพ (Image)</SelectItem>
                      <SelectItem value="link">ลิงก์เว็บไซต์ (Link)</SelectItem>
                      <SelectItem value="text">ข้อความ/คำอธิบาย (Text)</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="sm:col-span-4 flex flex-col gap-1.5">
                  <Label className="text-xs">
                    {file.type === 'text' ? 'ข้อความ/คำอธิบาย' : 'URL ของไฟล์/ลิงก์'}
                  </Label>
                  <div className="flex items-center gap-2">
                    <Input
                      value={file.url}
                      onChange={(e) => updateFile(idx, 'url', e.target.value)}
                      placeholder={file.type === 'text' ? 'กรอกรายละเอียดข้อความที่นี่' : 'https://...'}
                    />
                    {file.type !== 'text' && (
                      <div>
                        <input
                          accept={file.type === 'image' ? 'image/*' : 'application/pdf,*/*'}
                          style={{ display: 'none' }}
                          id={`upload-file-btn-${file.id}`}
                          type="file"
                          onChange={(e) => handleFileUpload(e, idx, file.id)}
                          disabled={uploadingId !== null}
                        />
                        <label htmlFor={`upload-file-btn-${file.id}`}>
                          <Button
                            asChild
                            variant="outline"
                            size="sm"
                            disabled={uploadingId !== null}
                            className="min-w-[95px] cursor-pointer"
                          >
                            <span>
                              {uploadingId === file.id ? <Spinner size="sm" /> : 'อัปโหลด'}
                            </span>
                          </Button>
                        </label>
                      </div>
                    )}
                  </div>
                </div>
                <div className="sm:col-span-1 flex justify-end">
                  <Button
                    size="icon"
                    variant="ghost"
                    className="text-destructive"
                    onClick={() => removeFile(idx)}
                  >
                    <DeleteIcon className="h-4 w-4" />
                  </Button>
                </div>
                <div className="sm:col-span-12 flex flex-col gap-1.5">
                  <Label className="text-xs">รายละเอียดเพิ่มเติม (ระบุหรือไม่ก็ได้)</Label>
                  <Input
                    value={file.description || ''}
                    onChange={(e) => updateFile(idx, 'description', e.target.value)}
                    placeholder="เช่น ให้อ่านก่อนเข้าร่วมกิจกรรม..."
                  />
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      <Button variant="outline" size="sm" className="gap-2" onClick={addFile}>
        <AddIcon className="h-4 w-4" /> เพิ่มไฟล์/ลิงก์/ข้อความ
      </Button>
    </div>
  );
};

/* ===================== Main ===================== */
interface QRCodeAdminPanelProps {
  currentAdmin: AdminProfile;
}

const googleLibraries: ("places" | "geometry" | "drawing" | "visualization")[] = ['places', 'geometry'];

/** ตัด Plus Code นำหน้าออก เช่น "2F4X+HQ9 ตำบล..." */
function stripPlusCodePrefix(text: string): string {
  return text.replace(/^[A-Z0-9]{2,}\+[A-Z0-9]+\s*/i, '').trim() || text.trim();
}

function isPlusCodeLike(text?: string | null): boolean {
  if (!text) return true;
  const t = text.trim();
  return /^[A-Z0-9]{2,}\+[A-Z0-9]+$/i.test(t) || /^[A-Z0-9]{2,}\+[A-Z0-9]+\s/i.test(t);
}

function pickNameFromGeocodeResult(result: google.maps.GeocoderResult): string {
  const preferredTypes = [
    'establishment',
    'point_of_interest',
    'premise',
    'university',
    'school',
    'tourist_attraction',
  ];
  for (const type of preferredTypes) {
    const comp = result.address_components?.find((c) => c.types.includes(type));
    if (comp?.long_name && !isPlusCodeLike(comp.long_name)) return comp.long_name;
  }

  const cleaned = stripPlusCodePrefix(result.formatted_address || '');
  if (cleaned) {
    const first = cleaned.split(',')[0]?.trim();
    if (first && !isPlusCodeLike(first)) return first;
    return cleaned;
  }

  return result.formatted_address || '';
}

/* ---------- Small card preview (ระดับโมดูล กัน unmount/remount ทุก render) ---------- */
const QrPreviewCard: React.FC<{
  title: string;
  code: string;
  qr?: string;
  dept: string;
  when: string;
  room?: string;
  place?: string;
  scanEnabled: boolean;
  bannerUrl?: string;
  bannerColor?: string;
}> = React.memo(function QrPreviewCard({
  title,
  code,
  qr,
  dept,
  when,
  room,
  place,
  scanEnabled,
  bannerUrl,
  bannerColor,
}) {
  const hasImg = Boolean(bannerUrl);
  const style: React.CSSProperties = hasImg
    ? { backgroundImage: `url(${bannerUrl})`, backgroundSize: 'cover', backgroundPosition: 'center' }
    : bannerColor
    ? { background: bannerColor }
    : { background: 'linear-gradient(135deg,#4f46e5,#06b6d4)' };

  return (
    <div className="w-full overflow-hidden bg-transparent">
      <div className="h-[72px] sm:h-24" style={style} />
      <div className="p-3 sm:p-4">
        <div className="flex flex-col items-center gap-1.5">
          <span className="text-xs font-semibold text-muted-foreground">{dept}</span>
          <p className="text-base sm:text-[1.1rem] font-extrabold text-center leading-tight px-1 break-words">
            {title}
          </p>
          <span className="text-xs text-muted-foreground text-center px-1">{when}</span>
          {(room?.trim() || place?.trim()) && (
            <div className="flex flex-col items-center gap-0.5 text-center px-1">
              {room?.trim() ? (
                <>
                  <span className="text-xs font-semibold text-foreground flex items-center gap-1">
                    <PlaceIcon className="h-3 w-3 shrink-0" />
                    {room.trim()}
                  </span>
                  {place?.trim() && place.trim() !== room.trim() && (
                    <span className="text-[11px] text-muted-foreground">
                      ตำแหน่งบนแผนที่: {place.trim()}
                    </span>
                  )}
                </>
              ) : (
                <span className="text-xs text-muted-foreground flex items-center gap-1">
                  <PlaceIcon className="h-3 w-3 shrink-0" />
                  {place?.trim()}
                </span>
              )}
            </div>
          )}
          <div className="mt-2 p-1.5 sm:p-2 rounded-lg border border-dashed border-border relative w-[min(200px,70vw)] aspect-square">
            {qr ? (
              <img src={qr} alt="QR" className="w-full h-full block" />
            ) : (
              <div className="w-full h-full bg-muted rounded" />
            )}
            {!scanEnabled && (
              <div className="absolute inset-0 rounded-lg grid place-items-center p-2 bg-white/[.65] dark:bg-black/[.55]">
                <Badge variant="warning">ปิดการสแกนชั่วคราว</Badge>
              </div>
            )}
          </div>
          <Badge variant="secondary" className="font-mono max-w-full">{code}</Badge>
        </div>
      </div>
    </div>
  );
});

const QRCodeAdminPanel: React.FC<QRCodeAdminPanelProps> = ({ currentAdmin }) => {
  const confirm = useConfirm();
  const { enqueueSnackbar } = useSnackbar();
  const { isLoaded: isGoogleMapsLoaded } = useLoadScript({
    googleMapsApiKey: process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY || '',
    libraries: googleLibraries,
  });

  const [activities, setActivities] = useState<Activity[]>([]);
  const [loading, setLoading] = useState(false);

  // view mode: การ์ด / ตาราง + ค้นหา กรองสถานะ และแบ่งหน้า
  const [view, setView] = useState<'cards' | 'table'>('cards');
  const [listSearch, setListSearch] = useState('');
  const [listStatusFilter, setListStatusFilter] = useState<'all' | 'published' | 'draft' | 'ended'>('all');
  const [listPage, setListPage] = useState(1);
  const ACTIVITIES_PER_PAGE = 12;

  // create
  const [openCreate, setOpenCreate] = useState(false);
  const [form, setForm] = useState<CreateForm>(defaultForm);
  const [saving, setSaving] = useState(false);
  const [saveAction, setSaveAction] = useState<'draft' | 'publish' | null>(null);
  const [errMsg, setErrMsg] = useState('');
  const [openPreview, setOpenPreview] = useState(false);
  const [aiCopyBusy, setAiCopyBusy] = useState(false);

  const handleAiDraftActivityCopy = async () => {
    const title = form.activityName.trim();
    const notes = form.headerTitle.trim() || form.description.replace(/<[^>]+>/g, ' ').trim();
    if (!title && !notes) {
      enqueueSnackbar('กรุณาพิมพ์ชื่อกิจกรรมก่อนให้ AI ช่วยร่างคำอธิบาย', { variant: 'warning' });
      return;
    }
    setAiCopyBusy(true);
    try {
      const res = await adminFetchJson<{ headerTitle?: string; descriptionHtml?: string; model?: string }>(
        '/api/admin/ai-assist',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            mode: 'activity_copy',
            activityName: title,
            location: [form.venueRoom, form.location].filter(Boolean).join(' · '),
            notes,
          }),
        }
      );
      if (res.descriptionHtml) updateForm('description', res.descriptionHtml as any);
      if (!form.headerTitle.trim() && res.headerTitle) updateForm('headerTitle', res.headerTitle);
      enqueueSnackbar(`AI ช่วยร่างรายละเอียดกิจกรรมแล้ว${res.model ? ` (${res.model})` : ''}`, { variant: 'success' });
    } catch (err) {
      enqueueSnackbar(err instanceof Error ? err.message : 'ไม่สามารถร่างคำอธิบายด้วย AI ได้', { variant: 'error' });
    } finally {
      setAiCopyBusy(false);
    }
  };

  // AI Image Dialog (แบนเนอร์ — แทนที่ Magnific AI เดิม)
  const [aiBannerOpen, setAiBannerOpen] = useState(false);
  const [aiBannerPrompt, setAiBannerPrompt] = useState('');

  // Auto-save draft states (ป้องกันเน็ตหลุดหรือรีเฟรชหน้าจอ)
  const createDraftKey = `qr_activity_draft_create_v1:${currentAdmin.uid || 'admin'}`;
  const [draftSavedAt, setDraftSavedAt] = useState<number | null>(null);
  const [draftRestoredAt, setDraftRestoredAt] = useState<number | null>(null);
  const editBaselineRef = useRef<CreateForm | null>(null);
  const editBaselineJsonRef = useRef<string>('');

  const serializeDraftForm = useCallback((f: CreateForm) => {
    const iso = (d: Dayjs | null | undefined) => (d && dayjs.isDayjs(d) && d.isValid() ? d.toISOString() : null);
    return {
      ...f,
      bannerFile: null,
      bannerUrl: f.bannerUrl && f.bannerUrl.startsWith('blob:') ? undefined : f.bannerUrl,
      qrDataUrl: '',
      startDateTime: iso(f.startDateTime),
      endDateTime: iso(f.endDateTime),
      sessions: (f.sessions || []).map((s) => ({
        ...s,
        startDateTime: iso(s.startDateTime),
        endDateTime: iso(s.endDateTime),
      })),
      surveyConfig: {
        ...f.surveyConfig,
        openAt: iso(f.surveyConfig?.openAt),
        closeAt: iso(f.surveyConfig?.closeAt),
      },
    };
  }, []);

  const hydrateDraftForm = useCallback((raw: any, fallback: CreateForm): CreateForm => {
    if (!raw || typeof raw !== 'object') return fallback;
    return {
      ...fallback,
      ...raw,
      bannerFile: null,
      bannerUrl: typeof raw.bannerUrl === 'string' && !raw.bannerUrl.startsWith('blob:') ? raw.bannerUrl : fallback.bannerUrl,
      startDateTime: toDayjsSafe(raw.startDateTime) ?? fallback.startDateTime,
      endDateTime: toDayjsSafe(raw.endDateTime) ?? fallback.endDateTime,
      sessions: Array.isArray(raw.sessions)
        ? raw.sessions.map((s: any) => ({
            ...s,
            startDateTime: toDayjsSafe(s.startDateTime),
            endDateTime: toDayjsSafe(s.endDateTime),
          }))
        : fallback.sessions,
      surveyConfig: raw.surveyConfig
        ? {
            ...fallback.surveyConfig,
            ...raw.surveyConfig,
            openAt: toDayjsSafe(raw.surveyConfig.openAt) ?? fallback.surveyConfig.openAt,
            closeAt: toDayjsSafe(raw.surveyConfig.closeAt) ?? fallback.surveyConfig.closeAt,
            questions: Array.isArray(raw.surveyConfig.questions) ? raw.surveyConfig.questions : fallback.surveyConfig.questions,
          }
        : fallback.surveyConfig,
    };
  }, []);

  // อัปโหลดรูปประกอบ (จาก AI Image Dialog) สำหรับแทรกใน rich description
  // เก็บใน desc-images/ ซึ่ง rules ปิด read ตรง — เสิร์ฟผ่าน /api/images (หรือ fallback Data URL เมื่อ Storage โควต้าเต็ม)
  const uploadDescriptionImage = async (file: File): Promise<string> => {
    const { blob, dataUrl } = await compressImageFile(file, {
      maxEdge: 960,
      quality: 0.72,
      mimeType: 'image/jpeg',
    });
    try {
      const path = `desc-images/${currentAdmin.department}/desc_${Date.now()}_${Math.random().toString(36).substring(2, 7)}.jpg`;
      const r = ref(storage, path);
      await uploadBytes(r, blob, {
        contentType: 'image/jpeg',
        cacheControl: 'public,max-age=31536000',
      });
      return `/api/images?path=${encodeURIComponent(path)}`;
    } catch (storageErr) {
      console.warn('[QRCodeAdminPanel] uploadDescriptionImage fallback to Data URL:', storageErr);
      return dataUrl;
    }
  };


  // edit
  const [openEdit, setOpenEdit] = useState(false);
  const [editActivityId, setEditActivityId] = useState<string | null>(null);
  const [qrDocId, setQrDocId] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [editSection, setEditSection] = useState<EditSectionId>('basics');
  const [openVersions, setOpenVersions] = useState(false);
  const [versions, setVersions] = useState<ActivityVersionMeta[]>([]);
  const [versionsLoading, setVersionsLoading] = useState(false);
  const [restoringVersionId, setRestoringVersionId] = useState<string | null>(null);
  const [comparingVersionId, setComparingVersionId] = useState<string | null>(null);
  const [compareLoading, setCompareLoading] = useState(false);
  const [compareDiffs, setCompareDiffs] = useState<ActivityVersionDiffRow[]>([]);
  const [compareMeta, setCompareMeta] = useState<ActivityVersionMeta | null>(null);

  // download menu
  const [dlMenu, setDlMenu] = useState<{ anchorEl: HTMLElement | null; activity: Activity | null }>({
    anchorEl: null,
    activity: null,
  });
  const openDownloadMenu = (e: React.MouseEvent<HTMLElement>, a: Activity) =>
    setDlMenu({ anchorEl: e.currentTarget as HTMLElement, activity: a });
  const closeDownloadMenu = () => setDlMenu({ anchorEl: null, activity: null });

  const activeCount = useMemo(() => activities.filter((a) => a.isActive).length, [activities]);

  const statusOf = (a: Activity) => {
    const now = new Date();
    if (!a.isActive) return { label: 'ฉบับร่าง', color: 'warning' as const };
    if (a.startDateTime && now < a.startDateTime) return { label: 'รอเปิด', color: 'warning' as const };
    if (a.endDateTime && now > a.endDateTime) return { label: 'สิ้นสุดแล้ว', color: 'default' as const };
    return { label: 'เผยแพร่แล้ว', color: 'success' as const };
  };

  const handleToggle = async (a: Activity) => {
    try {
      const opening = !a.isActive;
      await toggleActivityLive(a.id, opening, {
        uid: currentAdmin.uid,
        email: currentAdmin.email,
      });
      if (opening) {
        enqueueSnackbar('เปิดการใช้งานกิจกรรมแล้ว', { variant: 'success' });
      } else {
        enqueueSnackbar('ปิดการใช้งานกิจกรรมแล้ว', { variant: 'info' });
      }
    } catch {
      enqueueSnackbar('เปลี่ยนสถานะไม่สำเร็จ', { variant: 'error' });
    }
    await load();
  };

  const handleReopenEnded = async (a: Activity) => {
    try {
      const result = await reopenEndedActivity(a.id, {
        uid: currentAdmin.uid,
        email: currentAdmin.email,
      });
      enqueueSnackbar(
        result.extendedSchedule
          ? 'เปิดกิจกรรมใหม่อีกครั้งแล้ว (ขยายวันสิ้นสุด 24 ชม.) — ปรับเวลาได้ในหน้าแก้ไข'
          : 'เปิดกิจกรรมใหม่อีกครั้งแล้ว',
        { variant: 'success' }
      );
    } catch {
      enqueueSnackbar('เปิดกิจกรรมใหม่ไม่สำเร็จ', { variant: 'error' });
    }
    await load();
  };

  const load = async () => {};

  const effectiveAdminDept: AdminDepartment =
    currentAdmin.role === 'super_admin' ? 'all' : (currentAdmin.department as AdminDepartment);

  useEffect(() => {
    setLoading(true);
    const unsubscribe = subscribeActivities(
      effectiveAdminDept,
      (data) => {
        setActivities(data);
        setLoading(false);
      }
    );
    return () => unsubscribe();
  }, [effectiveAdminDept]);

  /* ---------- Create ---------- */
  const buildFreshCreateForm = (): CreateForm => {
    const ac = randomActivityCode();
    const start = defaultForm.regCodeStart || 1;
    const endDt = dayjs().add(2, 'hour').startOf('minute');
    return {
      ...defaultForm,
      activityCode: ac,
      userCode: randomUserCode(),
      startDateTime: dayjs().startOf('minute'),
      endDateTime: endDt,
      targetUrl: makeRegisterUrl(ac),
      surveyConfig: {
        ...defaultForm.surveyConfig,
        openAt: endDt,
        closeAt: endDt.add(1, 'day'),
      },
      // series counters
      regCodeNext: start,
      regCodeAssigned: 0,
    };
  };

  const handleOpenCreate = () => {
    setErrMsg('');
    const fresh = buildFreshCreateForm();
    const saved = loadLocalDraft<any>(createDraftKey);
    const hasSavedContent = Boolean(
      saved?.data &&
        (String(saved.data.activityName || '').trim() ||
          String(saved.data.description || '').trim() ||
          String(saved.data.headerTitle || '').trim() ||
          String(saved.data.location || '').trim() ||
          String(saved.data.venueRoom || '').trim() ||
          (Array.isArray(saved.data.sessions) && saved.data.sessions.length > 0) ||
          (Array.isArray(saved.data.surveyConfig?.questions) && saved.data.surveyConfig.questions.length > 0) ||
          Boolean(saved.data.surveyConfig?.externalForm?.enabled))
    );
    if (saved && hasSavedContent) {
      setForm(hydrateDraftForm(saved.data, fresh));
      setDraftRestoredAt(saved.savedAt);
      setDraftSavedAt(saved.savedAt);
    } else {
      setForm(fresh);
      setDraftRestoredAt(null);
      setDraftSavedAt(null);
    }
    setOpenCreate(true);
  };

  const resetCreateDraft = () => {
    clearLocalDraft(createDraftKey);
    setForm(buildFreshCreateForm());
    setDraftRestoredAt(null);
    setDraftSavedAt(null);
  };

  const resetEditDraft = () => {
    if (editActivityId) clearLocalDraft(`qr_activity_draft_edit_v1:${editActivityId}`);
    if (editBaselineRef.current) setForm(editBaselineRef.current);
    setDraftRestoredAt(null);
    setDraftSavedAt(null);
  };

  // บันทึกฉบับร่างลง localStorage อัตโนมัติระหว่างสร้างหรือแก้ไขกิจกรรม
  useEffect(() => {
    if (!openCreate && !openEdit) return;
    if (saving || editing) return;

    const serialized = serializeDraftForm(form);
    if (openCreate) {
      const hasInput = Boolean(
        form.activityName.trim() ||
          form.headerTitle.trim() ||
          form.description.trim() ||
          form.location.trim() ||
          (form.venueRoom || '').trim() ||
          form.sessions.length > 0 ||
          (form.surveyConfig?.questions?.length || 0) > 0 ||
          Boolean(form.surveyConfig?.externalForm?.enabled)
      );
      if (!hasInput) return;
      const timer = window.setTimeout(() => {
        const res = saveLocalDraft(createDraftKey, serialized);
        if (res) setDraftSavedAt(res.savedAt);
      }, 400);
      return () => window.clearTimeout(timer);
    }

    if (openEdit && editActivityId) {
      const key = `qr_activity_draft_edit_v1:${editActivityId}`;
      const json = JSON.stringify(serialized);
      if (json === editBaselineJsonRef.current) {
        clearLocalDraft(key);
        setDraftSavedAt(null);
        setDraftRestoredAt(null);
        return;
      }
      const timer = window.setTimeout(() => {
        const res = saveLocalDraft(key, serialized);
        if (res) setDraftSavedAt(res.savedAt);
      }, 400);
      return () => window.clearTimeout(timer);
    }
  }, [openCreate, openEdit, saving, editing, form, createDraftKey, editActivityId, serializeDraftForm]);

  // เตือนก่อนปิดแท็บหรือรีเฟรชหากมีข้อมูลที่กำลังกรอกค้างอยู่
  useEffect(() => {
    if ((!openCreate && !openEdit) || !draftSavedAt) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [openCreate, openEdit, draftSavedAt]);

  const handleCloseCreate = () => {
    if (!saving) setOpenCreate(false);
  };

  // ฉบับร่างเก่าที่บันทึกไว้ก่อนมีตัวเลือกนี้อาจไม่มี geoGuard → ใช้ค่าเริ่มต้น
  const geoGuardForm = normalizeGeoGuard(form.geoGuard);
  const updateForm = <K extends keyof CreateForm>(key: K, value: CreateForm[K]) => {
    setForm((prev) => {
      const next = { ...prev, [key]: value };

      if (key === 'activityCode') {
        const code = String(value || '').toUpperCase();
        next.targetUrl = code ? makeRegisterUrl(code) : '';
      }

      // sync regCodeNext if start changes (only when 아직ไม่แจก)
      if (key === 'regCodeStart') {
        const start = Math.max(1, Number(value || 1));
        if ((prev.regCodeAssigned || 0) <= 0) next.regCodeNext = start;
      }

      return next;
    });
  };

  const useCurrentLocation = () => {
    if (!('geolocation' in navigator)) {
      setErrMsg('อุปกรณ์ไม่รองรับการระบุตำแหน่ง');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = pos.coords.latitude;
        const lng = pos.coords.longitude;
        updateForm('latitude', lat as any);
        updateForm('longitude', lng as any);
        setErrMsg('');
        void reverseGeocodeToPlaceName(lat, lng);
      },
      () => setErrMsg('ไม่สามารถอ่านตำแหน่งได้ กรุณาลองใหม่'),
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
    );
  };

  const reverseGeocodeToPlaceName = async (lat: number, lng: number) => {
    const serverName = await reverseGeocodePlace(lat, lng);
    if (serverName) {
      updateForm('location', serverName as any);
      return;
    }
    if (!isGoogleMapsLoaded || !(window as any).google?.maps?.Geocoder) return;
    try {
      const geocoder = new window.google.maps.Geocoder();
      geocoder.geocode({ location: { lat, lng }, language: 'th' }, (results, status) => {
        if (status !== window.google.maps.GeocoderStatus.OK || !results?.[0]) return;
        const label = pickNameFromGeocodeResult(results[0]);
        if (label) updateForm('location', label as any);
      });
    } catch {
      /* ignore */
    }
  };

  const uploadBannerIfNeeded = async (dept: string, code: string, file?: File | null) => {
    if (!file) return form.bannerUrl;
    const { blob, dataUrl } = await compressImageFile(file, {
      maxEdge: 1200,
      quality: 0.75,
      mimeType: 'image/jpeg',
    });
    try {
      const path = `banners/${dept}/${code}_${Date.now()}.jpg`;
      const r = ref(storage, path);
      await uploadBytes(r, blob, {
        contentType: 'image/jpeg',
        cacheControl: 'public,max-age=31536000',
      });
      return await getDownloadURL(r);
    } catch (storageErr) {
      console.warn('[QRCodeAdminPanel] uploadBannerIfNeeded fallback to Data URL:', storageErr);
      return dataUrl;
    }
  };

  const deleteBannerIfOwned = async (url?: string | null) => {
    try {
      const path = pathFromStorageUrl(url);
      if (!path) return;
      await deleteObject(ref(storage, path));
    } catch {}
  };

  const handleCreateSubmit = async (mode: 'draft' | 'publish') => {
    try {
      setErrMsg('');
      if (!form.activityName.trim()) return setErrMsg('กรุณากรอกชื่อกิจกรรม');
      if (!form.activityCode.trim()) return setErrMsg('กรุณากรอกรหัสกิจกรรม');

      const code = form.activityCode.trim().toUpperCase();
      const willPublish = mode === 'publish';

      const lat = typeof form.latitude === 'number' ? form.latitude : undefined;
      const lng = typeof form.longitude === 'number' ? form.longitude : undefined;
      const radius = clamp(Number(form.checkInRadius || 0) || 100, 10, 2000);
      const max = typeof form.maxParticipants === 'number' ? clamp(form.maxParticipants, 0, 1_000_000) : 0;

      // banner
      let bannerUrl: string | undefined;
      let bannerColor: string | undefined;
      if (form.bannerMode === 'image') {
        bannerUrl = await uploadBannerIfNeeded(currentAdmin.department, code, form.bannerFile || null);
      } else if (form.bannerMode === 'color' || form.bannerMode === 'none') {
        bannerColor = (form.bannerColor || '').trim() || undefined;
      }

      // reg code series
      const regEnabled = !!form.regCodeEnabled;
      const regPrefix = String(form.regCodePrefix || '').toUpperCase().trim();
      const regDigits = clamp(Number(form.regCodeDigits || 2), 1, 6);
      const regStart = Math.max(1, Number(form.regCodeStart || 1));
      const regTotal = clamp(Number(form.regCodeTotal || 0), 0, 1_000_000);
      const shouldSaveReg = regEnabled && regPrefix && isValidPrefix(regPrefix) && regTotal > 0;
      if (regEnabled && !shouldSaveReg) {
        return setErrMsg('ตั้งค่ารหัสลงทะเบียนไม่ถูกต้อง (Prefix ต้องเป็น A-Z 1-6 ตัว และจำนวนรวมต้องมากกว่า 0)');
      }

      // Check for overlapping sessions
      // กิจกรรมย่อยเวลาซ้อนกันได้: แต่ละกิจกรรมย่อยมี QR แยก (จอ QR → เลือกกิจกรรมย่อย) ระบบเช็กอินตาม QR ที่สแกน

      const userCode = (form.userCode || '').trim();
      const targetUrl = makeRegisterUrl(code);

      // QR ใช้ short URL เสมอ (กันข้อมูลเยอะเกิน)
      const qrDataUrl = await generateQrPng(makeShortUrl(code), 600);

      setSaving(true);
      setSaveAction(mode);

      // เผยแพร่: ขยายเวลาถ้าหมดอายุแล้ว / บันทึกฉบับร่าง: ไม่บังคับเปิดใช้งาน
      let createStart = form.startDateTime;
      let createEnd = form.endDateTime;
      let createSessions = form.sessions.map((s) => ({ ...s }));
      if (willPublish) {
        const now = dayjs();
        const extendTo = now.add(24, 'hour').startOf('minute');
        if (createEnd && createEnd.isBefore(now)) {
          createEnd = extendTo;
          if (!createStart || createStart.isAfter(extendTo)) createStart = now.startOf('minute');
        }
        if (createSessions.length > 0) {
          const anyOpen = createSessions.some((s) => s.endDateTime && !s.endDateTime.isBefore(now));
          if (!anyOpen) {
            let lastIdx = 0;
            let lastEnd = -Infinity;
            createSessions.forEach((s, i) => {
              const endMs = s.endDateTime?.valueOf() ?? -Infinity;
              if (endMs >= lastEnd) {
                lastEnd = endMs;
                lastIdx = i;
              }
            });
            const last = createSessions[lastIdx];
            createSessions[lastIdx] = {
              ...last,
              startDateTime:
                !last.startDateTime || last.startDateTime.isAfter(extendTo)
                  ? now.startOf('minute')
                  : last.startDateTime,
              endDateTime: extendTo,
            };
            if (!createEnd || createEnd.isBefore(extendTo)) createEnd = extendTo;
          }
        }
      }

      const qrPayload = clean({
        activityCode: code,
        activityName: form.activityName,
        headerTitle: form.headerTitle,
        description: form.description,
        bannerUrl,
        bannerColor,
        bannerTintColor: form.bannerTintColor,
        bannerTintOpacity: form.bannerTintOpacity,
        location: form.location,
        venueRoom: form.venueRoom || '',
        latitude: lat,
        longitude: lng,
        checkInRadius: radius,
        geoGuard: normalizeGeoGuard(form.geoGuard),
        startDateTime: createStart?.toDate(),
        endDateTime: createEnd?.toDate(),
        isActive: willPublish,
        scanEnabled: form.scanEnabled,
        requiresUniversityLogin: form.requiresUniversityLogin,
        singleUserMode: form.singleUserMode,
        maxParticipants: max,
        currentParticipants: 0,
        userCode: userCode || undefined,
        qrUrl: qrDataUrl,
        targetUrl,
        department: currentAdmin.department,

        // ✅ Registration Code Series fields
        registrationCodeEnabled: shouldSaveReg ? true : false,
        registrationCodePrefix: shouldSaveReg ? regPrefix : undefined,
        registrationCodeDigits: shouldSaveReg ? regDigits : undefined,
        registrationCodeStart: shouldSaveReg ? regStart : undefined,
        registrationCodeTotal: shouldSaveReg ? regTotal : undefined,
        registrationCodeNext: shouldSaveReg ? regStart : undefined,
        registrationCodeAssigned: shouldSaveReg ? 0 : undefined,

        dynamicQREnabled: form.dynamicQREnabled,
        onsiteRegistrationPoint: form.onsiteRegistrationPoint.trim() || undefined,
        accessRules: normalizeActivityAccessRules(form.accessRules),

        sessions: createSessions.map(s => ({
          ...s,
          startDateTime: s.startDateTime?.toDate()?.toISOString() || null,
          endDateTime: s.endDateTime?.toDate()?.toISOString() || null,
          files: s.files || [],
        })),
        surveyConfig: serializeSurveyConfig(form.surveyConfig),
        files: form.files || [],
      });
      await createActivity(qrPayload as any);

      setForm((p) => ({
        ...p,
        targetUrl,
        qrDataUrl,
        bannerUrl,
        bannerColor,
        isActive: willPublish,
        startDateTime: createStart,
        endDateTime: createEnd,
        sessions: createSessions,
        regCodeNext: shouldSaveReg ? regStart : p.regCodeNext,
        regCodeAssigned: shouldSaveReg ? 0 : p.regCodeAssigned,
      }));

      clearLocalDraft(createDraftKey);
      setDraftSavedAt(null);
      setDraftRestoredAt(null);
      enqueueSnackbar(
        willPublish ? 'เผยแพร่กิจกรรมสำเร็จ' : 'บันทึกฉบับร่างสำเร็จ',
        { variant: 'success' }
      );
      setOpenCreate(false);
      await load();
    } catch (e: any) {
      setErrMsg(e?.message || 'เกิดข้อผิดพลาดในการบันทึก');
    } finally {
      setSaving(false);
      setSaveAction(null);
    }
  };

  /* ---------- Edit ---------- */
  const openEditDialog = async (a: Activity) => {
    try {
      setErrMsg('');
      setEditSection('basics');
      setEditActivityId(a.id);
      setQrDocId(null);

      // โหลดข้อมูลล่าสุดจาก Neon DB
      let qr: any = a;
      let qrId: string | null = a.id;
      try {
        const res = await adminFetchJson<{ activity?: Record<string, any> }>(
          `/api/admin/activities/${encodeURIComponent(a.id)}`
        );
        if (res.activity) {
          qr = res.activity;
          qrId = String(res.activity.id || a.id);
        }
      } catch {
        /* fallback to list item */
      }
      setQrDocId(qrId);

      const regEnabled = Boolean(qr?.registrationCodeEnabled);
      const regPrefix = String(qr?.registrationCodePrefix || 'CS').toUpperCase();
      const regDigits = typeof qr?.registrationCodeDigits === 'number' ? qr.registrationCodeDigits : 2;
      const regStart = typeof qr?.registrationCodeStart === 'number' ? qr.registrationCodeStart : 1;
      const regTotal = typeof qr?.registrationCodeTotal === 'number' ? qr.registrationCodeTotal : 0;
      const regNext = typeof qr?.registrationCodeNext === 'number' ? qr.registrationCodeNext : regStart;
      const regAssigned = typeof qr?.registrationCodeAssigned === 'number' ? qr.registrationCodeAssigned : 0;

      const serverForm: CreateForm = {
        activityName: a.activityName || qr?.activityName || '',
        activityCode: a.activityCode || '',
        headerTitle: qr?.headerTitle || '',
        description: a.description || qr?.description || '',
        location: a.location || qr?.location || '',
        venueRoom: (qr ? (qr as any).venueRoom : (a as { venueRoom?: string }).venueRoom) || '',
        latitude: qr?.latitude,
        longitude: qr?.longitude,
        checkInRadius: a.checkInRadius ?? qr?.checkInRadius ?? 100,
        geoGuard: normalizeGeoGuard((a as { geoGuard?: unknown }).geoGuard),
        startDateTime: a.startDateTime
          ? dayjs(a.startDateTime)
          : qr?.startDateTime
          ? dayjs(qr.startDateTime.toDate?.() ?? qr.startDateTime)
          : dayjs(),
        endDateTime: a.endDateTime
          ? dayjs(a.endDateTime)
          : qr?.endDateTime
          ? dayjs(qr.endDateTime.toDate?.() ?? qr.endDateTime)
          : dayjs().add(2, 'hour'),
        isActive: a.isActive ?? true,
        scanEnabled: qr?.scanEnabled !== false,
        requiresUniversityLogin: qr?.requiresUniversityLogin ?? true,
        singleUserMode: qr?.singleUserMode ?? false,
        maxParticipants: a.maxParticipants || qr?.maxParticipants || undefined,
        targetUrl: makeRegisterUrl(a.activityCode),
        qrDataUrl: a.qrUrl || qr?.qrUrl || '',
        userCode: (a as any).userCode || qr?.userCode || '',
        bannerMode: qr?.bannerUrl ? 'image' : qr?.bannerColor ? 'color' : 'none',
        bannerUrl: a.bannerUrl || qr?.bannerUrl || undefined,
        bannerFile: null,
        bannerColor: qr?.bannerColor || '#0ea5e9',
        bannerTintColor: qr?.bannerTintColor || '#0ea5e9',
        bannerTintOpacity: typeof qr?.bannerTintOpacity === 'number' ? qr.bannerTintOpacity : 0.42,

        // ✅ registration code series
        regCodeEnabled: regEnabled,
        regCodePrefix: regPrefix,
        regCodeDigits: regDigits,
        regCodeStart: regStart,
        regCodeTotal: regTotal,
        regCodeNext: regNext,
        regCodeAssigned: regAssigned,
        
        dynamicQREnabled: a.dynamicQREnabled ?? qr?.dynamicQREnabled ?? false,
        onsiteRegistrationPoint:
          (a as any).onsiteRegistrationPoint ||
          (qr as any)?.onsiteRegistrationPoint ||
          '',
        accessRules: normalizeActivityAccessRules((a as any).accessRules ?? (qr as any)?.accessRules),

        sessions: a.sessions?.map(s => ({
          ...s,
          startDateTime: toDayjsSafe(s.startDateTime),
          endDateTime: toDayjsSafe(s.endDateTime),
        })) || qr?.sessions?.map((s: any) => ({
          ...s,
          startDateTime: toDayjsSafe(s.startDateTime),
          endDateTime: toDayjsSafe(s.endDateTime),
        })) || [],
        
        surveyConfig: (() => {
          const raw = (a.surveyConfig ?? qr?.surveyConfig ?? { enabled: false, questions: [] }) as any;
          const endFallback = a.endDateTime
            ? dayjs(a.endDateTime)
            : qr?.endDateTime
              ? dayjs(qr.endDateTime.toDate?.() ?? qr.endDateTime)
              : dayjs();
          let openAt = toDayjsSafe(raw.openAt);
          let closeAt = toDayjsSafe(raw.closeAt);
          // กิจกรรมเก่าที่ยังใช้ surveyOpenMinutes
          if (!openAt && !closeAt && raw.surveyOpenMinutes != null) {
            openAt = endFallback;
            closeAt = endFallback.add(Math.max(1, Number(raw.surveyOpenMinutes) || 1440), 'minute');
          }
          if (!openAt) openAt = endFallback;
          if (!closeAt) closeAt = endFallback.add(1, 'day');
          return {
            enabled: !!raw.enabled,
            title: raw.title || '',
            description: raw.description || '',
            bannerUrl: raw.bannerUrl || undefined,
            privacyNote: raw.privacyNote || undefined,
            sections: Array.isArray(raw.sections) ? raw.sections : undefined,
            openAt,
            closeAt,
            sessionEligibility: raw.sessionEligibility || 'any',
            requiredSessionIds: raw.requiredSessionIds || [],
            questions: raw.questions || [],
            forceOpenUntil: raw.forceOpenUntil,
            userForceOpenUntil: raw.userForceOpenUntil,
            externalForm: raw.externalForm || undefined,
          };
        })(),
        files: a.files || qr?.files || [],
      };

      editBaselineRef.current = serverForm;
      editBaselineJsonRef.current = JSON.stringify(serializeDraftForm(serverForm));
      const editSaved = loadLocalDraft<any>(`qr_activity_draft_edit_v1:${a.id}`);
      if (editSaved?.data && JSON.stringify(editSaved.data) !== editBaselineJsonRef.current) {
        setForm(hydrateDraftForm(editSaved.data, serverForm));
        setDraftRestoredAt(editSaved.savedAt);
        setDraftSavedAt(editSaved.savedAt);
      } else {
        setForm(serverForm);
        setDraftRestoredAt(null);
        setDraftSavedAt(null);
      }

      setOpenEdit(true);
    } catch (e: any) {
      setErrMsg(e?.message || 'ไม่สามารถเปิดหน้าต่างแก้ไขได้');
    }
  };

  const handleCloseEdit = () => {
    if (!editing) {
      setOpenEdit(false);
      closeCompareView();
      setOpenVersions(false);
    }
  };

  const openVersionsDialog = async () => {
    if (!qrDocId) {
      enqueueSnackbar('ยังไม่มีเอกสารกิจกรรมสำหรับดูประวัติเวอร์ชัน', { variant: 'warning' });
      return;
    }
    setOpenVersions(true);
    setComparingVersionId(null);
    setCompareDiffs([]);
    setCompareMeta(null);
    setVersionsLoading(true);
    try {
      const list = await listActivityVersions(qrDocId);
      setVersions(list);
    } catch (e: any) {
      enqueueSnackbar(e?.message || 'โหลดประวัติเวอร์ชันไม่สำเร็จ', { variant: 'error' });
      setVersions([]);
    } finally {
      setVersionsLoading(false);
    }
  };

  const handleCompareVersion = async (v: ActivityVersionMeta) => {
    if (!qrDocId) return;
    setComparingVersionId(v.id);
    setCompareMeta(v);
    setCompareLoading(true);
    setCompareDiffs([]);
    try {
      const result = await compareActivityVersionWithCurrent(qrDocId, v.id);
      setCompareDiffs(result.diffs);
    } catch (e: any) {
      enqueueSnackbar(e?.message || 'เปรียบเทียบเวอร์ชันไม่สำเร็จ', { variant: 'error' });
      setComparingVersionId(null);
      setCompareMeta(null);
    } finally {
      setCompareLoading(false);
    }
  };

  const closeCompareView = () => {
    setComparingVersionId(null);
    setCompareDiffs([]);
    setCompareMeta(null);
    setCompareLoading(false);
  };

  const handleRestoreVersion = async (versionId: string) => {
    if (!qrDocId) return;
    const ok = await confirm({
      title: 'ยืนยันย้อนเวอร์ชัน',
      description: 'ระบบจะบันทึกสถานะปัจจุบันเป็นเวอร์ชันใหม่ก่อน แล้วคืนค่าจากเวอร์ชันที่เลือก (จำนวนผู้สมัคร/รหัสที่แจกแล้วจะไม่ถูกย้อน)',
      confirmText: 'ย้อนเวอร์ชัน',
      cancelText: 'ยกเลิก',
    });
    if (!ok) return;

    setRestoringVersionId(versionId);
    try {
      await restoreActivityVersion(qrDocId, versionId, {
        uid: currentAdmin.uid,
        email: currentAdmin.email,
      });
      enqueueSnackbar('ย้อนเวอร์ชันสำเร็จ', { variant: 'success' });
      closeCompareView();
      setOpenVersions(false);
      await openEditDialog({
        id: editActivityId || qrDocId,
        activityCode: form.activityCode,
        activityName: form.activityName,
        department: currentAdmin.department,
        isActive: form.isActive,
      } as Activity);
    } catch (e: any) {
      enqueueSnackbar(e?.message || 'ย้อนเวอร์ชันไม่สำเร็จ', { variant: 'error' });
    } finally {
      setRestoringVersionId(null);
    }
  };

  const handleEditSubmit = async (mode: 'draft' | 'publish') => {
    if (!editActivityId) return;
    try {
      setEditing(true);
      setSaveAction(mode);
      setErrMsg('');

      const willPublish = mode === 'publish';
      const code = form.activityCode.trim().toUpperCase();
      const radius = clamp(Number(form.checkInRadius || 0) || 100, 10, 2000);
      const max = typeof form.maxParticipants === 'number' ? clamp(form.maxParticipants, 0, 1_000_000) : 0;
      const lat = typeof form.latitude === 'number' ? form.latitude : undefined;
      const lng = typeof form.longitude === 'number' ? form.longitude : undefined;

      let newBannerUrl = form.bannerUrl;
      let bannerColor: string | undefined =
        form.bannerMode === 'color' || form.bannerMode === 'none'
          ? (form.bannerColor || '').trim() || undefined
          : undefined;

      if (form.bannerMode === 'image' && form.bannerFile) {
        if (form.bannerUrl) await deleteBannerIfOwned(form.bannerUrl);
        newBannerUrl = await uploadBannerIfNeeded(currentAdmin.department, code, form.bannerFile);
      }
      if (form.bannerMode !== 'image') {
        if (form.bannerUrl) await deleteBannerIfOwned(form.bannerUrl);
        newBannerUrl = undefined;
      }

      // reg series
      const regEnabled = !!form.regCodeEnabled;
      const regPrefix = String(form.regCodePrefix || '').toUpperCase().trim();
      const regDigits = clamp(Number(form.regCodeDigits || 2), 1, 6);
      const regStart = Math.max(1, Number(form.regCodeStart || 1));
      const regTotal = clamp(Number(form.regCodeTotal || 0), 0, 1_000_000);
      const shouldSaveReg = regEnabled && regPrefix && isValidPrefix(regPrefix) && regTotal > 0;
      if (regEnabled && !shouldSaveReg) {
        setEditing(false);
        return setErrMsg('ตั้งค่ารหัสลงทะเบียนไม่ถูกต้อง (Prefix ต้องเป็น A-Z 1-6 ตัว และจำนวนรวมต้องมากกว่า 0)');
      }

      // preserve counters (ไม่รีเซ็ตอัตโนมัติ)
      const regNext = Math.max(regStart, Number(form.regCodeNext || regStart));
      const regAssigned = Math.max(0, Number(form.regCodeAssigned || 0));

      // Check for overlapping sessions
      // กิจกรรมย่อยเวลาซ้อนกันได้: แต่ละกิจกรรมย่อยมี QR แยก (จอ QR → เลือกกิจกรรมย่อย) ระบบเช็กอินตาม QR ที่สแกน

      // เผยแพร่แต่เวลาหมดแล้ว → ขยายอัตโนมัติ 24 ชม. / บันทึกฉบับร่างไม่บังคับขยาย
      const now = dayjs();
      const extendTo = now.add(24, 'hour').startOf('minute');
      let saveStart = form.startDateTime;
      let saveEnd = form.endDateTime;
      let saveSessions = form.sessions.map((s) => ({ ...s }));
      let autoExtended = false;

      if (willPublish) {
        if (saveEnd && saveEnd.isBefore(now)) {
          saveEnd = extendTo;
          if (!saveStart || saveStart.isAfter(extendTo)) saveStart = now.startOf('minute');
          autoExtended = true;
        }

        if (saveSessions.length > 0) {
          const anySessionOpen = saveSessions.some(
            (s) => s.endDateTime && !s.endDateTime.isBefore(now)
          );
          if (!anySessionOpen) {
            let lastIdx = 0;
            let lastEnd = -Infinity;
            saveSessions.forEach((s, i) => {
              const endMs = s.endDateTime?.valueOf() ?? -Infinity;
              if (endMs >= lastEnd) {
                lastEnd = endMs;
                lastIdx = i;
              }
            });
            const last = saveSessions[lastIdx];
            saveSessions[lastIdx] = {
              ...last,
              startDateTime:
                !last.startDateTime || last.startDateTime.isAfter(extendTo)
                  ? now.startOf('minute')
                  : last.startDateTime,
              endDateTime: extendTo,
            };
            if (!saveEnd || saveEnd.isBefore(extendTo)) saveEnd = extendTo;
            autoExtended = true;
          }
        }
      }

      if (autoExtended) {
        setForm((prev) => ({
          ...prev,
          startDateTime: saveStart,
          endDateTime: saveEnd,
          sessions: saveSessions,
        }));
        enqueueSnackbar(
          'ขยายวันสิ้นสุด/รอบกิจกรรมอัตโนมัติ 24 ชม. เพื่อเผยแพร่ได้ — ปรับเวลาได้ในหมวดเวลา/รอบ',
          { variant: 'info' }
        );
      }

      const targetId = qrDocId || editActivityId;
      if (targetId) {
        const updates: Record<string, any> = clean({
          activityName: form.activityName,
          headerTitle: form.headerTitle,
          location: form.location,
          venueRoom: form.venueRoom || '',
          latitude: lat,
          longitude: lng,
          checkInRadius: radius,
          geoGuard: normalizeGeoGuard(form.geoGuard),
          startDateTime: saveStart?.toDate()?.toISOString() ?? null,
          endDateTime: saveEnd?.toDate()?.toISOString() ?? null,
          isActive: willPublish,
          scanEnabled: form.scanEnabled,
          requiresUniversityLogin: form.requiresUniversityLogin,
          singleUserMode: form.singleUserMode,
          maxParticipants: max || 0,
          userCode: form.userCode?.trim() || '',
          bannerUrl: newBannerUrl || null,
          bannerColor: bannerColor || null,
          bannerTintColor: form.bannerTintColor || null,
          bannerTintOpacity: form.bannerTintOpacity,

          registrationCodeEnabled: shouldSaveReg ? true : false,
          registrationCodePrefix: shouldSaveReg ? regPrefix : null,
          registrationCodeDigits: shouldSaveReg ? regDigits : null,
          registrationCodeStart: shouldSaveReg ? regStart : null,
          registrationCodeTotal: shouldSaveReg ? regTotal : null,
          registrationCodeNext: shouldSaveReg ? regNext : null,
          registrationCodeAssigned: shouldSaveReg ? regAssigned : null,

          dynamicQREnabled: form.dynamicQREnabled,
          onsiteRegistrationPoint: form.onsiteRegistrationPoint.trim(),
          accessRules: normalizeActivityAccessRules(form.accessRules),

          sessions: saveSessions.map((s) => ({
            ...s,
            startDateTime: s.startDateTime?.toDate()?.toISOString() || null,
            endDateTime: s.endDateTime?.toDate()?.toISOString() || null,
            files: s.files || [],
          })),
          surveyConfig: serializeSurveyConfig(form.surveyConfig),
          files: form.files || [],
          description: (form.description ?? '').trim(),
          _archiveVersion: {
            mode: willPublish ? 'publish' : 'draft',
            label: form.activityName || form.activityCode,
          },
        });
        // คงฟิลด์สถานที่ไว้เสมอ (แม้ลบเป็นค่าว่าง) เพื่อให้ล้างค่าเดิมออกจากฐานข้อมูลได้จริง
        updates.location = (form.location || '').trim();
        updates.venueRoom = (form.venueRoom || '').trim();

        await adminFetchJson(`/api/admin/activities/${encodeURIComponent(targetId)}`, {
          method: 'PATCH',
          body: JSON.stringify(updates),
        });
        notifyActivitiesChanged();
      }

      if (editActivityId) clearLocalDraft(`qr_activity_draft_edit_v1:${editActivityId}`);
      setDraftSavedAt(null);
      setDraftRestoredAt(null);
      enqueueSnackbar(
        willPublish ? 'เผยแพร่กิจกรรมสำเร็จ' : 'บันทึกฉบับร่างสำเร็จ',
        { variant: 'success' }
      );
      setOpenEdit(false);
      await load();
    } catch (e: any) {
      setErrMsg(e?.message || 'เกิดข้อผิดพลาดในการบันทึกการแก้ไข');
    } finally {
      setEditing(false);
      setSaveAction(null);
    }
  };

  const handleDeleteActivity = async (a: Activity) => {
    const confirmed = await confirm({
      title: 'ยืนยันลบกิจกรรม',
      description: (
        <>
          ต้องการลบกิจกรรม <b>&quot;{a.activityName}&quot;</b> และ QR ที่เกี่ยวข้องหรือไม่?
          <br /><br />
          การลบนี้ไม่สามารถย้อนกลับได้
        </>
      ),
      confirmText: 'ลบกิจกรรม',
      cancelText: 'ยกเลิก',
      variant: 'destructive',
    });
    if (!confirmed) return;
    try {
      try {
        if (a.bannerUrl) await deleteBannerIfOwned(a.bannerUrl);
      } catch {}
      await deleteActivity(a.id);
      enqueueSnackbar('ลบกิจกรรมสำเร็จ', { variant: 'success' });
    } catch (e: any) {
      enqueueSnackbar(e?.message || 'ลบ/ปิดกิจกรรมไม่สำเร็จ', { variant: 'error' });
    }
  };

  /* ---------- QR / Poster download ---------- */
  const handleDownloadQr = async (size: number) => {
    try {
      if (!dlMenu.activity) return;
      const a = dlMenu.activity;
      const dataUrl = await generateQrPng(makeShortUrl(a.activityCode), size);
      const filename = `QR_${a.activityCode}_${size}.png`;
      downloadDataUrl(dataUrl, filename);
    } finally {
      closeDownloadMenu();
    }
  };

  const handleDownloadPoster = async (variant: PosterVariant) => {
    try {
      if (!dlMenu.activity) return;
      const a = dlMenu.activity;
      const canvas = await buildActivityPosterCanvas(
        {
          activityCode: a.activityCode,
          activityName: a.activityName,
          department: a.department,
          startDateTime: a.startDateTime,
          endDateTime: a.endDateTime,
          location: a.location,
          venueRoom: a.venueRoom,
          bannerUrl: a.bannerUrl,
          bannerColor: a.bannerColor,
          bannerTintColor: a.bannerTintColor,
          bannerTintOpacity: a.bannerTintOpacity,
        },
        { shortUrl: makeShortUrl(a.activityCode), variant }
      );
      downloadCanvasPng(canvas, `POSTER_${a.activityCode}_${variant}.png`);
    } finally {
      closeDownloadMenu();
    }
  };

  const MainActivityFilesSection = () => {
    return (
      <div className="col-span-12">
        <Separator className="my-2" />
        <FileConfigSection
          title="เอกสาร/ไฟล์แนบ/ข้อความ สำหรับกิจกรรมหลัก"
          files={form.files || []}
          onChange={(newFiles) => updateForm('files', newFiles as any)}
          activityCode={form.activityCode}
          department={currentAdmin.department}
        />
      </div>
    );
  };

  const SessionsSection = () => {
    return (
      <div className="col-span-12">
        <Separator className="my-2" />
        <p className="mb-1 text-sm font-medium">
          กิจกรรมย่อย / รอบกิจกรรม (Sessions)
        </p>
        <p className="mb-3 text-xs leading-relaxed text-muted-foreground">
          แต่ละกิจกรรมย่อยมี QR แยกของตัวเอง: เปิดจอ QR ของกิจกรรม แล้วเลือกกิจกรรมย่อยที่มุมบนซ้าย สแกนแล้วเช็กอินกิจกรรมย่อยนั้นโดยตรง
          (ถ้าเปิด QR เปลี่ยนรหัส QR ของกิจกรรมย่อยหนึ่งใช้กับกิจกรรมย่อยอื่นไม่ได้) — ตั้งเวลาซ้อนกันได้ เช่น หลายฐานพร้อมกัน
        </p>
        <div className="flex flex-col gap-4">
          {form.sessions.map((s, i) => (
            <Card key={s.id} className="border-border">
              <CardContent className="py-3 px-4">
                <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-end">
                  <div className="md:col-span-4 flex flex-col gap-1.5">
                    <Label className="text-xs">ชื่อกิจกรรมย่อย</Label>
                    <Input
                      value={s.name}
                      onChange={(e) => {
                        const newSessions = [...form.sessions];
                        newSessions[i].name = e.target.value;
                        updateForm('sessions', newSessions as any);
                      }}
                    />
                  </div>
                  <div className="md:col-span-3">
                    <DayjsDateTimeInput
                      placeholder="เริ่ม"
                      className="h-10"
                      value={s.startDateTime}
                      onChange={(val) => {
                        const newSessions = [...form.sessions];
                        newSessions[i].startDateTime = val;
                        updateForm('sessions', newSessions as any);
                      }}
                    />
                  </div>
                  <div className="md:col-span-3">
                    <DayjsDateTimeInput
                      placeholder="สิ้นสุด"
                      className="h-10"
                      value={s.endDateTime}
                      onChange={(val) => {
                        const newSessions = [...form.sessions];
                        newSessions[i].endDateTime = val;
                        updateForm('sessions', newSessions as any);
                      }}
                    />
                  </div>
                  <div className="md:col-span-2 flex justify-end">
                    <Button
                      size="icon"
                      variant="ghost"
                      className="text-destructive"
                      onClick={() => {
                        const newSessions = form.sessions.filter((_, idx) => idx !== i);
                        updateForm('sessions', newSessions as any);
                      }}
                    >
                      <DeleteIcon className="h-4 w-4" />
                    </Button>
                  </div>
                  <div className="md:col-span-12">
                    <FileConfigSection
                      title="เอกสาร/ไฟล์แนบสำหรับกิจกรรมย่อยนี้"
                      files={s.files || []}
                      onChange={(newFiles) => {
                        const newSessions = [...form.sessions];
                        newSessions[i].files = newFiles;
                        updateForm('sessions', newSessions as any);
                      }}
                      activityCode={form.activityCode}
                      department={currentAdmin.department}
                    />
                  </div>
                </div>
              </CardContent>
            </Card>
          ))}
          <Button
            variant="outline"
            className="gap-2 self-start"
            onClick={() => {
              updateForm('sessions', [
                ...form.sessions,
                { id: Date.now().toString(), name: '', startDateTime: null, endDateTime: null }
              ] as any);
            }}
          >
            <AddIcon className="h-4 w-4" /> เพิ่มรอบกิจกรรมย่อย
          </Button>
        </div>
      </div>
    );
  };

  const SurveyConfigSection = () => {
    return (
      <div className="col-span-12">
        <Separator className="my-2" />
        <div className="flex flex-row items-center justify-between mb-2">
          <p className="text-sm font-medium">แบบประเมินเมื่อสิ้นสุดกิจกรรม (Survey)</p>
          <label className="flex items-center gap-2 cursor-pointer">
            <Switch
              checked={form.surveyConfig.enabled}
              onCheckedChange={(checked) => {
                const enabled = checked;
                const openAt = form.surveyConfig.openAt || form.endDateTime || dayjs();
                const closeAt =
                  form.surveyConfig.closeAt ||
                  (openAt ? openAt.add(1, 'day') : dayjs().add(1, 'day'));
                updateForm('surveyConfig', {
                  ...form.surveyConfig,
                  enabled,
                  openAt,
                  closeAt,
                } as any);
              }}
            />
            <span className="text-sm">เปิดใช้งาน</span>
          </label>
        </div>

        {form.surveyConfig.enabled && (
          <div className="flex flex-col gap-4">
            {/* วันเวลาเปิด–ปิดแบบประเมิน */}
            <p className="text-sm font-semibold">
              ช่วงเวลาเปิด–ปิดแบบประเมิน
            </p>
            <span className="block -mt-3 text-xs text-muted-foreground">
              กำหนดวันและเวลาที่ผู้ใช้สามารถเข้าทำแบบประเมินได้โดยตรง
            </span>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1">
                <Label className="text-xs text-muted-foreground">วันเวลาที่เปิด</Label>
                <DayjsDateTimeInput
                  placeholder="วันเวลาที่เปิด"
                  className="h-11"
                  value={form.surveyConfig.openAt}
                  onChange={(value) =>
                    updateForm('surveyConfig', { ...form.surveyConfig, openAt: value } as any)
                  }
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs text-muted-foreground">วันเวลาที่ปิด</Label>
                <DayjsDateTimeInput
                  placeholder="วันเวลาที่ปิด"
                  className="h-11"
                  value={form.surveyConfig.closeAt}
                  onChange={(value) =>
                    updateForm('surveyConfig', { ...form.surveyConfig, closeAt: value } as any)
                  }
                />
              </div>
            </div>
            {form.surveyConfig.openAt &&
              form.surveyConfig.closeAt &&
              form.surveyConfig.closeAt.isBefore(form.surveyConfig.openAt) && (
                <Alert variant="warning">
                  <AlertDescription>เวลาปิดต้องอยู่หลังเวลาเปิด</AlertDescription>
                </Alert>
              )}
            {/* เงื่อนไขการเข้าถึงแบบประเมิน */}
            <div>
              <p className="mb-2 text-sm font-semibold">เงื่อนไขการเข้าถึงแบบประเมิน</p>
              <span className="block mb-3 text-xs text-muted-foreground">
                กำหนดว่าผู้ใช้ต้องเช็กอินกิจกรรมย่อยใดบ้าง จึงจะมีสิทธิ์ทำแบบประเมิน
              </span>
              <RadioGroup
                value={(form.surveyConfig as any).sessionEligibility || 'any'}
                onValueChange={(v) => updateForm('surveyConfig', { ...form.surveyConfig, sessionEligibility: v } as any)}
                className="gap-2"
              >
                {(['any', 'all', 'specific'] as const).map((mode) => (
                  <label key={mode} className="flex items-center gap-2 cursor-pointer text-sm">
                    <RadioGroupItem value={mode} />
                    <span>
                      {mode === 'any' ? 'เช็กอินอย่างน้อย 1 กิจกรรมย่อย (ค่าเริ่มต้น)'
                        : mode === 'all' ? 'ต้องเช็กอินครบทุกกิจกรรมย่อย'
                        : 'กำหนดเองว่าต้องเช็กอินกิจกรรมย่อยใดบ้าง'}
                    </span>
                  </label>
                ))}
              </RadioGroup>

              {/* Checkbox list เมื่อเลือก specific */}
              {(form.surveyConfig as any).sessionEligibility === 'specific' && (
                <div className="mt-3 pl-4 border-l-[3px] border-primary">
                  {form.sessions.length === 0 ? (
                    <span className="text-xs text-amber-600 dark:text-amber-400">
                      ยังไม่มีกิจกรรมย่อย กรุณาเพิ่มรอบกิจกรรมย่อยก่อน
                    </span>
                  ) : (
                    <div className="flex flex-col gap-1">
                      <span className="mb-1 text-xs text-muted-foreground">
                        เลือกกิจกรรมย่อยที่ต้องเช็กอิน (เลือกได้หลายอัน):
                      </span>
                      {form.sessions.map((s) => {
                        const rid = (form.surveyConfig as any).requiredSessionIds ?? [];
                        const checked = rid.includes(s.id);
                        return (
                          <label key={s.id} className="flex items-center gap-2 cursor-pointer text-sm">
                            <Checkbox
                              checked={checked}
                              onCheckedChange={(c) => {
                                const current: string[] = [...((form.surveyConfig as any).requiredSessionIds ?? [])];
                                const next = c
                                  ? [...current, s.id]
                                  : current.filter((id) => id !== s.id);
                                updateForm('surveyConfig', { ...form.surveyConfig, requiredSessionIds: next } as any);
                              }}
                            />
                            <span>{s.name || `รอบ ${s.id}`}</span>
                          </label>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>

            <SurveyBuilder
              value={{
                title: form.surveyConfig.title,
                description: form.surveyConfig.description,
                bannerUrl: form.surveyConfig.bannerUrl,
                privacyNote: form.surveyConfig.privacyNote,
                sections: form.surveyConfig.sections,
                questions: form.surveyConfig.questions,
                externalForm: form.surveyConfig.externalForm,
              }}
              onChange={(next) =>
                updateForm('surveyConfig', {
                  ...form.surveyConfig,
                  title: next.title,
                  description: next.description,
                  bannerUrl: next.bannerUrl,
                  privacyNote: next.privacyNote,
                  sections: next.sections,
                  questions: next.questions,
                  externalForm: next.externalForm,
                } as any)
              }
            />
          </div>
        )}
      </div>
    );
  };


  const RegistrationSeriesSection = () => {
    const enabled = !!form.regCodeEnabled;
    const invalidPrefix = enabled && !!form.regCodePrefix && !isValidPrefix(form.regCodePrefix);
    const invalidTotal = enabled && Number(form.regCodeTotal || 0) <= 0;

    const remaining =
      enabled && Number(form.regCodeTotal || 0) > 0
        ? Math.max(0, Number(form.regCodeTotal) - Number(form.regCodeAssigned || 0))
        : 0;

    return (
      <div className="col-span-12">
        <Separator className="my-2" />
        <p className="mb-2 text-sm font-medium">
          รหัสลงทะเบียน (เช่น CS01 - CS92)
        </p>

        <div className="flex flex-col gap-3">
          <label className="flex items-center gap-2 cursor-pointer text-sm">
            <Switch checked={enabled} onCheckedChange={(checked) => updateForm('regCodeEnabled', checked as any)} />
            <span>เปิดใช้รหัสลงทะเบียนแบบ Prefix + เลขรัน</span>
          </label>

          <div className="grid grid-cols-1 sm:grid-cols-12 gap-4">
            <div className="sm:col-span-4 flex flex-col gap-1.5">
              <Label className="text-xs">Prefix (ตัวอักษร)</Label>
              <div className="relative">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none">
                  <BadgeIcon className="h-4 w-4" />
                </span>
                <Input
                  className={`pl-9 ${invalidPrefix ? 'border-destructive' : ''}`}
                  value={form.regCodePrefix}
                  onChange={(e) => updateForm('regCodePrefix', e.target.value.toUpperCase() as any)}
                  disabled={!enabled}
                />
              </div>
              <p className={`text-xs ${invalidPrefix ? 'text-destructive' : 'text-muted-foreground'}`}>A-Z 1-6 ตัว เช่น CS</p>
            </div>

            <div className="sm:col-span-4 flex flex-col gap-1.5">
              <Label className="text-xs">จำนวนหลักของเลข</Label>
              <Input
                type="number"
                min={1}
                max={6}
                value={form.regCodeDigits}
                onChange={(e) => updateForm('regCodeDigits', Number(e.target.value) as any)}
                disabled={!enabled}
              />
              <p className="text-xs text-muted-foreground">เช่น 2 -&gt; 01</p>
            </div>

            <div className="sm:col-span-4 flex flex-col gap-1.5">
              <Label className="text-xs">เริ่มที่เลข</Label>
              <Input
                type="number"
                min={1}
                max={1_000_000}
                value={form.regCodeStart}
                onChange={(e) => updateForm('regCodeStart', Number(e.target.value) as any)}
                disabled={!enabled}
              />
              <p className="text-xs text-muted-foreground">เช่น 1 -&gt; CS01</p>
            </div>

            <div className="sm:col-span-6 flex flex-col gap-1.5">
              <Label className="text-xs">จำนวนรหัสทั้งหมด</Label>
              <Input
                type="number"
                min={0}
                max={1_000_000}
                className={invalidTotal ? 'border-destructive' : ''}
                value={form.regCodeTotal}
                onChange={(e) => updateForm('regCodeTotal', Number(e.target.value) as any)}
                disabled={!enabled}
              />
              <p className={`text-xs ${invalidTotal ? 'text-destructive' : 'text-muted-foreground'}`}>เช่น 92 -&gt; CS01..CS92</p>
            </div>

            <div className="sm:col-span-6">
              <Card className="h-full border-border">
                <CardContent className="p-6">
                  <p className="text-sm text-muted-foreground">
                    ช่วงรหัสที่จะเปิดให้แจก
                  </p>
                  <p className="mt-1 text-lg font-extrabold">
                    {enabled
                      ? regRangeText(form.regCodePrefix, form.regCodeStart, form.regCodeTotal, form.regCodeDigits)
                      : '-'}
                  </p>

                  <Separator className="my-2" />

                  <p className="text-sm text-muted-foreground">
                    สถานะการแจก (ระบบจะอัปเดตเมื่อมีการลงทะเบียนจริง)
                  </p>
                  <div className="mt-2 flex flex-row flex-wrap gap-2">
                    <Badge variant="secondary">{`แจกแล้ว: ${Number(form.regCodeAssigned || 0)}`}</Badge>
                    <Badge variant="secondary">{`คงเหลือ: ${remaining}`}</Badge>
                    <Badge variant="secondary">
                      {enabled && isValidPrefix(form.regCodePrefix) && Number(form.regCodeTotal || 0) > 0
                        ? `ถัดไป: ${formatRegCode(form.regCodePrefix, Number(form.regCodeNext || form.regCodeStart || 1), clamp(Number(form.regCodeDigits || 2), 1, 6))}`
                        : 'ถัดไป: -'}
                    </Badge>
                  </div>

                  <span className="block mt-2 text-xs text-muted-foreground">
                    หมายเหตุ: การแจกเลขต้องทำใน flow ลงทะเบียน (แนะนำให้ใช้ Firestore transaction เพื่อกันเลขซ้ำ)
                  </span>
                </CardContent>
              </Card>
            </div>
          </div>
        </div>
      </div>
    );
  };

  /* ===================== Render ===================== */
  return (
    <div className="space-y-4 sm:space-y-6 relative w-full min-w-0">
      <PageHeader
        title="จัดการ QR Code & กิจกรรม"
        subtitle={
          <span className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-x-2 gap-y-0.5">
            <span>สังกัด: {deptLabelOf(currentAdmin.department)}</span>
            <span className="hidden sm:inline text-muted-foreground ">|</span>
            <span className="truncate max-w-full sm:max-w-[min(420px,60vw)]" title={getBaseUrl()}>
              ฐาน: {getBaseUrl()}
            </span>
          </span>
        }
        icon={<QrCodeIcon className="h-6 w-6" />}
        actions={
          <div className="flex flex-row items-center gap-2 w-full sm:w-auto">
            <div className="inline-flex shrink-0 rounded-lg border border-border overflow-hidden">
              <button
                type="button"
                title="มุมมองการ์ด"
                onClick={() => setView('cards')}
                className={`px-3 py-2 text-sm font-medium inline-flex items-center gap-1.5 transition-colors ${
                  view === 'cards'
                    ? 'bg-primary text-white'
                    : 'bg-card text-muted-foreground hover:bg-muted/50 '
                }`}
              >
                <GridIcon className="h-4 w-4" />
                <span className="hidden sm:inline">การ์ด</span>
              </button>
              <button
                type="button"
                title="มุมมองตาราง"
                onClick={() => setView('table')}
                className={`px-3 py-2 text-sm font-medium inline-flex items-center gap-1.5 border-l border-border transition-colors ${
                  view === 'table'
                    ? 'bg-primary text-white'
                    : 'bg-card text-muted-foreground hover:bg-muted/50 '
                }`}
              >
                <TableIcon className="h-4 w-4" />
                <span className="hidden sm:inline">ตาราง</span>
              </button>
            </div>
            <Button
              className="gap-2 flex-1 sm:flex-none whitespace-nowrap"
              onClick={handleOpenCreate}
            >
              <AddIcon className="h-4 w-4" /> สร้างกิจกรรมใหม่
            </Button>
          </div>
        }
      />

      {/* Stats */}
      <div className="grid grid-cols-2 gap-3 sm:gap-4">
        <Card className="border-border rounded-2xl">
          <CardContent className="text-center py-4 sm:py-5">
            <p className="text-primary font-extrabold text-[1.75rem] sm:text-[2.125rem]">
              {activeCount}
            </p>
            <p className="text-muted-foreground text-xs sm:text-sm">
              เปิดอยู่
            </p>
          </CardContent>
        </Card>
        <Card className="border-border rounded-2xl">
          <CardContent className="text-center py-4 sm:py-5">
            <p className="text-emerald-600 dark:text-emerald-400 font-extrabold text-[1.75rem] sm:text-[2.125rem]">
              {activities.length}
            </p>
            <p className="text-muted-foreground text-xs sm:text-sm">
              ทั้งหมด
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Search, Status Filter & List */}
      {(() => {
        const q = listSearch.trim().toLowerCase();
        const nowTs = Date.now();
        const filteredActivities = activities.filter((a) => {
          if (q) {
            const hay = `${a.activityName || ''} ${a.activityCode || ''} ${(a as any).location || ''} ${(a as any).venueRoom || ''}`.toLowerCase();
            if (!hay.includes(q)) return false;
          }
          const endMs = a.endDateTime ? new Date(a.endDateTime as any).getTime() : 0;
          const isEnded = Boolean(a.isActive && endMs && endMs < nowTs);
          if (listStatusFilter === 'draft') return !a.isActive;
          if (listStatusFilter === 'ended') return isEnded;
          if (listStatusFilter === 'published') return Boolean(a.isActive && !isEnded);
          return true;
        });
        const totalActivityPages = Math.max(1, Math.ceil(filteredActivities.length / ACTIVITIES_PER_PAGE));
        const safePage = Math.min(listPage, totalActivityPages);
        const pagedActivities = filteredActivities.slice(
          (safePage - 1) * ACTIVITIES_PER_PAGE,
          safePage * ACTIVITIES_PER_PAGE
        );

        return (
      <Card className="border-border rounded-2xl overflow-hidden">
        <CardContent className="p-3 sm:p-4 md:p-6 space-y-4">
          {/* แถบค้นหา + ตัวกรองสถานะ */}
          {activities.length > 0 && (
            <div className="flex flex-col sm:flex-row sm:items-center gap-3">
              <Input
                value={listSearch}
                onChange={(e) => {
                  setListSearch(e.target.value);
                  setListPage(1);
                }}
                placeholder="ค้นหาชื่อกิจกรรม รหัส หรือสถานที่..."
                className="sm:max-w-sm"
              />
              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    { id: 'all', label: `ทั้งหมด (${activities.length})` },
                    { id: 'published', label: 'เผยแพร่แล้ว' },
                    { id: 'draft', label: 'ฉบับร่าง' },
                    { id: 'ended', label: 'สิ้นสุดแล้ว' },
                  ] as const
                ).map((tab) => (
                  <Button
                    key={tab.id}
                    type="button"
                    size="sm"
                    variant={listStatusFilter === tab.id ? 'default' : 'outline'}
                    onClick={() => {
                      setListStatusFilter(tab.id);
                      setListPage(1);
                    }}
                    className="h-8 rounded-lg text-xs"
                  >
                    {tab.label}
                  </Button>
                ))}
              </div>
            </div>
          )}

          {loading ? (
            <CardGridSkeleton count={3} />
          ) : activities.length === 0 ? (
            <div className="text-center py-10 sm:py-12 px-2">
              <QrCodeIcon className="mx-auto h-12 w-12 sm:h-16 sm:w-16 text-muted-foreground/40" />
              <p className="mt-2 text-muted-foreground">ยังไม่มีกิจกรรม</p>
              <Button className="mt-4 gap-2" onClick={handleOpenCreate}>
                <AddIcon className="h-4 w-4" /> สร้างกิจกรรมใหม่
              </Button>
            </div>
          ) : filteredActivities.length === 0 ? (
            <div className="text-center py-10 text-sm text-muted-foreground">
              ไม่พบกิจกรรมตามเงื่อนไขที่ค้นหา
            </div>
          ) : view === 'cards' ? (
            <TooltipProvider delayDuration={300}>
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4 sm:gap-5">
              {pagedActivities.map((a) => {
                const st = statusOf(a);
                const when = `${fmt(a.startDateTime)} - ${fmt(a.endDateTime)}`;
                const bannerColor = (a as any).bannerColor as string | undefined;

                return (
                  <div
                    key={a.id}
                    className="flex flex-col rounded-2xl border border-border bg-card overflow-hidden shadow-sm"
                  >
                    <QrPreviewCard
                      title={a.activityName || 'กิจกรรม'}
                      code={a.activityCode}
                      qr={a.qrUrl}
                      dept={deptLabelOf((a as any).department ?? currentAdmin.department)}
                      when={when}
                      room={(a as any).venueRoom || ''}
                      place={(a as any).location || ''}
                      scanEnabled={true}
                      bannerUrl={(a as any).bannerUrl}
                      bannerColor={bannerColor}
                    />

                    <div className="px-3 pb-3 pt-1 space-y-2 border-t border-border mt-auto">
                      <div className="flex justify-center">
                        <Badge variant={st.color === 'default' ? 'secondary' : st.color}>{st.label}</Badge>
                      </div>

                      {st.label === 'สิ้นสุดแล้ว' ? (
                        <Button
                          size="sm"
                          className="w-full bg-emerald-600 hover:bg-emerald-700 text-white"
                          onClick={() => handleReopenEnded(a)}
                        >
                          เปิดใหม่อีกครั้ง
                        </Button>
                      ) : (
                        <Button
                          size="sm"
                          className={`w-full ${a.isActive ? 'border-amber-500/60 text-amber-600 hover:bg-amber-500/10 dark:text-amber-400' : 'bg-emerald-600 hover:bg-emerald-700 text-white'}`}
                          variant={a.isActive ? 'outline' : 'default'}
                          onClick={() => handleToggle(a)}
                        >
                          {a.isActive ? 'ยกเลิกเผยแพร่' : 'เผยแพร่'}
                        </Button>
                      )}

                      {/* ปุ่มจัดการ — ใช้ TooltipProvider ร่วมด้านบน ลด DOM context */}
                        <div className="flex flex-wrap justify-center gap-1.5">
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <Button variant="ghost" size="icon" className="h-9 w-9 border border-border text-primary" onClick={() => openEditDialog(a)}>
                                <EditIcon className="h-4 w-4" />
                              </Button>
                            </TooltipTrigger>
                            <TooltipContent>แก้ไข</TooltipContent>
                          </Tooltip>
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <Button variant="ghost" size="icon" className="h-9 w-9 border border-border" onClick={(e) => openDownloadMenu(e, a)}>
                                <DownloadIcon className="h-4 w-4" />
                              </Button>
                            </TooltipTrigger>
                            <TooltipContent>ดาวน์โหลด</TooltipContent>
                          </Tooltip>
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <Button
                                variant="ghost"
                                size="icon"
                                className="h-9 w-9 border border-border text-primary "
                                onClick={() => window.open(`/admin/records?activity=${encodeURIComponent(a.activityCode)}`, '_blank')}
                              >
                                <PeopleIcon className="h-4 w-4" />
                              </Button>
                            </TooltipTrigger>
                            <TooltipContent>รายชื่อผู้ลงทะเบียน</TooltipContent>
                          </Tooltip>
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <Button variant="ghost" size="icon" className="h-9 w-9 border border-border text-primary " onClick={() => window.open(makeRegisterUrl(a.activityCode), '_blank')}>
                                <ViewIcon className="h-4 w-4" />
                              </Button>
                            </TooltipTrigger>
                            <TooltipContent>ดูหน้าลงทะเบียน</TooltipContent>
                          </Tooltip>
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <Button
                                variant="ghost"
                                size="icon"
                                className="h-9 w-9 border border-border"
                                aria-label="เปิดจอ QR หน้างาน"
                                onClick={() => window.open(`/admin/dynamic-qr/${a.activityCode}`, '_blank')}
                              >
                                <MonitorPlay className="h-[18px] w-[18px]" />
                              </Button>
                            </TooltipTrigger>
                            <TooltipContent>เปิดจอ QR หน้างาน (เลือกธีมได้)</TooltipContent>
                          </Tooltip>
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <Button variant="ghost" size="icon" className="h-9 w-9 border border-border text-destructive" onClick={() => handleDeleteActivity(a)}>
                                <DeleteIcon className="h-4 w-4" />
                              </Button>
                            </TooltipTrigger>
                            <TooltipContent>ลบ</TooltipContent>
                          </Tooltip>
                        </div>
                    </div>
                  </div>
                );
              })}
            </div>
            </TooltipProvider>
          ) : (
            <div className="min-w-0 -mx-1.5 sm:mx-0">
              <ActivityTable
                activities={pagedActivities}
                onToggleStatus={handleToggle}
                onReopenEnded={handleReopenEnded}
                onEdit={openEditDialog}
                onDelete={handleDeleteActivity}
                onDownload={openDownloadMenu}
                onViewParticipants={(code) => window.open(`/admin/records?activity=${encodeURIComponent(code)}`, '_blank')}
                onViewRegistration={(code) => window.open(makeRegisterUrl(code), '_blank')}
                isSuperAdmin={currentAdmin.role === 'super_admin'}
                currentDept={currentAdmin.department}
              />
            </div>
          )}

          {filteredActivities.length > ACTIVITIES_PER_PAGE && (
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-4 text-xs text-muted-foreground">
              <span>
                แสดง {(safePage - 1) * ACTIVITIES_PER_PAGE + 1}–
                {Math.min(safePage * ACTIVITIES_PER_PAGE, filteredActivities.length)} จาก {filteredActivities.length} กิจกรรม
              </span>
              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={safePage <= 1}
                  onClick={() => setListPage((p) => Math.max(1, p - 1))}
                >
                  ก่อนหน้า
                </Button>
                <span className="font-semibold text-foreground">
                  หน้า {safePage} / {totalActivityPages}
                </span>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={safePage >= totalActivityPages}
                  onClick={() => setListPage((p) => Math.min(totalActivityPages, p + 1))}
                >
                  ถัดไป
                </Button>
              </div>
            </div>
          )}
        </CardContent>
      </Card>
        );
      })()}

      {/* ====== เมนูดาวน์โหลด ====== */}
      <DropdownMenu open={Boolean(dlMenu.anchorEl)} onOpenChange={(o) => { if (!o) closeDownloadMenu(); }}>
        <DropdownMenuTrigger asChild>
          <span
            aria-hidden
            style={{
              position: 'fixed',
              width: 0,
              height: 0,
              ...(dlMenu.anchorEl
                ? (() => {
                    const r = dlMenu.anchorEl.getBoundingClientRect();
                    return { left: r.left, top: r.bottom };
                  })()
                : { left: 0, top: 0 }),
            }}
          />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start">
          {/* ภาพกราฟิกพร้อมใช้ก่อน (ใช้บ่อยกว่า) แล้วค่อย QR เปล่า */}
          <DropdownMenuItem onClick={() => handleDownloadPoster('card')}>
            <ImageIcon className="h-4 w-4" /> การ์ด QR (สี่เหลี่ยม · แชร์ในแชต)
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => handleDownloadPoster('square')}>
            <ImageIcon className="h-4 w-4" /> โปสเตอร์แนวตั้ง (โซเชียล)
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => handleDownloadPoster('a4')}>
            <ImageIcon className="h-4 w-4" /> โปสเตอร์ A4 (พิมพ์ติดบอร์ด)
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={() => handleDownloadQr(1024)}>
            <DownloadIcon className="h-4 w-4" /> QR อย่างเดียว (1024px)
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => handleDownloadQr(2048)}>
            <DownloadIcon className="h-4 w-4" /> QR อย่างเดียว (2048px · พิมพ์ใหญ่)
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      {/* ===================== Create Dialog ===================== */}
      <Dialog open={openCreate} onOpenChange={(o) => { if (!o) handleCloseCreate(); }}>
        <DialogContent className="!fixed !inset-0 !left-0 !top-0 z-50 !flex !h-[100dvh] !w-screen !max-h-none !max-w-none !flex-col !translate-x-0 !translate-y-0 !rounded-none !border-0 !p-0 !gap-0 overflow-hidden [&>button]:hidden">
          <div className="z-20 flex w-full shrink-0 items-center justify-between gap-3 border-b border-border bg-background px-3 sm:px-4 py-3">
            <div className="flex min-w-0 items-center gap-2">
              <Button size="icon" variant="ghost" onClick={handleCloseCreate} aria-label="close" className="shrink-0">
                <CloseIcon className="h-5 w-5" />
              </Button>
              <DialogTitle className="truncate font-semibold text-[0.95rem] sm:text-[1.15rem]">
                สร้างกิจกรรม & QR Code
              </DialogTitle>
              {draftSavedAt && (
                <span className="hidden items-center gap-1.5 rounded-full bg-emerald-500/10 px-2.5 py-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-300 md:inline-flex">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                  สำรองอัตโนมัติ {formatDraftTime(draftSavedAt)}
                </span>
              )}
            </div>
            <div className="flex shrink-0 flex-row flex-wrap items-center justify-end gap-2">
              <Button
                variant="outline"
                size="sm"
                className="gap-2"
                onClick={async () => {
                  const code = form.activityCode.trim();
                  const url = code ? makeShortUrl(code) : '';
                  const data = url ? await generateQrPng(url, 600) : '';
                  updateForm('qrDataUrl', data as any);
                  setOpenPreview(true);
                }}
                disabled={saving}
              >
                <PreviewIcon className="h-4 w-4" />
                <span className="hidden sm:inline">พรีวิว</span>
              </Button>
              <Button
                variant="outline"
                size="sm"
                className="gap-2 whitespace-nowrap"
                onClick={() => handleCreateSubmit('draft')}
                disabled={saving}
              >
                {saving && saveAction === 'draft' ? <Spinner size="sm" /> : null}
                <span className="hidden sm:inline">บันทึกข้อมูล</span>
                <span className="inline sm:hidden">บันทึก</span>
              </Button>
              <Button
                size="sm"
                className="gap-2 whitespace-nowrap bg-emerald-600 hover:bg-emerald-700 text-white"
                onClick={() => handleCreateSubmit('publish')}
                disabled={saving}
              >
                {saving && saveAction === 'publish' ? <Spinner size="sm" /> : <AddIcon className="h-4 w-4" />}
                เผยแพร่
              </Button>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto overflow-x-clip bg-muted/40 p-3 sm:p-4 md:p-8">
            <div className="mx-auto w-full max-w-4xl min-w-0">
              <div className="min-w-0 p-4 md:p-8 rounded-2xl border border-border bg-background">
          {draftRestoredAt && (
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/8 px-3.5 py-2.5 text-xs text-emerald-800 dark:text-emerald-200">
              <span>
                กู้คืนข้อมูลที่กรอกค้างไว้เมื่อ <b>{formatDraftTime(draftRestoredAt)}</b> อัตโนมัติ (ป้องกันเน็ตหลุดหรือรีเฟรชหน้าจอ)
              </span>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={resetCreateDraft}
                className="h-7 gap-1 rounded-lg bg-background px-2.5 text-xs"
              >
                <RotateCcwIcon className="h-3 w-3" />
                ล้างฉบับร่างเริ่มใหม่
              </Button>
            </div>
          )}

          {errMsg && (
            <Alert variant="destructive" className="mb-4">
              <AlertDescription>{errMsg}</AlertDescription>
            </Alert>
          )}

          <>
            <div className="grid grid-cols-12 gap-4">
              {/* สังกัด */}
              <div className="col-span-12">
                <div className="flex flex-row items-center gap-2">
                  <span className="text-sm text-muted-foreground">สังกัดที่จะบันทึก:</span>
                  <Badge variant="outline" className="border-primary text-primary">{deptLabelOf(currentAdmin.department)}</Badge>
                </div>
              </div>

              {/* ชื่อ/รหัสกิจกรรม + สุ่ม/คัดลอก */}
              <div className="col-span-12 md:col-span-8 flex flex-col gap-1.5">
                <Label>ชื่อกิจกรรม *</Label>
                <Input
                  value={form.activityName}
                  onChange={(e) => updateForm('activityName', e.target.value as any)}
                />
              </div>

              <div className="col-span-12 md:col-span-4 flex flex-col gap-1.5">
                <Label>รหัสกิจกรรม *</Label>
                <div className="flex flex-row items-center gap-2">
                  <Input
                    value={form.activityCode}
                    maxLength={64}
                    onChange={(e) => updateForm('activityCode', e.target.value.toUpperCase() as any)}
                  />
                  <TooltipProvider>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Button size="icon" variant="ghost" className="shrink-0" onClick={() => updateForm('activityCode', randomActivityCode() as any)}>
                          <ShuffleIcon className="h-4 w-4" />
                        </Button>
                      </TooltipTrigger>
                      <TooltipContent>สุ่ม</TooltipContent>
                    </Tooltip>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Button
                          size="icon"
                          variant="ghost"
                          className="shrink-0"
                          onClick={async () => {
                            try {
                              await navigator.clipboard.writeText(form.activityCode);
                            } catch {}
                          }}
                        >
                          <CopyIcon className="h-4 w-4" />
                        </Button>
                      </TooltipTrigger>
                      <TooltipContent>คัดลอก</TooltipContent>
                    </Tooltip>
                  </TooltipProvider>
                </div>
              </div>

              {/* ส่วนหัว */}
              <div className="col-span-12 md:col-span-8 flex flex-col gap-1.5">
                <Label>ส่วนหัว (จะแสดงบนหน้าลงทะเบียน)</Label>
                <Input
                  value={form.headerTitle}
                  onChange={(e) => updateForm('headerTitle', e.target.value as any)}
                  placeholder="เช่น ลงทะเบียนกิจกรรม Orientation"
                />
              </div>

              {/* โหมดแบนเนอร์ */}
              <div className="col-span-12 md:col-span-4 flex flex-col gap-1.5">
                <Label>โหมดแบนเนอร์</Label>
                <Select
                  value={form.bannerMode}
                  onValueChange={(v) => updateForm('bannerMode', v as any)}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">ไม่ใช้ (แสดงเป็นสี)</SelectItem>
                    <SelectItem value="image">รูปภาพ</SelectItem>
                    <SelectItem value="color">สี/Gradient</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              {/* แบนเนอร์ตามโหมด */}
              {form.bannerMode === 'image' && (
                <div className="col-span-12">
                  <div className="flex flex-col md:flex-row md:items-center gap-4">
                    <Button asChild variant="outline" className="gap-2 cursor-pointer">
                      <label>
                        <ImageIcon className="h-4 w-4" />
                        เลือกรูปส่วนหัว
                        <input
                          hidden
                          type="file"
                          accept="image/*"
                          onChange={(e) => {
                            const file = e.target.files?.[0] || null;
                            updateForm('bannerFile', file as any);
                            if (file) updateForm('bannerUrl', URL.createObjectURL(file) as any);
                          }}
                        />
                      </label>
                    </Button>

                    <Button
                      variant="outline"
                      className="gap-2"
                      onClick={() => {
                        setAiBannerPrompt(
                          form.activityName.trim()
                            ? `แบนเนอร์ประชาสัมพันธ์กิจกรรมมหาวิทยาลัยสไตล์โมเดิร์นสวยงาม: ${form.activityName.trim()}`
                            : 'แบนเนอร์ประชาสัมพันธ์กิจกรรมคณะวิทยาศาสตร์สไตล์โมเดิร์นสะอาดตา'
                        );
                        setAiBannerOpen(true);
                      }}
                    >
                      <SparklesIcon className="h-4 w-4" />
                      สร้างรูปด้วย AI
                    </Button>

                    {form.bannerUrl && (
                      <div className="flex flex-row items-center gap-2">
                        <img src={form.bannerUrl} alt="banner-preview" style={{ height: 60, borderRadius: 8 }} />
                        <Button
                          size="icon"
                          variant="ghost"
                          className="text-destructive"
                          onClick={() => {
                            updateForm('bannerUrl', undefined as any);
                            updateForm('bannerFile', null as any);
                          }}
                        >
                          <ClearIcon className="h-4 w-4" />
                        </Button>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {(form.bannerMode === 'color' || form.bannerMode === 'none') && (
                <div className="col-span-12">
                  <ColorPickerField
                    label="สีแบนเนอร์"
                    value={form.bannerColor}
                    onChange={(v) => updateForm('bannerColor', v as any)}
                    placeholder="#0ea5e9 หรือเลือกโหมดไล่สี"
                    allowCssGradient
                  />
                </div>
              )}

              {/* สีทับ + ความทึบ */}
              <div className="col-span-12 md:col-span-7">
                <ColorPickerField
                  label="สีทับ (Tint) — ทับบนรูป / สีหลัก"
                  value={form.bannerTintColor}
                  onChange={(v) => updateForm('bannerTintColor', v as any)}
                  placeholder="#0ea5e9"
                />
              </div>

              <div className="col-span-12 md:col-span-5">
                <div className="flex flex-col gap-1">
                  <p className="text-sm font-semibold">
                    ความทึบของสีทับ: {(form.bannerTintOpacity * 100).toFixed(0)}%
                  </p>
                  <input
                    type="range"
                    className="w-full accent-primary"
                    value={Math.round(form.bannerTintOpacity * 100)}
                    onChange={(e) => {
                      const pct = Number(e.target.value);
                      updateForm('bannerTintOpacity', (Math.max(0, Math.min(100, pct)) / 100) as any);
                    }}
                    step={1}
                    min={0}
                    max={100}
                  />
                </div>
              </div>

              {/* คำอธิบาย/สถานที่ */}
              <div className="col-span-12">
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm text-muted-foreground font-medium">
                    รายละเอียดกิจกรรม (คำอธิบาย)
                  </p>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={aiCopyBusy}
                    onClick={handleAiDraftActivityCopy}
                    className="h-7 rounded-lg text-xs gap-1.5 border-indigo-500/40 text-indigo-700 hover:bg-indigo-500/10 dark:text-indigo-300"
                  >
                    <SparklesIcon className="h-3.5 w-3.5" />
                    {aiCopyBusy ? 'AI กำลังร่าง...' : 'AI ช่วยร่างคำอธิบาย'}
                  </Button>
                </div>
                <QuillEditor
                  value={form.description}
                  onChange={(val) => updateForm('description', val as any)}
                  placeholder="เขียนรายละเอียดกิจกรรม และจัดรูปแบบได้ที่นี่..."
                  onUploadImage={uploadDescriptionImage}
                />
              </div>

              {/* แยก "ห้องจัดจริง" ออกจาก "ตำแหน่งบนแผนที่" (ชื่อหมุด) กันผู้เข้าร่วมเข้าใจผิด */}
              <div className="col-span-12 grid gap-3 sm:grid-cols-2">
                  <div className="flex flex-col gap-1.5">
                    <Label className="text-xs">ห้อง / จุดจัดกิจกรรม (ที่ผู้เข้าร่วมเห็น)</Label>
                    <Input
                      value={form.venueRoom || ''}
                      maxLength={160}
                      placeholder="เช่น ห้อง SC1102 ชั้น 1 / ลานหน้าตึกฟักทอง"
                      onChange={(e) => updateForm('venueRoom', e.target.value)}
                    />
                    <p className="text-[11px] text-muted-foreground">แสดงเป็นสถานที่หลักบนหน้ากิจกรรม การ์ด และโปสเตอร์</p>
                  </div>
                  <div className="min-w-0">
                    <PlaceSearchInput
                      label="ตำแหน่งบนแผนที่ (ใช้ตรวจ GPS ตอนเช็กอิน)"
                      value={form.location || ''}
                      onChange={(address, lat, lng) => {
                        updateForm('location', address as any);
                        if (lat !== undefined && lng !== undefined) {
                          updateForm('latitude', lat as any);
                          updateForm('longitude', lng as any);
                        }
                      }}
                    />
                  </div>
                </div>

              {/* แผนที่ */}
              <div className="col-span-12">
                <GeofenceMap
                  center={{
                    lat: typeof form.latitude === 'number' ? form.latitude : 13.7563,
                    lng: typeof form.longitude === 'number' ? form.longitude : 100.5018,
                  }}
                  radius={form.checkInRadius || 100}
                  title="กำหนดจุดกิจกรรม"
                  editable
                  onCenterChange={(pos) => {
                    updateForm('latitude', pos.lat as any);
                    updateForm('longitude', pos.lng as any);
                    void reverseGeocodeToPlaceName(pos.lat, pos.lng);
                  }}
                  onUseCurrentLocation={useCurrentLocation}
                />
                <div className="flex flex-row items-center gap-2 mt-2">
                  <MyLocationIcon className="h-4 w-4" />
                  <span className="text-xs text-muted-foreground">
                    กด “ตำแหน่งปัจจุบัน” เพื่อบันทึกจุดอย่างรวดเร็ว
                  </span>
                </div>
              </div>

              {/* เลือกระยะ */}
              <div className="col-span-12">
                <p className="mb-1 text-sm font-bold">
                  รัศมีเช็คอิน (เมตร): {form.checkInRadius}
                </p>
                <input
                  type="range"
                  className="w-full accent-primary"
                  value={form.checkInRadius}
                  onChange={(e) => updateForm('checkInRadius', Number(e.target.value) as any)}
                  step={10}
                  min={10}
                  max={2000}
                />
              </div>

              {/* ระบบกันโกงตอนเช็กอิน */}
              <GeoGuardSettings className="col-span-12" value={geoGuardForm} onChange={(v) => updateForm('geoGuard', v)} />

              {/* เวลา */}
              <div className="col-span-12 md:col-span-6 space-y-1">
                <Label className="text-xs text-muted-foreground">วันที่และเวลาเริ่มต้น</Label>
                <DayjsDateTimeInput
                  placeholder="วันที่และเวลาเริ่มต้น"
                  className="h-11"
                  value={form.startDateTime}
                  onChange={(value) => updateForm('startDateTime', value as any)}
                />
              </div>

              <div className="col-span-12 md:col-span-6 space-y-1">
                <Label className="text-xs text-muted-foreground">วันที่และเวลาสิ้นสุด</Label>
                <DayjsDateTimeInput
                  placeholder="วันที่และเวลาสิ้นสุด"
                  className="h-11"
                  value={form.endDateTime}
                  onChange={(value) => updateForm('endDateTime', value as any)}
                />
              </div>

              {/* options */}
              <div className="col-span-12 md:col-span-6 flex flex-col gap-1.5">
                <Label>จำนวนสูงสุด (เว้นว่าง = ไม่จำกัด)</Label>
                <Input
                  value={form.maxParticipants ?? ''}
                  onChange={(e) => updateForm('maxParticipants', (e.target.value === '' ? undefined : Math.max(0, Number(e.target.value))) as any)}
                  placeholder="เช่น 300"
                />
              </div>

              <div className="col-span-12 md:col-span-6">
                <div className="flex flex-col md:flex-row md:items-center md:justify-end gap-2 h-full flex-wrap">
                  <label className="flex items-center gap-2 cursor-pointer text-sm">
                    <Switch checked={form.isActive} onCheckedChange={(c) => updateForm('isActive', c as any)} />
                    <span>สถานะเผยแพร่ (ใช้ปุ่มด้านบนบันทึก/เผยแพร่จะทับค่านี้)</span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer text-sm">
                    <Switch checked={form.scanEnabled} onCheckedChange={(c) => updateForm('scanEnabled', c as any)} />
                    <span>เปิดให้สแกน QR</span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer text-sm">
                    <Switch
                      checked={form.requiresUniversityLogin}
                      onCheckedChange={(c) => updateForm('requiresUniversityLogin', c as any)}
                    />
                    <span>ต้องลงชื่อเข้าใช้มหาวิทยาลัย</span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer text-sm">
                    <Switch checked={form.singleUserMode} onCheckedChange={(c) => updateForm('singleUserMode', c as any)} />
                    <span>Single-user mode</span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer text-sm">
                    <Switch checked={form.dynamicQREnabled} onCheckedChange={(c) => updateForm('dynamicQREnabled', c as any)} />
                    <span>เปิดใช้งาน Dynamic QR (จอ Rolling QR หน้างาน)</span>
                  </label>
                  <span className="block pl-10 -mt-1 text-xs text-muted-foreground">
                    QR หมุนตามเวลาทุก 45 วินาที (HMAC) — ภาพสแกนเก่าใช้ต่อไม่ได้ แต่ยังรับช่วงก่อนหน้าได้
                  </span>
                  {form.dynamicQREnabled && (
                    <div className="w-full space-y-1.5 pt-1">
                      <Label htmlFor="onsite-reg-point">จุดลงทะเบียนหน้างาน (แสดงตอน QR หมดอายุ)</Label>
                      <Input
                        id="onsite-reg-point"
                        value={form.onsiteRegistrationPoint}
                        onChange={(e) => updateForm('onsiteRegistrationPoint', e.target.value as any)}
                        placeholder="เช่น โต๊ะลงทะเบียน หน้าหอประชุม / จุดเช็กอิน ลานกิจกรรม"
                      />
                      <p className="text-xs text-muted-foreground">
                        ผู้เข้าร่วมที่สแกน QR เก่าจะเห็นข้อความให้ไปสแกนใหม่ที่จุดนี้ — ถ้าเว้นว่างจะใช้ชื่อสถานที่กิจกรรมแทน
                      </p>
                    </div>
                  )}
                </div>
              </div>

              {/* สิทธิ์ผู้ลงทะเบียนเข้าร่วมกิจกรรม */}
              <ActivityAccessConfigurator
                activityCode={form.activityCode}
                requiresUniversityLogin={form.requiresUniversityLogin}
                value={form.accessRules}
                onChange={(next) => updateForm('accessRules', next)}
              />

              {/* ✅ Registration code series */}
              {RegistrationSeriesSection()}
              {SessionsSection()}
              {SurveyConfigSection()}
              {MainActivityFilesSection()}

              {/* พรีวิว QR */}
              <div className="col-span-12">
                <Separator className="my-2" />
                <p className="mb-2 text-sm font-medium">
                  พรีวิว QR & รายละเอียด
                </p>
                <div className="rounded-2xl overflow-hidden border border-border bg-background max-w-[420px]">
                  <QrPreviewCard
                    title={form.activityName || 'กิจกรรม'}
                    code={form.activityCode}
                    qr={form.qrDataUrl}
                    dept={deptLabelOf(currentAdmin.department)}
                    when={`${fmt(form.startDateTime)} - ${fmt(form.endDateTime)}`}
                    room={form.venueRoom || ''}
                    place={form.location || ''}
                    scanEnabled={form.scanEnabled}
                    bannerUrl={form.bannerUrl}
                    bannerColor={form.bannerColor}
                  />
                </div>
              </div>
            </div>
          </>
              </div>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* พรีวิวหน้าลงทะเบียน (mock) */}
      <Dialog open={openPreview} onOpenChange={(o) => { if (!o) setOpenPreview(false); }}>
        <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex flex-row items-center gap-2">
              <PreviewIcon className="h-5 w-5" /> พรีวิวหน้าลงทะเบียน
            </DialogTitle>
          </DialogHeader>

          {/* แบนเนอร์พรีวิว */}
          {(() => {
            const tint = form.bannerTintColor || '#0ea5e9';
            const op = Math.max(0, Math.min(1, form.bannerTintOpacity));
            const hasImage = form.bannerMode === 'image' && !!form.bannerUrl;
            const bannerStyle: React.CSSProperties = hasImage
              ? {
                  backgroundImage: `url(${form.bannerUrl})`,
                  backgroundSize: 'cover',
                  backgroundPosition: 'center',
                  height: 160,
                }
              : form.bannerMode === 'color' && form.bannerColor
              ? { background: form.bannerColor, height: 120 }
              : { background: tint, height: 120 };
            return (
              <div className="rounded-lg overflow-hidden mb-4 relative" style={bannerStyle}>
                {hasImage && (
                  <div
                    className="absolute inset-0"
                    style={{
                      background: `linear-gradient(180deg, rgba(0,0,0,0) 0%, ${
                        op ? 'rgba(0,0,0,' + (op * 0.15).toFixed(2) + ')' : 'transparent'
                      } 35%, ${tint})`,
                      mixBlendMode: 'multiply',
                      opacity: op,
                    }}
                  />
                )}
              </div>
            );
          })()}

          <h2 className="text-2xl font-extrabold mb-2">
            {form.activityName || 'กิจกรรม'}
          </h2>
          {form.headerTitle && (
            <p className="text-muted-foreground mb-2">
              {form.headerTitle}
            </p>
          )}

          <div className="flex flex-row flex-wrap gap-2 mb-2">
            <Badge variant="secondary">{`สังกัด: ${deptLabelOf(currentAdmin.department)}`}</Badge>
            <Badge variant="secondary">{`${fmt(form.startDateTime)} - ${fmt(form.endDateTime)}`}</Badge>
            {form.venueRoom?.trim() && (
              <Badge variant="secondary" className="gap-1 font-semibold">
                <PlaceIcon className="h-3 w-3" />
                ห้อง / จุดจัดกิจกรรม: {form.venueRoom.trim()}
              </Badge>
            )}
            {form.location?.trim() && form.location.trim() !== form.venueRoom?.trim() && (
              <Badge variant="outline" className="gap-1">
                <PlaceIcon className="h-3 w-3" />
                {form.venueRoom?.trim() ? `ตำแหน่งบนแผนที่: ${form.location.trim()}` : form.location.trim()}
              </Badge>
            )}
            <Badge variant={form.isActive ? 'success' : 'secondary'}>{form.isActive ? 'เปิดใช้งาน' : 'ปิดใช้งาน'}</Badge>
            <Badge variant={form.scanEnabled ? 'success' : 'warning'}>{form.scanEnabled ? 'สแกนได้' : 'ปิดการสแกน'}</Badge>
          </div>

          <GeofenceMap
            center={{
              lat: typeof form.latitude === 'number' ? form.latitude : 13.7563,
              lng: typeof form.longitude === 'number' ? form.longitude : 100.5018,
            }}
            radius={form.checkInRadius || 100}
            title={form.activityName || 'จุดกิจกรรม'}
          />

          <div className="mt-4 max-w-[420px] mx-auto rounded-2xl overflow-hidden border border-border bg-background">
            <QrPreviewCard
              title={form.activityName || 'กิจกรรม'}
              code={form.activityCode}
              qr={form.qrDataUrl}
              dept={deptLabelOf(currentAdmin.department)}
              when={`${fmt(form.startDateTime)} - ${fmt(form.endDateTime)}`}
              room={form.venueRoom || ''}
              place={form.location || ''}
              scanEnabled={form.scanEnabled}
              bannerUrl={form.bannerUrl}
              bannerColor={form.bannerColor}
            />
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setOpenPreview(false)}>ปิด</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ===================== Edit Dialog ===================== */}
      <Dialog open={openEdit} onOpenChange={(o) => { if (!o) handleCloseEdit(); }}>
        <DialogContent
          className={cn(
            '!fixed !inset-0 !left-0 !top-0 z-50 !flex !h-[100dvh] !w-screen !max-h-none !max-w-none !flex-col',
            '!translate-x-0 !translate-y-0 !rounded-none !border-0 !p-0 !gap-0 overflow-hidden',
            'data-[state=open]:zoom-in-100 data-[state=closed]:zoom-out-100',
            'data-[state=closed]:slide-out-to-left-0 data-[state=open]:slide-in-from-left-0',
            'data-[state=closed]:slide-out-to-top-0 data-[state=open]:slide-in-from-top-0',
            '[&>button]:hidden'
          )}
        >
          <div className="z-20 flex w-full shrink-0 items-center justify-between gap-3 border-b border-border bg-background px-3 sm:px-4 py-3">
            <div className="flex min-w-0 items-center gap-2">
              <Button size="icon" variant="ghost" onClick={handleCloseEdit} aria-label="close" className="shrink-0">
                <CloseIcon className="h-5 w-5" />
              </Button>
              <DialogTitle className="truncate font-semibold text-[0.95rem] sm:text-[1.15rem]">
                แก้ไขกิจกรรม
              </DialogTitle>
              {draftSavedAt && (
                <span className="hidden items-center gap-1.5 rounded-full bg-emerald-500/10 px-2.5 py-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-300 md:inline-flex">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                  สำรองอัตโนมัติ {formatDraftTime(draftSavedAt)}
                </span>
              )}
            </div>
            <div className="flex shrink-0 flex-row flex-wrap items-center justify-end gap-2">
              <Button
                variant="outline"
                size="sm"
                className="gap-2 whitespace-nowrap"
                onClick={openVersionsDialog}
                disabled={editing || !qrDocId}
                title="ประวัติเวอร์ชัน"
              >
                <HistoryIcon className="h-4 w-4" />
                <span className="hidden md:inline">ย้อนเวอร์ชัน</span>
              </Button>
              <Button
                variant="outline"
                size="sm"
                className="gap-2 whitespace-nowrap"
                onClick={() => handleEditSubmit('draft')}
                disabled={editing}
              >
                {editing && saveAction === 'draft' ? <Spinner size="sm" /> : <EditIcon className="h-4 w-4" />}
                บันทึกข้อมูล
              </Button>
              <Button
                autoFocus
                size="sm"
                className="gap-2 whitespace-nowrap bg-emerald-600 hover:bg-emerald-700 text-white"
                onClick={() => handleEditSubmit('publish')}
                disabled={editing}
              >
                {editing && saveAction === 'publish' ? <Spinner size="sm" /> : null}
                เผยแพร่
              </Button>
            </div>
          </div>

          <div className="flex min-h-0 w-full flex-1 flex-col md:flex-row bg-muted/30">
            {/* เมนูหมวดหมู่ — มือถือ */}
            <div className="md:hidden shrink-0 border-b border-border bg-background px-3 py-2 overflow-x-auto">
              <div className="flex gap-1.5 min-w-max">
                {EDIT_SECTIONS.map((s) => (
                  <Button
                    key={s.id}
                    type="button"
                    size="sm"
                    variant={editSection === s.id ? 'default' : 'outline'}
                    className="whitespace-nowrap"
                    onClick={() => setEditSection(s.id)}
                  >
                    {s.label}
                  </Button>
                ))}
              </div>
            </div>

            {/* เมนูหมวดหมู่ — เดสก์ท็อป */}
            <nav className="hidden md:flex w-56 lg:w-64 shrink-0 flex-col gap-1 border-r border-border bg-background p-3 overflow-y-auto">
              <p className="px-2 pb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                หมวดการตั้งค่า
              </p>
              {EDIT_SECTIONS.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setEditSection(s.id)}
                  className={cn(
                    'rounded-lg px-3 py-2.5 text-left text-sm transition-colors',
                    editSection === s.id
                      ? 'bg-primary text-primary-foreground font-medium'
                      : 'text-foreground hover:bg-muted'
                  )}
                >
                  {s.label}
                </button>
              ))}
            </nav>

            <div className="min-h-0 min-w-0 flex-1 overflow-y-auto overflow-x-clip p-3 sm:p-4 md:p-6">
              <div className="mx-auto w-full max-w-5xl min-w-0 rounded-2xl border border-border bg-background p-4 md:p-6">
                {draftRestoredAt && (
                  <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/8 px-3.5 py-2.5 text-xs text-emerald-800 dark:text-emerald-200">
                    <span>
                      กู้คืนการแก้ไขที่ค้างไว้เมื่อ <b>{formatDraftTime(draftRestoredAt)}</b> อัตโนมัติ (ยังไม่ได้บันทึกขึ้นเซิร์ฟเวอร์)
                    </span>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={resetEditDraft}
                      className="h-7 gap-1 rounded-lg bg-background px-2.5 text-xs"
                    >
                      <RotateCcwIcon className="h-3 w-3" />
                      คืนค่าเดิม
                    </Button>
                  </div>
                )}

                {errMsg && (
                  <Alert variant="destructive" className="mb-4">
                    <AlertDescription>{errMsg}</AlertDescription>
                  </Alert>
                )}

                <h3 className="mb-4 text-base font-semibold">
                  {EDIT_SECTIONS.find((s) => s.id === editSection)?.label}
                </h3>

                {editSection === 'basics' && (
                  <div className="grid grid-cols-12 gap-4">
                    <div className="col-span-12 md:col-span-8 flex flex-col gap-1.5">
                      <Label>ชื่อกิจกรรม *</Label>
                      <Input
                        value={form.activityName}
                        onChange={(e) => updateForm('activityName', e.target.value as any)}
                      />
                    </div>
                    <div className="col-span-12 md:col-span-4 flex flex-col gap-1.5">
                      <Label>รหัสกิจกรรม</Label>
                      <Input value={form.activityCode} disabled />
                    </div>
                    <div className="col-span-12 flex flex-col gap-1.5">
                      <Label>ส่วนหัว</Label>
                      <Input
                        value={form.headerTitle}
                        onChange={(e) => updateForm('headerTitle', e.target.value as any)}
                      />
                    </div>
                  </div>
                )}

                {editSection === 'banner' && (
                  <div className="grid grid-cols-12 gap-4">
                    <div className="col-span-12 md:col-span-5 flex flex-col gap-1.5">
                      <Label>โหมดแบนเนอร์</Label>
                      <Select value={form.bannerMode} onValueChange={(v) => updateForm('bannerMode', v as any)}>
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="none">ไม่ใช้ (แสดงเป็นสี)</SelectItem>
                          <SelectItem value="image">รูปภาพ</SelectItem>
                          <SelectItem value="color">สี/Gradient</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>

                    {(form.bannerMode === 'none' || form.bannerMode === 'color') && (
                      <div className="col-span-12">
                        <ColorPickerField
                          label="สีแบนเนอร์"
                          value={form.bannerColor}
                          onChange={(v) => updateForm('bannerColor', v as any)}
                          placeholder="#0ea5e9 หรือ linear-gradient(...)"
                          allowCssGradient
                        />
                        <p className="mt-1.5 text-xs text-muted-foreground">
                          เลือกจากจานสี หรือพิมพ์ hex / CSS gradient ได้
                        </p>
                      </div>
                    )}

                    {form.bannerMode === 'image' && (
                      <div className="col-span-12 space-y-3">
                        <div className="flex flex-col md:flex-row md:items-center gap-3 flex-wrap">
                          <Button asChild variant="outline" className="gap-2 cursor-pointer">
                            <label>
                              <ImageIcon className="h-4 w-4" />
                              เปลี่ยนรูปส่วนหัว
                              <input
                                hidden
                                type="file"
                                accept="image/*"
                                onChange={(e) => {
                                  const file = e.target.files?.[0] || null;
                                  updateForm('bannerFile', file as any);
                                  if (file) updateForm('bannerUrl', URL.createObjectURL(file) as any);
                                }}
                              />
                            </label>
                          </Button>
                          <Button
                            variant="outline"
                            className="gap-2"
                            onClick={() => {
                              setAiBannerPrompt(
                                form.activityName.trim()
                                  ? `แบนเนอร์ประชาสัมพันธ์กิจกรรมมหาวิทยาลัยสไตล์โมเดิร์นสวยงาม: ${form.activityName.trim()}`
                                  : 'แบนเนอร์ประชาสัมพันธ์กิจกรรมคณะวิทยาศาสตร์สไตล์โมเดิร์นสะอาดตา'
                              );
                              setAiBannerOpen(true);
                            }}
                          >
                            <SparklesIcon className="h-4 w-4" />
                            สร้างรูปด้วย AI
                          </Button>
                          {form.bannerUrl ? (
                            <div className="flex flex-row items-center gap-2 flex-wrap">
                              <img
                                src={form.bannerUrl}
                                alt="banner-preview"
                                className="h-[60px] rounded-lg object-cover"
                              />
                              <Button
                                variant="ghost"
                                className="gap-2 text-destructive"
                                onClick={async () => {
                                  await deleteBannerIfOwned(form.bannerUrl);
                                  updateForm('bannerUrl', undefined as any);
                                  updateForm('bannerFile', null as any);
                                }}
                              >
                                <ClearIcon className="h-4 w-4" />
                                ลบรูป
                              </Button>
                            </div>
                          ) : (
                            <span className="text-sm text-muted-foreground">ไม่มีรูปส่วนหัว</span>
                          )}
                        </div>
                      </div>
                    )}

                    <div className="col-span-12 md:col-span-7">
                      <ColorPickerField
                        label="สีทับ (Tint) — ทับบนรูป / สีหลัก"
                        value={form.bannerTintColor}
                        onChange={(v) => updateForm('bannerTintColor', v as any)}
                        placeholder="#0ea5e9"
                      />
                    </div>
                    <div className="col-span-12 md:col-span-5 flex flex-col gap-2 justify-end">
                      <p className="text-sm font-semibold">
                        ความทึบของสีทับ: {(form.bannerTintOpacity * 100).toFixed(0)}%
                      </p>
                      <input
                        type="range"
                        className="w-full accent-primary"
                        value={Math.round(form.bannerTintOpacity * 100)}
                        onChange={(e) => {
                          const pct = Number(e.target.value);
                          updateForm('bannerTintOpacity', (Math.max(0, Math.min(100, pct)) / 100) as any);
                        }}
                        step={1}
                        min={0}
                        max={100}
                      />
                      <div
                        className="mt-1 h-16 w-full rounded-xl border border-border overflow-hidden relative"
                        style={{
                          background:
                            form.bannerMode === 'image' && form.bannerUrl
                              ? `url(${form.bannerUrl}) center/cover`
                              : form.bannerColor || '#0ea5e9',
                        }}
                      >
                        <div
                          className="absolute inset-0"
                          style={{
                            background: form.bannerTintColor || '#0ea5e9',
                            opacity: form.bannerTintOpacity,
                          }}
                        />
                      </div>
                    </div>
                  </div>
                )}

                {editSection === 'content' && (
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-sm text-muted-foreground">รายละเอียดกิจกรรม (คำอธิบาย)</p>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={aiCopyBusy}
                        onClick={handleAiDraftActivityCopy}
                        className="h-7 rounded-lg text-xs gap-1.5 border-indigo-500/40 text-indigo-700 hover:bg-indigo-500/10 dark:text-indigo-300"
                      >
                        <SparklesIcon className="h-3.5 w-3.5" />
                        {aiCopyBusy ? 'AI กำลังร่าง...' : 'AI ช่วยร่างคำอธิบาย'}
                      </Button>
                    </div>
                    <QuillEditor
                      value={form.description}
                      onChange={(val) => updateForm('description', val as any)}
                      placeholder="เขียนรายละเอียดกิจกรรม และจัดรูปแบบได้ที่นี่..."
                      onUploadImage={uploadDescriptionImage}
                    />
                  </div>
                )}

                {editSection === 'location' && (
                  <div className="grid grid-cols-12 gap-4">
                    <div className="col-span-12 grid gap-3 sm:grid-cols-2">
                      <div className="flex flex-col gap-1.5">
                        <Label className="text-xs">ห้อง / จุดจัดกิจกรรม (ที่ผู้เข้าร่วมเห็น)</Label>
                        <Input
                          value={form.venueRoom || ''}
                          maxLength={160}
                          placeholder="เช่น ห้อง SC1102 ชั้น 1 / ลานหน้าตึกฟักทอง"
                          onChange={(e) => updateForm('venueRoom', e.target.value)}
                        />
                        <p className="text-[11px] text-muted-foreground">แสดงเป็นสถานที่หลักบนหน้ากิจกรรม การ์ด และโปสเตอร์</p>
                      </div>
                      <div className="min-w-0">
                        <PlaceSearchInput
                          label="ตำแหน่งบนแผนที่ (ใช้ตรวจ GPS ตอนเช็กอิน)"
                          value={form.location || ''}
                            onChange={(address, lat, lng) => {
                              updateForm('location', address as any);
                              if (lat !== undefined && lng !== undefined) {
                                updateForm('latitude', lat as any);
                                updateForm('longitude', lng as any);
                              }
                            }}
                          />
                        </div>
                      </div>
                    <div className="col-span-12">
                      <GeofenceMap
                        center={{
                          lat: typeof form.latitude === 'number' ? form.latitude : 13.7563,
                          lng: typeof form.longitude === 'number' ? form.longitude : 100.5018,
                        }}
                        radius={form.checkInRadius || 100}
                        title="ปรับตำแหน่งกิจกรรม"
                        editable
                        onCenterChange={(pos) => {
                          updateForm('latitude', pos.lat as any);
                          updateForm('longitude', pos.lng as any);
                          void reverseGeocodeToPlaceName(pos.lat, pos.lng);
                        }}
                        onUseCurrentLocation={useCurrentLocation}
                      />
                    </div>
                    <div className="col-span-12">
                      <p className="mb-1 text-sm font-bold">รัศมีเช็คอิน (เมตร): {form.checkInRadius}</p>
                      <input
                        type="range"
                        className="w-full accent-primary"
                        value={form.checkInRadius}
                        onChange={(e) => updateForm('checkInRadius', Number(e.target.value) as any)}
                        step={10}
                        min={10}
                        max={2000}
                      />
                    </div>
                    {/* ระบบกันโกงตอนเช็กอิน (หน้าแก้ไขกิจกรรม) */}
                    <GeoGuardSettings className="col-span-12" value={geoGuardForm} onChange={(v) => updateForm('geoGuard', v)} />
                  </div>
                )}

                {editSection === 'schedule' && (
                  <div className="grid grid-cols-12 gap-4">
                    <div className="col-span-12 md:col-span-6 space-y-1">
                      <Label className="text-xs text-muted-foreground">วันที่และเวลาเริ่มต้น</Label>
                      <DayjsDateTimeInput
                        placeholder="วันที่และเวลาเริ่มต้น"
                        className="h-11"
                        value={form.startDateTime}
                        onChange={(value) => updateForm('startDateTime', value as any)}
                      />
                    </div>
                    <div className="col-span-12 md:col-span-6 space-y-1">
                      <Label className="text-xs text-muted-foreground">วันที่และเวลาสิ้นสุด</Label>
                      <DayjsDateTimeInput
                        placeholder="วันที่และเวลาสิ้นสุด"
                        className="h-11"
                        value={form.endDateTime}
                        onChange={(value) => updateForm('endDateTime', value as any)}
                      />
                    </div>
                    <div className="col-span-12 md:col-span-6 flex flex-col gap-1.5">
                      <Label>จำนวนสูงสุด (เว้นว่าง = ไม่จำกัด)</Label>
                      <Input
                        value={form.maxParticipants ?? ''}
                        onChange={(e) =>
                          updateForm(
                            'maxParticipants',
                            (e.target.value === '' ? undefined : Math.max(0, Number(e.target.value))) as any
                          )
                        }
                      />
                    </div>
                    <div className="col-span-12 flex flex-wrap gap-2 mt-2">
                      <Button
                        variant={form.isActive ? 'default' : 'outline'}
                        className={form.isActive ? 'bg-emerald-600 hover:bg-emerald-700 text-white' : ''}
                        onClick={() => updateForm('isActive', !form.isActive as any)}
                        size="sm"
                      >
                        {form.isActive ? 'สถานะ: เผยแพร่' : 'สถานะ: ฉบับร่าง'}
                      </Button>
                      <Button
                        variant={form.scanEnabled ? 'default' : 'outline'}
                        onClick={() => updateForm('scanEnabled', !form.scanEnabled as any)}
                        size="sm"
                      >
                        เปิดให้สแกน QR
                      </Button>
                      <Button
                        variant={form.requiresUniversityLogin ? 'secondary' : 'outline'}
                        onClick={() =>
                          updateForm('requiresUniversityLogin', !form.requiresUniversityLogin as any)
                        }
                        size="sm"
                      >
                        บังคับ Login มหาลัย
                      </Button>
                      <Button
                        variant={form.singleUserMode ? 'default' : 'outline'}
                        className={form.singleUserMode ? 'bg-primary hover:bg-primary/90 text-white' : ''}
                        onClick={() => updateForm('singleUserMode', !form.singleUserMode as any)}
                        size="sm"
                      >
                        Single-user mode
                      </Button>
                      <Button
                        variant={form.dynamicQREnabled ? 'default' : 'outline'}
                        className={form.dynamicQREnabled ? 'bg-amber-500 hover:bg-amber-600 text-white' : ''}
                        onClick={() => updateForm('dynamicQREnabled', !form.dynamicQREnabled as any)}
                        size="sm"
                      >
                        Dynamic QR
                      </Button>
                    </div>
                    {form.dynamicQREnabled && (
                      <div className="col-span-12 space-y-1.5">
                        <Label htmlFor="onsite-reg-point-edit">จุดลงทะเบียนหน้างาน (แสดงตอน QR หมดอายุ)</Label>
                        <Input
                          id="onsite-reg-point-edit"
                          value={form.onsiteRegistrationPoint}
                          onChange={(e) => updateForm('onsiteRegistrationPoint', e.target.value as any)}
                          placeholder="เช่น โต๊ะลงทะเบียน หน้าหอประชุม / จุดเช็กอิน ลานกิจกรรม"
                        />
                        <p className="text-xs text-muted-foreground">
                          ผู้เข้าร่วมที่สแกน QR เก่าจะเห็นข้อความให้ไปสแกนใหม่ที่จุดนี้ — ถ้าเว้นว่างจะใช้ชื่อสถานที่กิจกรรมแทน
                        </p>
                      </div>
                    )}
                    <ActivityAccessConfigurator
                      activityCode={form.activityCode}
                      requiresUniversityLogin={form.requiresUniversityLogin}
                      value={form.accessRules}
                      onChange={(next) => updateForm('accessRules', next)}
                    />
                  </div>
                )}

                {editSection === 'regcodes' && (
                  <div className="grid grid-cols-12 gap-4">{RegistrationSeriesSection()}</div>
                )}
                {editSection === 'sessions' && (
                  <div className="grid grid-cols-12 gap-4">{SessionsSection()}</div>
                )}
                {editSection === 'survey' && (
                  <div className="grid grid-cols-12 gap-4">{SurveyConfigSection()}</div>
                )}
                {editSection === 'files' && (
                  <div className="grid grid-cols-12 gap-4">{MainActivityFilesSection()}</div>
                )}
              </div>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* ===================== Activity Versions Dialog ===================== */}
      <Dialog
        open={openVersions}
        onOpenChange={(o) => {
          if (!o && !restoringVersionId) {
            closeCompareView();
            setOpenVersions(false);
          }
        }}
      >
        <DialogContent
          className={cn(
            'max-h-[85vh] overflow-hidden flex flex-col gap-0 p-0',
            comparingVersionId ? 'max-w-3xl' : 'max-w-lg'
          )}
        >
          <DialogHeader className="border-b border-border px-4 py-3 space-y-1 text-left">
            <DialogTitle className="flex items-center gap-2">
              <HistoryIcon className="h-5 w-5" />
              {comparingVersionId ? 'เปรียบเทียบกับปัจจุบัน' : 'ประวัติเวอร์ชัน'}
            </DialogTitle>
            <p className="text-xs text-muted-foreground">
              {comparingVersionId
                ? 'แสดงเฉพาะฟิลด์ที่ต่างจากสถานะที่บันทึกไว้ตอนนี้'
                : 'เลือกเวอร์ชันเพื่อเปรียบเทียบหรือย้อนกลับ — เก็บไว้สูงสุด 20 รายการล่าสุด'}
            </p>
          </DialogHeader>

          <div className="min-h-0 flex-1 overflow-y-auto p-3">
            {comparingVersionId ? (
              <div className="space-y-3">
                {compareMeta && (
                  <div className="rounded-xl border border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
                    เวอร์ชัน:{' '}
                    <span className="font-medium text-foreground">
                      {compareMeta.label || 'กิจกรรม'}
                    </span>
                    {compareMeta.savedAt && (
                      <> · {dayjs(compareMeta.savedAt).format('DD/MM/YYYY HH:mm:ss')}</>
                    )}
                    {typeof compareMeta.stateVersion !== 'undefined' &&
                      compareMeta.stateVersion !== null && (
                        <> · v{String(compareMeta.stateVersion).slice(0, 12)}</>
                      )}
                  </div>
                )}

                {compareLoading ? (
                  <div className="flex items-center justify-center gap-2 py-10 text-sm text-muted-foreground">
                    <Spinner size="sm" /> กำลังเปรียบเทียบ…
                  </div>
                ) : compareDiffs.length === 0 ? (
                  <div className="py-10 text-center text-sm text-muted-foreground">
                    ไม่มีความต่างจากปัจจุบัน
                  </div>
                ) : (
                  <div className="overflow-hidden rounded-xl border border-border">
                    <div className="grid grid-cols-[7.5rem_1fr_1fr] gap-0 border-b border-border bg-muted/50 text-[11px] font-medium text-muted-foreground">
                      <div className="px-3 py-2">ฟิลด์</div>
                      <div className="border-l border-border px-3 py-2">เวอร์ชันนี้</div>
                      <div className="border-l border-border px-3 py-2">ปัจจุบัน</div>
                    </div>
                    <ul className="divide-y divide-border">
                      {compareDiffs.map((row) => (
                        <li
                          key={row.key}
                          className="grid grid-cols-[7.5rem_1fr_1fr] gap-0 text-xs"
                        >
                          <div className="px-3 py-2.5 font-medium text-foreground/90">
                            {row.label}
                          </div>
                          <div className="border-l border-border bg-amber-50/60 px-3 py-2.5 text-amber-950 dark:bg-amber-950/20 dark:text-amber-100 break-words whitespace-pre-wrap">
                            {row.versionValue}
                          </div>
                          <div className="border-l border-border bg-emerald-50/60 px-3 py-2.5 text-emerald-950 dark:bg-emerald-950/20 dark:text-emerald-100 break-words whitespace-pre-wrap">
                            {row.currentValue}
                          </div>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            ) : versionsLoading ? (
              <ListSkeleton rows={3} className="py-2" />
            ) : versions.length === 0 ? (
              <div className="py-10 text-center text-sm text-muted-foreground">
                ยังไม่มีประวัติเวอร์ชัน — จะถูกสร้างเมื่อบันทึก/เผยแพร่ครั้งถัดไป
              </div>
            ) : (
              <ul className="space-y-2">
                {versions.map((v) => {
                  const when = v.savedAt
                    ? dayjs(v.savedAt).format('DD/MM/YYYY HH:mm:ss')
                    : 'ไม่ทราบเวลา';
                  const modeLabel =
                    v.mode === 'publish'
                      ? 'ก่อนเผยแพร่'
                      : v.mode === 'draft'
                        ? 'ก่อนบันทึกฉบับร่าง'
                        : v.mode === 'before_restore'
                          ? 'ก่อนย้อนเวอร์ชัน'
                          : v.mode;
                  return (
                    <li
                      key={v.id}
                      className="rounded-xl border border-border bg-card p-3 flex flex-col sm:flex-row sm:items-center gap-3"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium truncate">{v.label || 'กิจกรรม'}</p>
                        <p className="text-xs text-muted-foreground mt-0.5">{when}</p>
                        <div className="mt-1.5 flex flex-wrap gap-1.5">
                          <Badge variant="secondary" className="text-[10px]">{modeLabel}</Badge>
                          {typeof v.stateVersion !== 'undefined' && v.stateVersion !== null && (
                            <Badge variant="outline" className="text-[10px]">
                              v{String(v.stateVersion).slice(0, 12)}
                            </Badge>
                          )}
                        </div>
                      </div>
                      <div className="flex shrink-0 flex-wrap gap-2">
                        <Button
                          size="sm"
                          variant="ghost"
                          className="gap-1.5"
                          disabled={Boolean(restoringVersionId)}
                          onClick={() => handleCompareVersion(v)}
                        >
                          เปรียบเทียบ
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          className="gap-2"
                          disabled={Boolean(restoringVersionId)}
                          onClick={() => handleRestoreVersion(v.id)}
                        >
                          {restoringVersionId === v.id ? <Spinner size="sm" /> : <HistoryIcon className="h-4 w-4" />}
                          ย้อนกลับ
                        </Button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          <DialogFooter className="border-t border-border px-4 py-3 gap-2 sm:justify-between">
            {comparingVersionId ? (
              <>
                <Button
                  variant="outline"
                  onClick={closeCompareView}
                  disabled={Boolean(restoringVersionId) || compareLoading}
                >
                  กลับรายการ
                </Button>
                <div className="flex gap-2">
                  <Button
                    variant="outline"
                    onClick={() => {
                      closeCompareView();
                      setOpenVersions(false);
                    }}
                    disabled={Boolean(restoringVersionId)}
                  >
                    ปิด
                  </Button>
                  <Button
                    disabled={Boolean(restoringVersionId) || compareLoading}
                    onClick={() => comparingVersionId && handleRestoreVersion(comparingVersionId)}
                  >
                    {restoringVersionId === comparingVersionId ? (
                      <Spinner size="sm" className="mr-2" />
                    ) : null}
                    ย้อนเวอร์ชันนี้
                  </Button>
                </div>
              </>
            ) : (
              <Button variant="outline" onClick={() => setOpenVersions(false)} disabled={Boolean(restoringVersionId)}>
                ปิด
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ===================== AI Image Generation Dialog (แบนเนอร์) ===================== */}
      <AIImageDialog
        open={aiBannerOpen}
        onClose={() => setAiBannerOpen(false)}
        onUseImage={(file, objectUrl) => {
          updateForm('bannerFile', file as any);
          updateForm('bannerUrl', objectUrl as any);
          updateForm('bannerMode', 'image' as any);
        }}
        title="สร้างรูปภาพแบนเนอร์ด้วย AI"
        useButtonLabel="ใช้รูปภาพนี้เป็นแบนเนอร์"
        initialPrompt={aiBannerPrompt}
        initialRatio="widescreen_16_9"
      />
    </div>
  );
};


export default QRCodeAdminPanel;
