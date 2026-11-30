// Bulk question import (paste text or spreadsheet rows). Pure parser + small UI used by the exam "প্রশ্ন" page.
import { html, put, $, errMsg, toast, bn, btnBusy } from '../lib.js';
import { sb } from '../db.js';

const BN = '০১২৩৪৫৬৭৮৯';
const en = (s) => String(s ?? '').replace(/[০-৯]/g, (d) => BN.indexOf(d));
const LET = { a: 0, b: 1, c: 2, d: 3, e: 4, f: 5, 'ক': 0, 'খ': 1, 'গ': 2, 'ঘ': 3, 'ঙ': 4, 'চ': 5 };
const ansIndex = (raw, n) => {
  const s = en(raw).trim().toLowerCase().replace(/[().\s]/g, '');
  if (/^\d+$/.test(s)) return Number(s) - 1;            // 1-based number
  return s in LET ? LET[s] : -1;                        // letter
};

/** Parse pasted text into [{body, options, correct_index, marks, error?}]. */
export function parseQuestions(text) {
  const out = []; const src = en(text).replace(/\r/g, '').trim();
  if (!src) return out;
  // spreadsheet rows (tab separated): question, A, B, C, D, answer, [marks]
  const lines = src.split('\n');
  if (lines.every((l) => !l.trim() || l.includes('\t'))) {
    lines.filter((l) => l.trim()).forEach((l, i) => {
      const c = l.split('\t').map((x) => x.trim());
      const q = { body: c[0] || '', options: [], correct_index: -1, marks: 1, n: i + 1 };
      const rest = c.slice(1); const hasMarks = rest.length >= 3 && /^\d+(\.\d+)?$/.test(rest[rest.length - 1]) && ansIndex(rest[rest.length - 2], 9) >= 0;
      if (hasMarks) q.marks = Number(rest.pop());
      q.correct_index = ansIndex(rest.pop(), 9); q.options = rest.filter(Boolean);
      out.push(q);
    });
  } else {
    // text blocks:  Q: ... / A) ... / B) ... / Ans: B   (blank line between questions)
    let cur = null; const push = () => { if (cur) out.push(cur); cur = null; };
    for (const raw of lines) {
      const l = raw.trim(); if (!l) { push(); continue; }
      let m;
      if ((m = l.match(/^(?:q|প্রশ্ন|question)\s*\d*\s*[:.)\-]\s*(.*)$/i)) || (!cur && (m = l.match(/^\d+\s*[.)]\s*(.*)$/)))) { push(); cur = { body: m[1], options: [], correct_index: -1, marks: 1, n: out.length + 1 }; continue; }
      if (!cur) cur = { body: '', options: [], correct_index: -1, marks: 1, n: out.length + 1 };
      if ((m = l.match(/^(?:ans(?:wer)?|উত্তর|সঠিক)\s*[:\-]\s*(.+)$/i))) { cur.correct_index = ansIndex(m[1], 9); continue; }
      if ((m = l.match(/^(?:marks?|নম্বর)\s*[:\-]\s*(\d+(?:\.\d+)?)$/i))) { cur.marks = Number(m[1]); continue; }
      if ((m = l.match(/^\(?([a-fA-Fক-চ])[).]\s*(.+)$/))) { cur.options.push(m[2].trim()); continue; }
      if (!cur.options.length) cur.body += (cur.body ? '\n' : '') + l;   // continuation of the question text
      else cur.options[cur.options.length - 1] += ' ' + l;
    }
    push();
  }
  out.forEach((q, i) => {
    q.n = i + 1; q.error = '';
    if (!q.body.trim()) q.error = 'প্রশ্নের লেখা নেই';
    else if (q.options.length < 2) q.error = 'কমপক্ষে ২টি অপশন লাগবে';
    else if (q.correct_index < 0 || q.correct_index >= q.options.length) q.error = 'সঠিক উত্তর (Ans) ঠিক নেই';
  });
  return out;
}

const SAMPLE = `Q: Which sentence is correct?
A) She go to school.
B) She goes to school.
C) She going to school.
D) She gone to school.
Ans: B

Q: The past tense of "write" is —
A) writed
B) wrote
C) written
D) writing
Ans: B`;

/** Mounts the import card into `box`. `onDone()` is called after a successful import. */
export function mountImport(box, exam, onDone) {
  put(box, html`<details class="card pad mb"><summary style="cursor:pointer;font-weight:700">📥 একসাথে অনেক প্রশ্ন যোগ করুন (ইমপোর্ট)</summary>
    <p class="muted small mt">প্রশ্নগুলো নিচের ফরম্যাটে পেস্ট করুন। প্রতিটি প্রশ্নের মাঝে একটি ফাঁকা লাইন দিন। উত্তর <b>Ans: B</b> (অথবা ক/খ/গ/ঘ, বা ১/২/৩/৪) আকারে লিখুন। অপশন A–F পর্যন্ত চলবে। ঐচ্ছিক: <b>Marks: 2</b>।
    Excel/Google Sheets থেকে কপি করলেও হয়: কলাম = প্রশ্ন, অপশন ১–৪, উত্তর, (নম্বর)।</p>
    <textarea id="qi-text" rows="10" placeholder="${SAMPLE.replace(/"/g, '&quot;')}" style="font-family:monospace"></textarea>
    <div class="row gap wrap mt"><button class="btn soft" id="qi-prev" type="button">প্রিভিউ</button><button class="btn primary" id="qi-go" type="button" disabled>ইমপোর্ট করুন</button><button class="btn ghost" id="qi-ex" type="button">উদাহরণ বসান</button></div>
    <div id="qi-out" class="mt"></div></details>`);
  let parsed = [];
  const out = $('#qi-out', box), go = $('#qi-go', box);
  const preview = () => {
    parsed = parseQuestions($('#qi-text', box).value); const bad = parsed.filter((q) => q.error);
    go.disabled = !parsed.length || bad.length > 0;
    if (!parsed.length) return put(out, html`<div class="alert err">কোনো প্রশ্ন পাওয়া যায়নি।</div>`);
    put(out, html`<div class="alert ${bad.length ? 'err' : 'ok'}">মোট ${bn(parsed.length)}টি প্রশ্ন পাওয়া গেছে${bad.length ? ` — ${bn(bad.length)}টিতে সমস্যা আছে, ঠিক না করলে ইমপোর্ট হবে না।` : ' — সব ঠিক আছে।'}</div>
      <div class="list">${parsed.map((q) => html`<div class="li" style="${q.error ? 'border-color:#dc2626' : ''}"><div class="grow"><b>${bn(q.n)}. ${q.body.slice(0, 90)}</b>${q.error ? html`<br><span style="color:#dc2626" class="small">⚠ ${q.error}</span>` : html`<br><span class="small muted">সঠিক: ${q.options[q.correct_index]} · নম্বর ${bn(q.marks)}</span>`}</div></div>`)}</div>`);
  };
  $('#qi-prev', box).addEventListener('click', preview);
  $('#qi-text', box).addEventListener('input', () => { go.disabled = true; });
  $('#qi-ex', box).addEventListener('click', () => { $('#qi-text', box).value = SAMPLE; preview(); });
  go.addEventListener('click', async () => {
    if (!parsed.length || parsed.some((q) => q.error)) return;
    btnBusy(go, true, ' ইমপোর্ট হচ্ছে…');
    try {
      const last = await sb.from('questions').select('position').eq('exam_id', exam.id).order('position', { ascending: false }).limit(1);
      if (last.error) throw last.error;
      const base = last.data?.[0]?.position || 0;
      const rows = parsed.map((q, i) => ({ exam_id: exam.id, kind: 'mcq', body: q.body.trim(), options: q.options, correct_index: q.correct_index, marks: q.marks || 1, position: base + i + 1 }));
      for (let i = 0; i < rows.length; i += 50) { const { error } = await sb.from('questions').insert(rows.slice(i, i + 50)); if (error) throw error; }
      toast(`${bn(rows.length)}টি প্রশ্ন যোগ হয়েছে।`); onDone();
    } catch (err) { btnBusy(go, false); toast(errMsg(err), 'err'); }
  });
}
