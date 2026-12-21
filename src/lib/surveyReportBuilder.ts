/**
 * สร้างรายงานสรุปผลการประเมินโครงการ/กิจกรรมแบบทางการ (มาตรฐานเอกสารราชการ/มหาวิทยาลัยไทย)
 * โทนขาว-ดำล้วน ไม่มีพื้นหลังสีหรือกล่องตกแต่งที่ไม่จำเป็น รองรับทั้งพิมพ์/บันทึก PDF และไฟล์ Word (.doc)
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
  isMultiple?: boolean;
  items: Array<{ label: string; count: number; pct: number }>;
}

export interface NumberStatRow {
  question: string;
  count: number;
  min: number;
  mean: number;
  max: number;
  sd: number;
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
  overallSd: number | null;
  overallMaxScale: number;
  overallInterpretation: string | null;
  likertRows: LikertStatRow[];
  choiceBlocks: ChoiceStatBlock[];
  numberRows: NumberStatRow[];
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
  const numberRows: NumberStatRow[] = [];
  const textBlocks: TextFeedbackBlock[] = [];
  const allLikertValues: number[] = [];

  for (const q of input.questions) {
    const qType = normalizeQuestionType(q.type);
    if (isLikertInput(q.type)) {
      const cfg = getLikertConfig(q);
      const maxScale = (cfg.startFrom ?? 1) + cfg.levels - 1;
      const nums: number[] = [];
      for (const r of input.responses) {
        const rawVal = r.answers?.[q.id];
        if (rawVal === undefined || rawVal === null || rawVal === '') continue;
        const n = Number(Array.isArray(rawVal) ? rawVal[0] : rawVal);
        if (Number.isFinite(n)) nums.push(n);
      }
      if (nums.length > 0) {
        allLikertValues.push(...nums);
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
        const arr = (Array.isArray(raw) ? raw : [raw]).filter(
          (item) => item !== undefined && item !== null && String(item).trim() !== ''
        );
        if (arr.length === 0) continue;
        answered++;
        for (const item of arr) {
          const s = String(item);
          const label =
            s === '__other__' || s === 'other'
              ? `อื่น ๆ (${String(r.otherAnswers?.[q.id] || '').trim() || 'ไม่ระบุ'})`
              : s === '__none__' || s === 'none'
                ? 'ไม่มี'
                : s;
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
        choiceBlocks.push({
          question: q.question,
          answered,
          isMultiple: qType === 'multiple_select',
          items,
        });
      }
    } else if (qType === 'number') {
      const nums: number[] = [];
      for (const r of input.responses) {
        const rawVal = r.answers?.[q.id];
        if (rawVal === undefined || rawVal === null || rawVal === '') continue;
        const n = Number(Array.isArray(rawVal) ? rawVal[0] : rawVal);
        if (Number.isFinite(n)) nums.push(n);
      }
      if (nums.length > 0) {
        const mean = nums.reduce((a, b) => a + b, 0) / nums.length;
        const variance = nums.reduce((a, b) => a + (b - mean) ** 2, 0) / nums.length;
        numberRows.push({
          question: q.question,
          count: nums.length,
          min: Math.min(...nums),
          mean: Number(mean.toFixed(2)),
          max: Math.max(...nums),
          sd: Number(Math.sqrt(variance).toFixed(2)),
        });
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

  const overallMaxScale = likertRows[0]?.maxScale ?? 5;
  const overallMean =
    likertRows.length > 0
      ? Number((likertRows.reduce((s, r) => s + r.mean, 0) / likertRows.length).toFixed(2))
      : null;
  let overallSd: number | null = null;
  if (allLikertValues.length > 0) {
    const pooledMean = allLikertValues.reduce((a, b) => a + b, 0) / allLikertValues.length;
    const pooledVar =
      allLikertValues.reduce((a, b) => a + (b - pooledMean) ** 2, 0) / allLikertValues.length;
    overallSd = Number(Math.sqrt(pooledVar).toFixed(2));
  }
  const overallInterpretation =
    overallMean != null ? interpretLikertMean(overallMean, overallMaxScale) : null;

  return {
    totalResponses,
    totalAttendees,
    responseRatePct,
    overallMean,
    overallSd,
    overallMaxScale,
    overallInterpretation,
    likertRows,
    choiceBlocks,
    numberRows,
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

function formatNumber(n: number): string {
  return n.toLocaleString('th-TH');
}

/** สร้าง HTML รายงานสรุปผลโครงการแบบทางการ ขาว-ดำล้วน พร้อมพิมพ์ PDF และส่งออก Word (.doc) */
export function buildSurveyReportHtml(
  input: SurveyReportInput,
  opts: { forWord?: boolean } = {}
): string {
  const stats = computeSurveyReportStats(input);
  const now = input.generatedAt ?? new Date();
  const dateLabel = new Intl.DateTimeFormat('th-TH', {
    timeZone: 'Asia/Bangkok',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(now);
  const timeLabel = new Intl.DateTimeFormat('th-TH', {
    timeZone: 'Asia/Bangkok',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(now);

  let sectionNo = 0;
  let tableNo = 0;
  const nextSection = () => ++sectionNo;
  const nextTable = () => ++tableNo;

  // ─── ส่วนที่ 1: ข้อมูลทั่วไปและภาพรวมผลการประเมิน ───
  const sec1No = nextSection();
  const overviewTableNo = nextTable();
  const overviewRows: Array<{ label: string; value: string }> = [];
  if (stats.totalAttendees > 0) {
    overviewRows.push({
      label: 'จำนวนผู้เข้าร่วมกิจกรรม (ลงทะเบียน/เช็กอิน)',
      value: `${formatNumber(stats.totalAttendees)} คน`,
    });
  }
  overviewRows.push({
    label: 'จำนวนผู้ตอบแบบประเมินทั้งหมด',
    value: `${formatNumber(stats.totalResponses)} คน`,
  });
  if (stats.responseRatePct != null) {
    overviewRows.push({
      label: 'อัตราการตอบกลับแบบประเมิน',
      value: `ร้อยละ ${stats.responseRatePct.toFixed(1)}`,
    });
  }
  if (stats.overallMean != null) {
    overviewRows.push({
      label: `ระดับความพึงพอใจเฉลี่ยโดยรวม (เต็ม ${stats.overallMaxScale.toFixed(2)} คะแนน)`,
      value: `${stats.overallMean.toFixed(2)} คะแนน${stats.overallSd != null ? ` (S.D. = ${stats.overallSd.toFixed(2)})` : ''} — ระดับ${stats.overallInterpretation}`,
    });
  }

  const overviewSection = `
  <section class="doc-section">
    <h2>ส่วนที่ ${sec1No} ข้อมูลทั่วไปและภาพรวมการตอบแบบประเมิน</h2>
    <p class="table-caption">ตารางที่ ${overviewTableNo} สรุปภาพรวมการตอบแบบประเมินโครงการ/กิจกรรม</p>
    <table class="formal-table">
      <thead>
        <tr>
          <th style="width:62%;text-align:left;">รายการ</th>
          <th style="width:38%;text-align:right;">ผลสรุป</th>
        </tr>
      </thead>
      <tbody>
        ${overviewRows
          .map(
            (r) => `
        <tr>
          <td>${esc(r.label)}</td>
          <td style="text-align:right;font-weight:700;">${esc(r.value)}</td>
        </tr>`
          )
          .join('')}
      </tbody>
    </table>
  </section>`;

  // ─── ส่วนที่ 2: ผลการประเมินความพึงพอใจ (มาตราส่วนประมาณค่า / Likert) ───
  const likertSection = stats.likertRows.length
    ? (() => {
        const sNo = nextSection();
        const tNo = nextTable();
        return `
  <section class="doc-section">
    <h2>ส่วนที่ ${sNo} ผลการประเมินความพึงพอใจรายประเด็น</h2>
    <p class="table-caption">ตารางที่ ${tNo} ค่าเฉลี่ย (x&#772;) ส่วนเบี่ยงเบนมาตรฐาน (S.D.) และระดับความพึงพอใจจำแนกรายประเด็น</p>
    <table class="formal-table">
      <thead>
        <tr>
          <th style="width:7%;text-align:center;">ที่</th>
          <th style="width:45%;text-align:left;">รายการประเมิน</th>
          <th style="width:11%;text-align:center;">จำนวน (n)</th>
          <th style="width:12%;text-align:center;">ค่าเฉลี่ย (x&#772;)</th>
          <th style="width:10%;text-align:center;">S.D.</th>
          <th style="width:15%;text-align:center;">ระดับความพึงพอใจ</th>
        </tr>
      </thead>
      <tbody>
        ${stats.likertRows
          .map(
            (r, idx) => `
        <tr>
          <td style="text-align:center;">${idx + 1}</td>
          <td>${esc(r.question)}</td>
          <td style="text-align:center;">${formatNumber(r.count)}</td>
          <td style="text-align:center;">${r.mean.toFixed(2)}</td>
          <td style="text-align:center;">${r.sd.toFixed(2)}</td>
          <td style="text-align:center;">${esc(r.interpretation)}</td>
        </tr>`
          )
          .join('')}
        ${
          stats.overallMean != null
            ? `
        <tr class="summary-row">
          <td colspan="3" style="text-align:right;">รวมเฉลี่ยทุกประเด็น</td>
          <td style="text-align:center;">${stats.overallMean.toFixed(2)}</td>
          <td style="text-align:center;">${stats.overallSd != null ? stats.overallSd.toFixed(2) : '—'}</td>
          <td style="text-align:center;">${esc(stats.overallInterpretation)}</td>
        </tr>`
            : ''
        }
      </tbody>
    </table>
    <p class="table-note">หมายเหตุ: เกณฑ์การแปลความหมายค่าเฉลี่ย (มาตราส่วน 5 ระดับ) 4.50–5.00 = มากที่สุด, 3.50–4.49 = มาก, 2.50–3.49 = ปานกลาง, 1.50–2.49 = น้อย และ 1.00–1.49 = น้อยที่สุด</p>
  </section>`;
      })()
    : '';

  // ─── ส่วนถัดไป: คำถามแบบเลือกตอบ ───
  const choiceSection = stats.choiceBlocks.length
    ? (() => {
        const sNo = nextSection();
        return `
  <section class="doc-section">
    <h2>ส่วนที่ ${sNo} ผลการวิเคราะห์ข้อมูลแบบเลือกตอบ</h2>
    ${stats.choiceBlocks
      .map((b, idx) => {
        const tNo = nextTable();
        const multiHint = b.isMultiple ? ' — ตอบได้มากกว่า 1 ข้อ (ร้อยละเทียบจากจำนวนผู้ตอบข้อนี้)' : '';
        return `
    <div class="table-block">
      <p class="table-caption">ตารางที่ ${tNo} ${esc(b.question)} (ผู้ตอบ ${formatNumber(b.answered)} คน${multiHint})</p>
      <table class="formal-table">
        <thead>
          <tr>
            <th style="width:8%;text-align:center;">ที่</th>
            <th style="width:58%;text-align:left;">รายการตัวเลือก</th>
            <th style="width:17%;text-align:center;">จำนวน (คน)</th>
            <th style="width:17%;text-align:center;">ร้อยละ</th>
          </tr>
        </thead>
        <tbody>
          ${b.items
            .map(
              (it, itemIdx) => `
          <tr>
            <td style="text-align:center;">${itemIdx + 1}</td>
            <td>${esc(it.label)}</td>
            <td style="text-align:center;">${formatNumber(it.count)}</td>
            <td style="text-align:center;">${it.pct.toFixed(1)}</td>
          </tr>`
            )
            .join('')}
          <tr class="summary-row">
            <td colspan="2" style="text-align:right;">${b.isMultiple ? 'จำนวนผู้ตอบคำถามข้อนี้ทั้งหมด' : 'รวมทั้งหมด'}</td>
            <td style="text-align:center;">${formatNumber(b.answered)}</td>
            <td style="text-align:center;">${b.isMultiple ? '—' : '100.0'}</td>
          </tr>
        </tbody>
      </table>
    </div>${idx < stats.choiceBlocks.length - 1 ? '' : ''}`;
      })
      .join('')}
  </section>`;
      })()
    : '';

  // ─── ส่วนถัดไป: ข้อมูลเชิงตัวเลข (ถ้ามี) ───
  const numberSection = stats.numberRows.length
    ? (() => {
        const sNo = nextSection();
        const tNo = nextTable();
        return `
  <section class="doc-section">
    <h2>ส่วนที่ ${sNo} ผลการวิเคราะห์ข้อมูลเชิงตัวเลข</h2>
    <p class="table-caption">ตารางที่ ${tNo} สรุปค่าสถิติพื้นฐานของคำถามเชิงตัวเลข</p>
    <table class="formal-table">
      <thead>
        <tr>
          <th style="width:7%;text-align:center;">ที่</th>
          <th style="width:41%;text-align:left;">รายการ</th>
          <th style="width:11%;text-align:center;">จำนวน (n)</th>
          <th style="width:10%;text-align:center;">ต่ำสุด</th>
          <th style="width:11%;text-align:center;">ค่าเฉลี่ย</th>
          <th style="width:10%;text-align:center;">สูงสุด</th>
          <th style="width:10%;text-align:center;">S.D.</th>
        </tr>
      </thead>
      <tbody>
        ${stats.numberRows
          .map(
            (r, idx) => `
        <tr>
          <td style="text-align:center;">${idx + 1}</td>
          <td>${esc(r.question)}</td>
          <td style="text-align:center;">${formatNumber(r.count)}</td>
          <td style="text-align:center;">${r.min}</td>
          <td style="text-align:center;">${r.mean.toFixed(2)}</td>
          <td style="text-align:center;">${r.max}</td>
          <td style="text-align:center;">${r.sd.toFixed(2)}</td>
        </tr>`
          )
          .join('')}
      </tbody>
    </table>
  </section>`;
      })()
    : '';

  // ─── ส่วนถัดไป: ความคิดเห็นและข้อเสนอแนะเพิ่มเติม ───
  const textSection = stats.textBlocks.length
    ? (() => {
        const sNo = nextSection();
        return `
  <section class="doc-section">
    <h2>ส่วนที่ ${sNo} ความคิดเห็นและข้อเสนอแนะเพิ่มเติมจากผู้เข้าร่วม</h2>
    ${stats.textBlocks
      .map(
        (b, idx) => `
    <div class="text-block">
      <h3>${sNo}.${idx + 1} ${esc(b.question)} (จำนวน ${formatNumber(b.comments.length)} ความคิดเห็น)</h3>
      <ol class="formal-list">
        ${b.comments
          .slice(0, 100)
          .map((c) => `<li>${esc(c)}</li>`)
          .join('')}
      </ol>
    </div>`
      )
      .join('')}
  </section>`;
      })()
    : '';

  // ─── ส่วนถัดไป: บทสรุปและข้อเสนอแนะเชิงวิเคราะห์ (ถ้ามีบทสรุป AI) ───
  const ai = input.aiSummary;
  const aiSection = ai?.executiveSummary
    ? (() => {
        const sNo = nextSection();
        const subGroups: Array<{ title: string; items: string[] }> = [
          {
            title: 'จุดเด่นที่ได้รับคำชื่นชม',
            items: (ai.strengths || []).filter((s) => String(s || '').trim()),
          },
          {
            title: 'ประเด็นที่ควรปรับปรุงพัฒนา',
            items: (ai.improvements || []).filter((s) => String(s || '').trim()),
          },
          {
            title: 'ข้อเสนอแนะสำหรับการดำเนินงานครั้งถัดไป',
            items: (ai.actionItems || []).filter((s) => String(s || '').trim()),
          },
        ].filter((g) => g.items.length > 0);
        return `
  <section class="doc-section">
    <h2>ส่วนที่ ${sNo} บทสรุปผลการประเมินและข้อเสนอแนะเชิงวิเคราะห์</h2>
    ${ai.headline ? `<p class="lead-line">${esc(ai.headline)}</p>` : ''}
    <p class="formal-paragraph">${esc(ai.executiveSummary)}</p>
    ${subGroups
      .map(
        (g, idx) => `
    <div class="text-block">
      <h3>${sNo}.${idx + 1} ${g.title}</h3>
      <ol class="formal-list">
        ${g.items.map((s) => `<li>${esc(s)}</li>`).join('')}
      </ol>
    </div>`
      )
      .join('')}
  </section>`;
      })()
    : '';

  // ─── ข้อมูลเมตาของโครงการ (ตารางไร้เส้นขอบจัดแนวเป็นระเบียบ รองรับทั้ง PDF และ Word) ───
  const metaRows: Array<{ label: string; value: string }> = [
    { label: 'ชื่อโครงการ/กิจกรรม', value: input.activityName },
    { label: 'รหัสกิจกรรม', value: input.activityCode },
    ...(input.department ? [{ label: 'หน่วยงาน/สังกัด', value: input.department }] : []),
    ...(input.location ? [{ label: 'สถานที่จัดกิจกรรม', value: input.location }] : []),
    { label: 'วันที่จัดทำรายงาน', value: `${dateLabel} เวลา ${timeLabel} น.` },
  ];

  const wordNs = opts.forWord
    ? ' xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40"'
    : '';

  const wordXmlHead = opts.forWord
    ? `<!--[if gte mso 9]><xml>
  <w:WordDocument>
    <w:View>Print</w:View>
    <w:Zoom>100</w:Zoom>
    <w:DoNotOptimizeForBrowser/>
  </w:WordDocument>
</xml><![endif]-->`
    : '';

  const fontImport = opts.forWord
    ? ''
    : "@import url('https://fonts.googleapis.com/css2?family=Sarabun:ital,wght@0,400;0,600;0,700;1,400&display=swap');";

  return `<!DOCTYPE html>
<html lang="th"${wordNs}>
<head>
  <meta charset="utf-8" />
  <title>รายงานสรุปผลการประเมินโครงการ — ${esc(input.activityName)}</title>
  ${wordXmlHead}
  <style>
    ${fontImport}
    @page {
      size: A4 portrait;
      margin: 2.2cm 2.0cm 2.2cm 2.5cm;
    }
    @page WordSection1 {
      size: 21.0cm 29.7cm;
      margin: 2.2cm 2.0cm 2.2cm 2.5cm;
      mso-header-margin: 1.25cm;
      mso-footer-margin: 1.25cm;
    }
    div.WordSection1 { page: WordSection1; }

    * { box-sizing: border-box; }

    body {
      font-family: 'TH Sarabun New', 'Sarabun', 'TH SarabunPSK', 'Cordia New', sans-serif;
      color: #000000;
      background: #ffffff;
      font-size: ${opts.forWord ? '15pt' : '15px'};
      line-height: 1.5;
      margin: 0;
      padding: ${opts.forWord ? '0' : '24px 16px'};
    }

    .page-sheet {
      max-width: ${opts.forWord ? '100%' : '210mm'};
      margin: 0 auto;
      background: #ffffff;
    }

    /* ส่วนหัวเอกสารทางการ */
    .report-header {
      text-align: center;
      padding-bottom: 10pt;
      margin-bottom: 14pt;
      border-bottom: 1.5pt solid #000000;
    }
    .report-title {
      margin: 0 0 3pt 0;
      font-size: ${opts.forWord ? '18pt' : '20px'};
      font-weight: 700;
      color: #000000;
      line-height: 1.3;
    }
    .report-subtitle {
      margin: 0;
      font-size: ${opts.forWord ? '16pt' : '17px'};
      font-weight: 700;
      color: #000000;
      line-height: 1.35;
    }
    .report-dept {
      margin: 2pt 0 0 0;
      font-size: ${opts.forWord ? '15pt' : '15px'};
      font-weight: 400;
      color: #000000;
    }

    /* ตารางเมตาข้อมูลแบบไร้เส้นขอบ */
    .meta-table {
      width: 100%;
      border-collapse: collapse;
      margin: 0 0 14pt 0;
      border: 0;
    }
    .meta-table td {
      border: 0;
      padding: 2pt 4pt;
      vertical-align: top;
      color: #000000;
      font-size: ${opts.forWord ? '15pt' : '14.5px'};
    }
    .meta-table td.meta-label {
      width: 24%;
      font-weight: 700;
      white-space: nowrap;
    }
    .meta-table td.meta-sep {
      width: 2%;
      text-align: center;
    }
    .meta-table td.meta-val {
      width: 74%;
    }

    /* หัวข้อส่วนและหัวข้อย่อย */
    .doc-section {
      margin-top: 14pt;
      margin-bottom: 12pt;
    }
    h2 {
      font-size: ${opts.forWord ? '16pt' : '16.5px'};
      font-weight: 700;
      color: #000000;
      margin: 0 0 6pt 0;
      padding-bottom: 2pt;
      border-bottom: 0.75pt solid #000000;
      page-break-after: avoid;
    }
    h3 {
      font-size: ${opts.forWord ? '15pt' : '15px'};
      font-weight: 700;
      color: #000000;
      margin: 8pt 0 3pt 0;
      page-break-after: avoid;
    }

    .table-block {
      margin-top: 8pt;
      margin-bottom: 10pt;
      page-break-inside: avoid;
    }
    .table-caption {
      margin: 6pt 0 4pt 0;
      font-weight: 700;
      color: #000000;
      font-size: ${opts.forWord ? '15pt' : '14.5px'};
      page-break-after: avoid;
    }

    /* ตารางมาตรฐานราชการ ขาว-ดำ 100% */
    table.formal-table {
      width: 100%;
      border-collapse: collapse;
      border: 0.75pt solid #000000;
      margin: 0 0 6pt 0;
      background: #ffffff;
    }
    table.formal-table thead {
      display: table-header-group;
    }
    table.formal-table tr {
      page-break-inside: avoid;
    }
    table.formal-table th,
    table.formal-table td {
      border: 0.75pt solid #000000;
      padding: 4pt 6pt;
      vertical-align: top;
      color: #000000;
      background: #ffffff;
      font-size: ${opts.forWord ? '14.5pt' : '14px'};
      line-height: 1.4;
    }
    table.formal-table th {
      font-weight: 700;
      border-bottom: 1.25pt solid #000000;
    }
    table.formal-table tr.summary-row td {
      font-weight: 700;
      border-top: 1.25pt solid #000000;
    }

    .table-note {
      margin: 3pt 0 0 0;
      font-size: ${opts.forWord ? '13.5pt' : '13px'};
      color: #222222;
      line-height: 1.4;
    }

    .lead-line {
      margin: 4pt 0 4pt 0;
      font-weight: 700;
      color: #000000;
    }
    .formal-paragraph {
      margin: 4pt 0 8pt 0;
      text-indent: 2.2em;
      text-align: justify;
      color: #000000;
      white-space: pre-line;
    }

    .text-block {
      margin-bottom: 8pt;
    }
    ol.formal-list {
      margin: 2pt 0 6pt 22pt;
      padding: 0;
    }
    ol.formal-list li {
      margin-bottom: 2.5pt;
      color: #000000;
      line-height: 1.45;
      word-break: break-word;
    }

    /* ส่วนลงนามท้ายรายงาน */
    .signoff-wrap {
      margin-top: 28pt;
      page-break-inside: avoid;
    }
    .signoff-table {
      width: 100%;
      border-collapse: collapse;
      border: 0;
    }
    .signoff-table td {
      border: 0;
      padding: 3pt 0;
      color: #000000;
      font-size: ${opts.forWord ? '15pt' : '14.5px'};
    }

    /* แถบปุ่มพิมพ์บนหน้าจอ (ซ่อนอัตโนมัติเมื่อพิมพ์/บันทึก PDF) */
    .no-print {
      max-width: 210mm;
      margin: 0 auto 16px auto;
      padding-bottom: 12px;
      border-bottom: 1px solid #d4d4d8;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      flex-wrap: wrap;
    }
    .no-print-hint {
      font-size: 13px;
      color: #333333;
    }
    .print-actions {
      display: flex;
      gap: 8px;
    }
    .print-btn {
      background: #111111;
      color: #ffffff;
      border: 1px solid #111111;
      border-radius: 6px;
      padding: 6px 14px;
      font-family: inherit;
      font-size: 14px;
      font-weight: 700;
      cursor: pointer;
    }
    .print-btn-secondary {
      background: #ffffff;
      color: #111111;
      border: 1px solid #555555;
      border-radius: 6px;
      padding: 6px 14px;
      font-family: inherit;
      font-size: 14px;
      font-weight: 600;
      cursor: pointer;
    }
    @media print {
      .no-print { display: none !important; }
      body { padding: 0; margin: 0; }
      .page-sheet { max-width: 100%; margin: 0; }
    }
  </style>
</head>
<body>
  ${
    opts.forWord
      ? ''
      : `<div class="no-print">
    <span class="no-print-hint">เอกสารรูปแบบมาตรฐาน A4 (ขาว-ดำ) พร้อมพิมพ์หรือบันทึกเป็น PDF</span>
    <div class="print-actions">
      <button type="button" class="print-btn" onclick="window.print()">พิมพ์ / บันทึกเป็น PDF</button>
      <button type="button" class="print-btn-secondary" onclick="window.close()">ปิดหน้าต่าง</button>
    </div>
  </div>`
  }

  <div class="WordSection1 page-sheet">
    <header class="report-header">
      <h1 class="report-title">รายงานสรุปผลการประเมินความพึงพอใจโครงการ/กิจกรรม</h1>
      <p class="report-subtitle">${esc(input.activityName)}</p>
      ${input.department ? `<p class="report-dept">${esc(input.department)}</p>` : ''}
    </header>

    <table class="meta-table">
      <tbody>
        ${metaRows
          .map(
            (m) => `
        <tr>
          <td class="meta-label">${esc(m.label)}</td>
          <td class="meta-sep">:</td>
          <td class="meta-val">${esc(m.value)}</td>
        </tr>`
          )
          .join('')}
      </tbody>
    </table>

    ${overviewSection}
    ${likertSection}
    ${choiceSection}
    ${numberSection}
    ${textSection}
    ${aiSection}

    <div class="signoff-wrap">
      <table class="signoff-table">
        <tbody>
          <tr>
            <td style="width:48%;"></td>
            <td style="width:52%;text-align:center;">ลงชื่อ ............................................................ ผู้จัดทำรายงาน</td>
          </tr>
          <tr>
            <td></td>
            <td style="text-align:center;">( ............................................................ )</td>
          </tr>
          <tr>
            <td></td>
            <td style="text-align:center;">ตำแหน่ง ............................................................</td>
          </tr>
          <tr>
            <td></td>
            <td style="text-align:center;">วันที่ ............ / ............................ / ................</td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>
</body>
</html>`;
}

/** สร้างเนื้อหาไฟล์ Word (.doc) ที่เปิดใน Microsoft Word และ Google Docs ได้ทันที */
export function buildSurveyReportWordDoc(input: SurveyReportInput): string {
  return `\uFEFF${buildSurveyReportHtml(input, { forWord: true })}`;
}
