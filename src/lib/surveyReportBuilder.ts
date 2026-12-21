/**
 * สร้างรายงานสรุปผลแบบประเมินโครงการ (สำหรับพิมพ์/บันทึก PDF และดาวน์โหลดเป็น Word .doc)
 * ฟังก์ชันบริสุทธิ์ — ใช้ได้ทั้งฝั่งเบราว์เซอร์และ unit tests
 */
import {
  formatAnswerForDisplay,
  getLikertConfig,
  isLikertInput,
  isOptionInput,
  normalizeQuestionType,
  type SurveyAnswerValue,
  type SurveyQuestion,
} from './surveyModel.ts';

export interface SurveyReportAiSummary {
  headline?: string;
  executiveSummary?: string;
  strengths?: string[];
  improvements?: string[];
  actionItems?: string[];
  sentiment?: { positive: number; neutral: number; negative: number };
  model?: string;
}

export interface SurveyReportInput {
  activityName: string;
  activityCode: string;
  location?: string;
  department?: string;
  totalAttendees?: number;
  questions: readonly SurveyQuestion[];
  responses: ReadonlyArray<{
    answers: Record<string, SurveyAnswerValue>;
    otherAnswers?: Record<string, string>;
    submittedAt?: Date | string;
  }>;
  aiSummary?: SurveyReportAiSummary | null;
  generatedAt?: Date;
}

export interface LikertStatRow {
  question: string;
  count: number;
  mean: number;
  sd: number;
  maxScale: number;
  interpretation: string;
}

export interface ChoiceStatBlock {
  question: string;
  answered: number;
  items: Array<{ label: string; count: number; pct: number }>;
}

export interface TextFeedbackBlock {
  question: string;
  comments: string[];
}

export interface SurveyReportStats {
  totalResponses: number;
  totalAttendees: number;
  responseRatePct: number | null;
  overallMean: number | null;
  overallInterpretation: string | null;
  likertRows: LikertStatRow[];
  choiceBlocks: ChoiceStatBlock[];
  textBlocks: TextFeedbackBlock[];
}

/** แปลผลค่าเฉลี่ยตามเกณฑ์ 5 ระดับมาตรฐานมหาวิทยาลัยไทย */
export function interpretLikertMean(mean: number, maxScale = 5): string {
  const normalized5 = maxScale === 5 ? mean : (mean / Math.max(1, maxScale)) * 5;
  if (normalized5 >= 4.5) return 'มากที่สุด';
  if (normalized5 >= 3.5) return 'มาก';
  if (normalized5 >= 2.5) return 'ปานกลาง';
  if (normalized5 >= 1.5) return 'น้อย';
  return 'น้อยที่สุด';
}

export function computeSurveyReportStats(input: SurveyReportInput): SurveyReportStats {
  const totalResponses = input.responses.length;
  const totalAttendees = Math.max(0, Number(input.totalAttendees || 0));
  const responseRatePct =
    totalAttendees > 0 ? Math.min(100, Number(((totalResponses / totalAttendees) * 100).toFixed(1))) : null;

  const likertRows: LikertStatRow[] = [];
  const choiceBlocks: ChoiceStatBlock[] = [];
  const textBlocks: TextFeedbackBlock[] = [];

  for (const q of input.questions) {
    const qType = normalizeQuestionType(q.type);
    if (isLikertInput(q.type)) {
      const cfg = getLikertConfig(q);
      const maxScale = (cfg.startFrom ?? 1) + cfg.levels - 1;
      const nums: number[] = [];
      for (const r of input.responses) {
        const n = Number(r.answers?.[q.id]);
        if (Number.isFinite(n)) nums.push(n);
      }
      if (nums.length > 0) {
        const mean = nums.reduce((a, b) => a + b, 0) / nums.length;
        const variance = nums.reduce((a, b) => a + (b - mean) ** 2, 0) / nums.length;
        const sd = Math.sqrt(variance);
        likertRows.push({
          question: q.question,
          count: nums.length,
          mean: Number(mean.toFixed(2)),
          sd: Number(sd.toFixed(2)),
          maxScale,
          interpretation: interpretLikertMean(mean, maxScale),
        });
      }
    } else if (isOptionInput(q.type)) {
      const counts = new Map<string, number>();
      let answered = 0;
      for (const r of input.responses) {
        const raw = r.answers?.[q.id];
        if (raw === undefined || raw === null || raw === '') continue;
        answered++;
        const arr = Array.isArray(raw) ? raw : [raw];
        for (const item of arr) {
          const label =
            item === '__other__'
              ? `อื่น ๆ (${String(r.otherAnswers?.[q.id] || '').trim() || 'ไม่ระบุ'})`
              : item === '__none__'
                ? 'ไม่มี'
                : String(item);
          counts.set(label, (counts.get(label) || 0) + 1);
        }
      }
      if (answered > 0) {
        const items = [...counts.entries()]
          .sort((a, b) => b[1] - a[1])
          .map(([label, count]) => ({
            label,
            count,
            pct: Number(((count / answered) * 100).toFixed(1)),
          }));
        choiceBlocks.push({ question: q.question, answered, items });
      }
    } else if (qType === 'text' || qType === 'textarea') {
      const comments: string[] = [];
      for (const r of input.responses) {
        const txt = formatAnswerForDisplay(q, r.answers?.[q.id], r.otherAnswers?.[q.id]).trim();
        if (txt && txt.length >= 2 && !/^(-|ไม่มี|ไม่|n\/a|\.+)$/i.test(txt)) {
          comments.push(txt);
        }
      }
      if (comments.length > 0) {
        textBlocks.push({ question: q.question, comments });
      }
    }
  }

  const overallMean =
    likertRows.length > 0
      ? Number((likertRows.reduce((s, r) => s + r.mean, 0) / likertRows.length).toFixed(2))
      : null;
  const overallInterpretation = overallMean != null ? interpretLikertMean(overallMean, 5) : null;

  return {
    totalResponses,
    totalAttendees,
    responseRatePct,
    overallMean,
    overallInterpretation,
    likertRows,
    choiceBlocks,
    textBlocks,
  };
}

function esc(s: string | number | null | undefined): string {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function buildChoiceSvgChart(block: ChoiceStatBlock): string {
  const rows = block.items.slice(0, 8);
  const barW = 280;
  const rowH = 26;
  const h = rows.length * rowH + 12;
  const svgRows = rows
    .map((item, idx) => {
      const y = idx * rowH + 6;
      const w = Math.max(4, Math.round((item.pct / 100) * barW));
      const shortLabel = item.label.length > 34 ? `${item.label.slice(0, 33)}…` : item.label;
      return `
        <text x="0" y="${y + 14}" font-size="11" fill="#1e293b">${esc(shortLabel)}</text>
        <rect x="210" y="${y + 3}" width="${barW}" height="14" rx="4" fill="#f1f5f9" />
        <rect x="210" y="${y + 3}" width="${w}" height="14" rx="4" fill="#2563eb" />
        <text x="${218 + barW}" y="${y + 14}" font-size="11" font-weight="600" fill="#0f172a">${item.count} (${item.pct}%)</text>
      `;
    })
    .join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="580" height="${h}" viewBox="0 0 580 ${h}" style="max-width:100%;height:auto;display:block;margin-top:6px;">${svgRows}</svg>`;
}

/** สร้าง HTML รายงานสรุปผลโครงการพร้อมพิมพ์เป็น PDF */
export function buildSurveyReportHtml(input: SurveyReportInput, opts: { forWord?: boolean } = {}): string {
  const stats = computeSurveyReportStats(input);
  const now = input.generatedAt ?? new Date();
  const dateLabel = new Intl.DateTimeFormat('th-TH', {
    timeZone: 'Asia/Bangkok',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(now);

  const ai = input.aiSummary;
  const aiBlock = ai?.executiveSummary
    ? `
      <section class="card ai-box">
        <h2>บทสรุปผู้บริหารโดย AI ${ai.model ? `<span class="pill">${esc(ai.model)}</span>` : ''}</h2>
        ${ai.headline ? `<p class="headline">${esc(ai.headline)}</p>` : ''}
        <p>${esc(ai.executiveSummary)}</p>
        <div class="grid3">
          <div>
            <h3>จุดเด่นที่ได้รับคำชม</h3>
            <ul>${(ai.strengths || []).map((s) => `<li>${esc(s)}</li>`).join('') || '<li>—</li>'}</ul>
          </div>
          <div>
            <h3>ประเด็นที่ควรปรับปรุง</h3>
            <ul>${(ai.improvements || []).map((s) => `<li>${esc(s)}</li>`).join('') || '<li>—</li>'}</ul>
          </div>
          <div>
            <h3>ข้อเสนอแนะเชิงปฏิบัติ</h3>
            <ul>${(ai.actionItems || []).map((s) => `<li>${esc(s)}</li>`).join('') || '<li>—</li>'}</ul>
          </div>
        </div>
      </section>
    `
    : '';

  const likertSection = stats.likertRows.length
    ? `
      <section class="card">
        <h2>ผลการประเมินระดับความพึงพอใจ (ค่าเฉลี่ย และส่วนเบี่ยงเบนมาตรฐาน)</h2>
        <table>
          <thead>
            <tr>
              <th style="width:6%;text-align:center;">ที่</th>
              <th>ประเด็นการประเมิน</th>
              <th style="width:10%;text-align:center;">จำนวน</th>
              <th style="width:12%;text-align:center;">ค่าเฉลี่ย (x̄)</th>
              <th style="width:12%;text-align:center;">S.D.</th>
              <th style="width:16%;text-align:center;">แปลความหมาย</th>
            </tr>
          </thead>
          <tbody>
            ${stats.likertRows
              .map(
                (r, idx) => `
              <tr>
                <td style="text-align:center;">${idx + 1}</td>
                <td>${esc(r.question)}</td>
                <td style="text-align:center;">${r.count}</td>
                <td style="text-align:center;font-weight:700;">${r.mean.toFixed(2)}</td>
                <td style="text-align:center;">${r.sd.toFixed(2)}</td>
                <td style="text-align:center;font-weight:600;">${esc(r.interpretation)}</td>
              </tr>`
              )
              .join('')}
            ${
              stats.overallMean != null
                ? `<tr class="total-row">
                    <td colspan="3" style="text-align:right;font-weight:700;">ค่าเฉลี่ยรวมทุกด้าน</td>
                    <td style="text-align:center;font-weight:800;">${stats.overallMean.toFixed(2)}</td>
                    <td style="text-align:center;">—</td>
                    <td style="text-align:center;font-weight:800;">${esc(stats.overallInterpretation)}</td>
                  </tr>`
                : ''
            }
          </tbody>
        </table>
        <p class="footnote">เกณฑ์แปลความหมาย: 4.50–5.00 = มากที่สุด · 3.50–4.49 = มาก · 2.50–3.49 = ปานกลาง · 1.50–2.49 = น้อย · 1.00–1.49 = น้อยที่สุด</p>
      </section>
    `
    : '';

  const choiceSection = stats.choiceBlocks.length
    ? `
      <section class="card">
        <h2>สรุปคำถามแบบเลือกตอบ</h2>
        ${stats.choiceBlocks
          .map(
            (b, idx) => `
          <div class="sub-block">
            <h3>${idx + 1}. ${esc(b.question)} <span class="muted">(ผู้ตอบ ${b.answered} คน)</span></h3>
            ${opts.forWord ? '' : buildChoiceSvgChart(b)}
            <table style="margin-top:6px;">
              <thead><tr><th>ตัวเลือก</th><th style="width:18%;text-align:center;">จำนวน (คน)</th><th style="width:18%;text-align:center;">ร้อยละ</th></tr></thead>
              <tbody>
                ${b.items
                  .map(
                    (it) =>
                      `<tr><td>${esc(it.label)}</td><td style="text-align:center;">${it.count}</td><td style="text-align:center;">${it.pct.toFixed(1)}%</td></tr>`
                  )
                  .join('')}
              </tbody>
            </table>
          </div>`
          )
          .join('')}
      </section>
    `
    : '';

  const textSection = stats.textBlocks.length
    ? `
      <section class="card">
        <h2>ข้อเสนอแนะและความคิดเห็นเพิ่มเติมจากผู้เข้าร่วม</h2>
        ${stats.textBlocks
          .map(
            (b) => `
          <div class="sub-block">
            <h3>${esc(b.question)} <span class="muted">(${b.comments.length} ความเห็น)</span></h3>
            <ol class="comment-list">
              ${b.comments.slice(0, 80).map((c) => `<li>${esc(c)}</li>`).join('')}
            </ol>
          </div>`
          )
          .join('')}
      </section>
    `
    : '';

  const wordNs = opts.forWord
    ? ' xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40"'
    : '';

  return `<!DOCTYPE html>
<html lang="th"${wordNs}>
<head>
  <meta charset="utf-8" />
  <title>รายงานสรุปผลแบบประเมิน — ${esc(input.activityName)}</title>
  <style>
    @page { size: A4; margin: 16mm 14mm; }
    body { font-family: 'Sarabun', 'TH Sarabun New', 'Segoe UI', sans-serif; color: #0f172a; line-height: 1.55; font-size: 13px; margin: 0; padding: 20px; background: #fff; }
    .report-header { border-bottom: 2px solid #1e3a5f; padding-bottom: 12px; margin-bottom: 16px; }
    .report-header h1 { margin: 0 0 4px; font-size: 20px; color: #1e3a5f; }
    .meta-line { color: #475569; font-size: 12px; margin: 2px 0; }
    .kpi-grid { display: flex; gap: 10px; margin: 14px 0 18px; flex-wrap: wrap; }
    .kpi { flex: 1; min-width: 130px; border: 1px solid #cbd5e1; border-radius: 8px; padding: 10px 12px; background: #f8fafc; }
    .kpi .k-label { font-size: 11px; color: #64748b; }
    .kpi .k-val { font-size: 19px; font-weight: 800; color: #0f172a; margin-top: 2px; }
    .card { margin-bottom: 18px; page-break-inside: avoid; }
    .ai-box { border: 1px solid #c7d2fe; background: #eef2ff; border-radius: 10px; padding: 12px 14px; }
    h2 { font-size: 15px; color: #1e3a5f; margin: 0 0 8px; border-left: 4px solid #2563eb; padding-left: 8px; }
    h3 { font-size: 13px; color: #1e293b; margin: 8px 0 4px; }
    .headline { font-weight: 700; color: #1e3a8a; margin: 4px 0 6px; }
    .pill { display: inline-block; font-size: 10px; background: #e0e7ff; color: #3730a3; padding: 1px 6px; border-radius: 99px; font-weight: 600; vertical-align: middle; }
    .grid3 { display: flex; gap: 12px; margin-top: 8px; }
    .grid3 > div { flex: 1; background: #fff; border: 1px solid #e2e8f0; border-radius: 8px; padding: 8px 10px; }
    ul, ol { margin: 4px 0 0 18px; padding: 0; }
    li { margin-bottom: 3px; }
    table { width: 100%; border-collapse: collapse; font-size: 12px; }
    th, td { border: 1px solid #cbd5e1; padding: 6px 8px; vertical-align: top; }
    th { background: #1e293b; color: #fff; font-weight: 700; }
    .total-row td { background: #e2e8f0; }
    .sub-block { margin-bottom: 12px; }
    .muted { color: #64748b; font-weight: 400; font-size: 11px; }
    .footnote { font-size: 11px; color: #64748b; margin-top: 6px; }
    .no-print { margin-bottom: 14px; display: flex; gap: 8px; }
    .print-btn { background: #1e3a5f; color: #fff; border: 0; border-radius: 8px; padding: 8px 16px; font-weight: 700; cursor: pointer; }
    @media print { .no-print { display: none !important; } body { padding: 0; } }
  </style>
</head>
<body>
  ${opts.forWord ? '' : '<div class="no-print"><button class="print-btn" onclick="window.print()">พิมพ์ / บันทึกเป็น PDF</button></div>'}
  <header class="report-header">
    <h1>รายงานสรุปผลแบบประเมินโครงการ</h1>
    <div class="meta-line"><strong>โครงการ/กิจกรรม:</strong> ${esc(input.activityName)} (รหัส: ${esc(input.activityCode)})</div>
    ${input.location ? `<div class="meta-line"><strong>สถานที่จัดกิจกรรม:</strong> ${esc(input.location)}</div>` : ''}
    ${input.department ? `<div class="meta-line"><strong>หน่วยงาน/สังกัด:</strong> ${esc(input.department)}</div>` : ''}
    <div class="meta-line"><strong>จัดทำรายงานเมื่อ:</strong> ${esc(dateLabel)} น.</div>
  </header>

  <section class="kpi-grid">
    <div class="kpi"><div class="k-label">ผู้ตอบแบบประเมิน</div><div class="k-val">${stats.totalResponses} คน</div></div>
    ${stats.totalAttendees > 0 ? `<div class="kpi"><div class="k-label">ผู้เข้าร่วมกิจกรรม</div><div class="k-val">${stats.totalAttendees} คน</div></div>` : ''}
    ${stats.responseRatePct != null ? `<div class="kpi"><div class="k-label">อัตราการตอบกลับ</div><div class="k-val">${stats.responseRatePct}%</div></div>` : ''}
    ${stats.overallMean != null ? `<div class="kpi"><div class="k-label">ความพึงพอใจเฉลี่ยรวม</div><div class="k-val">${stats.overallMean.toFixed(2)} (${esc(stats.overallInterpretation)})</div></div>` : ''}
  </section>

  ${aiBlock}
  ${likertSection}
  ${choiceSection}
  ${textSection}
</body>
</html>`;
}

/** สร้างเนื้อหาไฟล์ Word (.doc) ที่เปิดใน Microsoft Word และ Google Docs ได้ทันที */
export function buildSurveyReportWordDoc(input: SurveyReportInput): string {
  return `\uFEFF${buildSurveyReportHtml(input, { forWord: true })}`;
}
