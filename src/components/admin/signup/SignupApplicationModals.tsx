'use client';

import React, { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Upload,
  UserPlus,
} from 'lucide-react';
import { enqueueSnackbar } from '@/lib/toast';
import { STUDENT_ID_RE } from '@/lib/rosterParse';
import {
  buildSignupImportTemplateHeaders,
  parseSignupRowsFromMatrix,
  parseSignupText,
  type ParsedSignupImportRow,
  type SignupImportError,
} from '@/lib/signupImport';
import type { SurveyAnswerValue } from '@/lib/surveyModel';
import { SurveyFields } from '@/components/activity/SurveyFields';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { CustomSelect } from '@/components/ui/custom-select';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import {
  api,
  downloadCsv,
  Field,
  Segmented,
  ToggleRow,
  type AdminForm,
  type AppStatus,
} from './shared';

export type NotAppliedStudent = {
  student_id: string;
  title: string | null;
  first_name: string;
  last_name: string;
  linked: boolean;
};

const APP_STATUS_OPTIONS: Array<{ value: AppStatus; label: string }> = [
  { value: 'approved', label: 'อนุมัติแล้ว' },
  { value: 'submitted', label: 'รอตรวจสอบ' },
  { value: 'rejected', label: 'ไม่ผ่าน' },
];

export function AddApplicationDialog({
  form,
  notApplied,
  prefill,
  onClose,
  onSaved,
}: {
  form: AdminForm;
  notApplied: NotAppliedStudent[];
  prefill?: NotAppliedStudent | null;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const defaultStatus: AppStatus = form.autoApprove === false ? 'submitted' : 'approved';
  const [title, setTitle] = useState(prefill?.title ?? '');
  const [firstName, setFirstName] = useState(prefill?.first_name ?? '');
  const [lastName, setLastName] = useState(prefill?.last_name ?? '');
  const [studentId, setStudentId] = useState(prefill?.student_id ?? '');
  const [email, setEmail] = useState(
    prefill?.student_id && STUDENT_ID_RE.test(prefill.student_id)
      ? `${prefill.student_id}@psu.ac.th`
      : ''
  );
  const [status, setStatus] = useState<AppStatus>(defaultStatus);
  const [attending, setAttending] = useState(true);
  const [checkedIn, setCheckedIn] = useState(false);
  const [overwrite, setOverwrite] = useState(false);
  const [adminNote, setAdminNote] = useState('');
  const [answers, setAnswers] = useState<Record<string, SurveyAnswerValue>>({});
  const [otherAnswers, setOtherAnswers] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  const pickFromRoster = (sid: string) => {
    const found = notApplied.find((r) => r.student_id === sid);
    if (!found) return;
    setStudentId(found.student_id);
    setTitle(found.title ?? '');
    setFirstName(found.first_name ?? '');
    setLastName(found.last_name ?? '');
    if (STUDENT_ID_RE.test(found.student_id)) {
      setEmail(`${found.student_id}@psu.ac.th`);
    }
  };

  const handleStudentIdChange = (next: string) => {
    const cleaned = next.trim();
    const prevAuto = STUDENT_ID_RE.test(studentId) ? `${studentId}@psu.ac.th` : '';
    setStudentId(next);
    if ((!email || email === prevAuto) && STUDENT_ID_RE.test(cleaned)) {
      setEmail(`${cleaned}@psu.ac.th`);
    }
  };

  const handleSave = async () => {
    if (!firstName.trim()) {
      enqueueSnackbar('กรุณากรอกชื่อผู้สมัคร', { variant: 'warning' });
      return;
    }
    setSaving(true);
    try {
      await api(`/api/admin/signup-forms/${form.id}/applications`, {
        method: 'POST',
        body: JSON.stringify({
          title: title.trim(),
          firstName: firstName.trim(),
          lastName: lastName.trim(),
          studentId: studentId.trim(),
          email: email.trim(),
          status,
          attending,
          checkedIn,
          overwrite,
          adminNote: adminNote.trim(),
          answers,
          otherAnswers,
        }),
      });
      enqueueSnackbar('บันทึกข้อมูลผู้ลงทะเบียนเพิ่มเติมเรียบร้อยแล้ว', { variant: 'success' });
      await onSaved();
    } catch (e: unknown) {
      enqueueSnackbar(e instanceof Error ? e.message : 'บันทึกข้อมูลไม่สำเร็จ', {
        variant: 'error',
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && !saving && onClose()}>
      <DialogContent className="flex max-h-[88vh] max-w-2xl flex-col gap-0 overflow-hidden rounded-3xl p-0">
        <DialogHeader className="border-b border-border px-6 py-4">
          <DialogTitle className="flex items-center gap-2">
            <UserPlus className="h-5 w-5 text-primary" />
            บันทึกข้อมูลผู้ลงทะเบียนเพิ่มเติม
          </DialogTitle>
          <DialogDescription>
            เพิ่มผู้ลงทะเบียนเข้าฟอร์ม &ldquo;{form.title}&rdquo; — เมื่อนักศึกษาล็อกอินด้วยบัญชี ม.อ. ระบบจะผูกข้อมูลและบัตรเข้างานให้อัตโนมัติ
          </DialogDescription>
        </DialogHeader>

        <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5">
          {notApplied.length > 0 && !prefill && (
            <div className="rounded-2xl border border-primary/25 bg-primary/[0.04] p-4">
              <Field label={`เลือกดึงชื่อจากรายชื่อที่ยังไม่สมัคร (${notApplied.length} คน)`}>
                <CustomSelect
                  portal={false}
                  size="sm"
                  searchable
                  searchPlaceholder="พิมพ์รหัสหรือชื่อนักศึกษา..."
                  placeholder="— เลือกนักศึกษาเพื่อกรอกข้อมูลอัตโนมัติ (ไม่บังคับ) —"
                  value={studentId && notApplied.some((r) => r.student_id === studentId) ? studentId : ''}
                  onChange={pickFromRoster}
                  options={notApplied.slice(0, 500).map((r) => ({
                    value: r.student_id,
                    label: `${r.student_id} · ${r.title ?? ''}${r.first_name} ${r.last_name}`.trim(),
                  }))}
                />
              </Field>
            </div>
          )}

          {/* ข้อมูลส่วนตัว */}
          <div className="space-y-3">
            <p className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
              ข้อมูลผู้ลงทะเบียน
            </p>
            <div className="grid gap-3 sm:grid-cols-12">
              <Field label="คำนำหน้า" className="sm:col-span-3">
                <Input
                  value={title}
                  maxLength={30}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="นาย/นางสาว"
                />
              </Field>
              <Field label="ชื่อ *" className="sm:col-span-4">
                <Input
                  value={firstName}
                  maxLength={100}
                  onChange={(e) => setFirstName(e.target.value)}
                  placeholder="ชื่อจริง"
                />
              </Field>
              <Field label="นามสกุล" className="sm:col-span-5">
                <Input
                  value={lastName}
                  maxLength={100}
                  onChange={(e) => setLastName(e.target.value)}
                  placeholder="นามสกุล"
                />
              </Field>
              <Field label="รหัสนักศึกษา" className="sm:col-span-5">
                <Input
                  value={studentId}
                  maxLength={30}
                  onChange={(e) => handleStudentIdChange(e.target.value)}
                  placeholder="6910210000"
                />
              </Field>
              <Field label="อีเมล" className="sm:col-span-7">
                <Input
                  type="email"
                  value={email}
                  maxLength={160}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="6910210000@psu.ac.th"
                />
              </Field>
            </div>
          </div>

          {/* สถานะ & RSVP & เช็กอิน */}
          <div className="space-y-3 rounded-2xl border border-border bg-muted/25 p-4">
            <p className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
              สถานะและการเข้าร่วม
            </p>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="สถานะใบสมัคร">
                <CustomSelect
                  portal={false}
                  size="sm"
                  value={status}
                  onChange={(v) => setStatus(v as AppStatus)}
                  options={APP_STATUS_OPTIONS}
                />
              </Field>
              {form.rsvpEnabled && (
                <Field label="การตอบรับเข้าร่วม (RSVP)">
                  <Segmented<'yes' | 'no'>
                    value={attending ? 'yes' : 'no'}
                    onChange={(v) => setAttending(v === 'yes')}
                    options={[
                      { value: 'yes', label: 'เข้าร่วม' },
                      { value: 'no', label: 'ไม่เข้าร่วม' },
                    ]}
                  />
                </Field>
              )}
            </div>
            <ToggleRow
              title="บันทึกเช็กอินหน้างานแล้ว"
              description="เปิดหากผู้สมัครมาลงทะเบียนหน้างานจริงแล้ว"
              checked={checkedIn}
              onChange={setCheckedIn}
            />
            <ToggleRow
              title="อัปเดตข้อมูลทับหากเคยสมัครไว้แล้ว"
              description="หากรหัสหรืออีเมลนี้มีอยู่ในระบบแล้ว ให้เขียนทับด้วยข้อมูลใหม่แทนการแจ้งเตือนซ้ำ"
              checked={overwrite}
              onChange={setOverwrite}
            />
            <Field label="หมายเหตุแอดมิน (เห็นเฉพาะแอดมิน)">
              <Input
                value={adminNote}
                maxLength={500}
                onChange={(e) => setAdminNote(e.target.value)}
                placeholder="เช่น ลงทะเบียนเพิ่มหน้างาน / ส่งข้อมูลทาง LINE..."
                className="bg-background"
              />
            </Field>
          </div>

          {/* คำถามเพิ่มเติมของฟอร์ม */}
          {form.form.questions.length > 0 && (
            <div className="space-y-3">
              <p className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
                คำตอบเพิ่มเติมในฟอร์ม ({form.form.questions.length} ข้อ · ไม่บังคับสำหรับแอดมิน)
              </p>
              <SurveyFields
                questions={form.form.questions}
                answers={answers}
                otherAnswers={otherAnswers}
                onChange={(qId, val) => {
                  setAnswers((prev) => {
                    const next = { ...prev };
                    if (val === undefined) delete next[qId];
                    else next[qId] = val;
                    return next;
                  });
                }}
                onOtherChange={(qId, val) =>
                  setOtherAnswers((prev) => ({ ...prev, [qId]: val }))
                }
                disabled={saving}
              />
            </div>
          )}
        </div>

        <DialogFooter className="border-t border-border px-6 py-4">
          <Button variant="ghost" onClick={onClose} disabled={saving}>
            ยกเลิก
          </Button>
          <Button
            onClick={() => void handleSave()}
            disabled={saving || !firstName.trim()}
            className="motion-trigger"
          >
            <UserPlus className="h-4 w-4" />
            {saving ? 'กำลังบันทึก…' : 'บันทึกผู้ลงทะเบียน'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function ImportApplicationsDialog({
  form,
  onClose,
  onImported,
}: {
  form: AdminForm;
  onClose: () => void;
  onImported: () => Promise<void>;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [pasteText, setPasteText] = useState('');
  const [fileRows, setFileRows] = useState<ParsedSignupImportRow[] | null>(null);
  const [fileErrors, setFileErrors] = useState<SignupImportError[]>([]);
  const [fileName, setFileName] = useState('');
  const [defaultStatus, setDefaultStatus] = useState<AppStatus>(
    form.autoApprove === false ? 'submitted' : 'approved'
  );
  const [markCheckedIn, setMarkCheckedIn] = useState(false);
  const [updateExisting, setUpdateExisting] = useState(true);
  const [importing, setImporting] = useState(false);

  const pastedResult = useMemo(
    () => parseSignupText(pasteText, form.form.questions),
    [pasteText, form.form.questions]
  );

  const activeRows = fileRows ?? pastedResult.rows;
  const activeErrors = fileRows ? fileErrors : pastedResult.errors;

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const lower = file.name.toLowerCase();
      if (lower.endsWith('.csv') || lower.endsWith('.tsv') || lower.endsWith('.txt')) {
        const text = await file.text();
        const parsed = parseSignupText(text, form.form.questions);
        setFileRows(parsed.rows);
        setFileErrors(parsed.errors);
        setFileName(file.name);
        setPasteText('');
      } else {
        const XLSX = await import('xlsx');
        const buf = await file.arrayBuffer();
        const wb = XLSX.read(buf, { type: 'array' });
        const sheetName = wb.SheetNames[0];
        if (!sheetName) throw new Error('ไม่พบชีตข้อมูลในไฟล์ Excel');
        const sheet = wb.Sheets[sheetName];
        const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: '' });
        const parsed = parseSignupRowsFromMatrix(matrix, form.form.questions);
        setFileRows(parsed.rows);
        setFileErrors(parsed.errors);
        setFileName(file.name);
        setPasteText('');
      }
    } catch (err: unknown) {
      enqueueSnackbar(
        err instanceof Error ? `อ่านไฟล์ไม่สำเร็จ: ${err.message}` : 'อ่านไฟล์ไม่สำเร็จ',
        { variant: 'error' }
      );
    }
  };

  const handleDownloadTemplate = () => {
    const headers = buildSignupImportTemplateHeaders(form.form.questions);
    const sample = [
      '6910210001',
      'นาย',
      'สมชาย',
      'ใจดี',
      '6910210001@psu.ac.th',
      ...form.form.questions.map(() => ''),
      'ลงทะเบียนเพิ่มเติม',
    ];
    downloadCsv(`template_${form.slug}.csv`, [headers, sample]);
  };

  const handleImport = async () => {
    if (activeRows.length === 0) return;
    setImporting(true);
    try {
      const items = activeRows.map((r) => ({
        studentId: r.studentId,
        title: r.title,
        firstName: r.firstName,
        lastName: r.lastName,
        email: r.email,
        attending: r.attending,
        checkedIn: markCheckedIn || r.checkedIn,
        status: r.status ?? defaultStatus,
        adminNote: r.adminNote,
        answers: r.answers,
        otherAnswers: r.otherAnswers,
      }));

      const res = await api<{
        created: number;
        updated: number;
        skipped: number;
        errors: Array<{ index: number; label: string; error: string }>;
      }>(`/api/admin/signup-forms/${form.id}/applications`, {
        method: 'POST',
        body: JSON.stringify({ items, updateExisting }),
      });

      const parts = [
        res.created > 0 ? `เพิ่มใหม่ ${res.created} คน` : null,
        res.updated > 0 ? `อัปเดต ${res.updated} คน` : null,
        res.skipped > 0 ? `ข้ามซ้ำ ${res.skipped} คน` : null,
      ].filter(Boolean);
      enqueueSnackbar(
        parts.length > 0 ? `นำเข้าสำเร็จ: ${parts.join(' · ')}` : 'ไม่มีรายการที่เปลี่ยนแปลง',
        { variant: 'success' }
      );
      await onImported();
    } catch (e: unknown) {
      enqueueSnackbar(e instanceof Error ? e.message : 'นำเข้าข้อมูลไม่สำเร็จ', {
        variant: 'error',
      });
    } finally {
      setImporting(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && !importing && onClose()}>
      <DialogContent className="flex max-h-[88vh] max-w-3xl flex-col gap-0 overflow-hidden rounded-3xl p-0">
        <DialogHeader className="border-b border-border px-6 py-4">
          <DialogTitle className="flex items-center gap-2">
            <FileSpreadsheet className="h-5 w-5 text-emerald-600" />
            นำเข้ารายชื่อผู้ลงทะเบียนจาก Excel / CSV
          </DialogTitle>
          <DialogDescription>
            อัปโหลดไฟล์ <code>.xlsx</code>, <code>.xls</code>, <code>.csv</code> หรือคัดลอกจาก Excel/Google Sheets มาวางลงด้านล่างได้ทันที (รองรับคอลัมน์คำถามของฟอร์มนี้ด้วย)
          </DialogDescription>
        </DialogHeader>

        <div className="flex-1 space-y-4 overflow-y-auto px-6 py-5">
          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={fileRef}
              type="file"
              accept=".xlsx,.xls,.csv,.tsv,.txt"
              onChange={(e) => void handleFileChange(e)}
              className="hidden"
            />
            <Button
              type="button"
              variant="outline"
              onClick={() => fileRef.current?.click()}
              disabled={importing}
            >
              <Upload className="h-4 w-4" />
              เลือกไฟล์ Excel / CSV
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={handleDownloadTemplate}
              className="text-emerald-600 hover:text-emerald-700"
            >
              <Download className="h-4 w-4" />
              ดาวน์โหลดไฟล์ตัวอย่าง CSV (ตรงคำถามฟอร์มนี้)
            </Button>
            {fileName && (
              <Badge variant="secondary" className="gap-1.5">
                {fileName}
                <button
                  type="button"
                  onClick={() => {
                    setFileRows(null);
                    setFileErrors([]);
                    setFileName('');
                  }}
                  className="ml-1 cursor-pointer opacity-70 hover:opacity-100"
                >
                  ×
                </button>
              </Badge>
            )}
          </div>

          {!fileRows && (
            <Field label="หรือวางรายชื่อหลายบรรทัด (รองรับทั้งแบบมีหัวตารางจาก Excel และแบบ 6910210001 นายสมชาย ใจดี)">
              <Textarea
                rows={5}
                value={pasteText}
                onChange={(e) => setPasteText(e.target.value)}
                placeholder={'6910210001 นายสมชาย ใจดี\n6910210002 นางสาวสมหญิง รักเรียน'}
                className="font-mono text-xs"
              />
            </Field>
          )}

          {/* ตัวเลือกการนำเข้า */}
          <div className="grid gap-3 rounded-2xl border border-border bg-muted/25 p-4 sm:grid-cols-2">
            <Field label="สถานะเริ่มต้นสำหรับผู้สมัครที่นำเข้า">
              <CustomSelect
                portal={false}
                size="sm"
                value={defaultStatus}
                onChange={(v) => setDefaultStatus(v as AppStatus)}
                options={APP_STATUS_OPTIONS}
              />
            </Field>
            <div className="space-y-2">
              <ToggleRow
                title="อัปเดตข้อมูลทับหากมีรหัส/อีเมลซ้ำ"
                description="ปิดไว้หากต้องการข้ามคนเดิม"
                checked={updateExisting}
                onChange={setUpdateExisting}
              />
              <ToggleRow
                title="ทำเครื่องหมายเช็กอินแล้วทั้งหมด"
                description="บันทึกเวลาเช็กอินให้ทุกคนที่นำเข้า"
                checked={markCheckedIn}
                onChange={setMarkCheckedIn}
              />
            </div>
          </div>

          {/* ผลการวิเคราะห์ตัวอย่างก่อนบันทึก */}
          {(activeRows.length > 0 || activeErrors.length > 0) && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <Badge variant="success" className="gap-1">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  พร้อมนำเข้า {activeRows.length} คน
                </Badge>
                {activeErrors.length > 0 && (
                  <Badge variant="destructive" className="gap-1">
                    <AlertCircle className="h-3.5 w-3.5" />
                    ข้ามแถวไม่สมบูรณ์ {activeErrors.length} แถว
                  </Badge>
                )}
              </div>

              {activeRows.length > 0 && (
                <div className="max-h-52 overflow-auto rounded-2xl border border-border">
                  <table className="w-full text-left text-xs">
                    <thead className="sticky top-0 bg-muted/80 backdrop-blur-sm">
                      <tr className="border-b border-border">
                        <th className="px-3 py-2 font-bold">รหัส</th>
                        <th className="px-3 py-2 font-bold">ชื่อ-นามสกุล</th>
                        <th className="px-3 py-2 font-bold">อีเมล</th>
                        <th className="px-3 py-2 font-bold">คำตอบเพิ่มเติม</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {activeRows.slice(0, 50).map((r) => (
                        <tr key={`${r.rowNumber}-${r.studentId}-${r.firstName}`}>
                          <td className="px-3 py-1.5 font-mono text-muted-foreground">
                            {r.studentId || '—'}
                          </td>
                          <td className="px-3 py-1.5 font-medium">
                            {r.title}
                            {r.firstName} {r.lastName}
                          </td>
                          <td className="px-3 py-1.5 text-muted-foreground">{r.email || '—'}</td>
                          <td className="px-3 py-1.5 text-muted-foreground">
                            {Object.keys(r.answers).length > 0
                              ? `${Object.keys(r.answers).length} ข้อ`
                              : '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {activeRows.length > 50 && (
                    <p className="border-t border-border bg-muted/30 px-3 py-1.5 text-center text-[11px] text-muted-foreground">
                      แสดงตัวอย่าง 50 รายการแรก จากทั้งหมด {activeRows.length} รายการ
                    </p>
                  )}
                </div>
              )}

              {activeErrors.length > 0 && (
                <Alert variant="warning">
                  <AlertDescription className="max-h-28 space-y-1 overflow-y-auto text-xs">
                    {activeErrors.slice(0, 10).map((er) => (
                      <div key={er.rowNumber}>
                        <strong>แถว {er.rowNumber}:</strong> {er.reason} ({er.raw.slice(0, 60)})
                      </div>
                    ))}
                  </AlertDescription>
                </Alert>
              )}
            </div>
          )}
        </div>

        <DialogFooter className="border-t border-border px-6 py-4">
          <Button variant="ghost" onClick={onClose} disabled={importing}>
            ยกเลิก
          </Button>
          <Button
            onClick={() => void handleImport()}
            disabled={importing || activeRows.length === 0}
            className="motion-trigger"
          >
            <Upload className="h-4 w-4" />
            {importing ? 'กำลังนำเข้า…' : `บันทึกทั้งหมด ${activeRows.length} คน`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
