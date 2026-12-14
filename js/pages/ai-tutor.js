// AI Tutor — ChatGPT-style personal teacher for Class 6–10 students.
// Talks only to the `ai-tutor` Edge Function (the AI key never reaches the browser).
// History is read straight from Supabase (RLS: students see only their own chats).
import { SUPABASE_URL, SUPABASE_ANON_KEY } from '../config.js';
import { html, put, raw, esc, $, $$, toast, errMsg, must, confirmBox, classLabel, groupLabel, bn, fmtDate } from '../lib.js';
import { sb, state, logActivity } from '../db.js';

// ---------------------------------------------------------------- study tools
export const TOOLS = [
  { id: 'ask', e: '❓', name: 'প্রশ্ন সমাধান', desc: 'যেকোনো পড়ার প্রশ্ন করুন', ph: 'যেকোনো পড়ার প্রশ্ন লিখুন…' },
  { id: 'math', e: '🧮', name: 'গণিত সমাধান', desc: 'ধাপে ধাপে অঙ্ক সমাধান', ph: 'অঙ্কটি লিখুন, যেমন: x² − 5x + 6 = 0 সমাধান করো' },
  { id: 'explain', e: '💡', name: 'টপিক ব্যাখ্যা', desc: 'কঠিন বিষয় সহজ উদাহরণে', ph: 'কোন টপিক বুঝতে চান?' },
  { id: 'notes', e: '📝', name: 'নোট জেনারেটর', desc: 'পরীক্ষার উপযোগী নোট', ph: 'কোন অধ্যায় বা টপিকের নোট চান?' },
  { id: 'summary', e: '📄', name: 'সারাংশ', desc: 'লম্বা লেখার সংক্ষেপ', ph: 'যে লেখাটির সারাংশ চান সেটি এখানে পেস্ট করুন…' },
  { id: 'quiz', e: '🎯', name: 'কুইজ জেনারেটর', desc: 'ছোট কুইজ দিয়ে নিজেকে যাচাই', ph: 'কোন বিষয়ে কুইজ চান? যেমন: আলো, ৭ম শ্রেণি' },
  { id: 'mcq', e: '✅', name: 'এমসিকিউ প্র্যাকটিস', desc: '৫টি এমসিকিউ ও উত্তর যাচাই', ph: 'বিষয় ও অধ্যায় লিখুন, যেমন: পদার্থবিজ্ঞান – গতি' },
  { id: 'cq', e: '✍️', name: 'সৃজনশীল (CQ) প্র্যাকটিস', desc: 'উদ্দীপকসহ ক-খ-গ-ঘ প্রশ্ন', ph: 'বিষয় ও অধ্যায় লিখুন, যেমন: জীববিজ্ঞান – কোষ বিভাজন' },
  { id: 'exam', e: '🗓️', name: 'পরীক্ষার প্রস্তুতি', desc: 'গুরুত্বপূর্ণ টপিক ও রিভিশন প্ল্যান', ph: 'বিষয়, অধ্যায় ও পরীক্ষা কবে? যেমন: গণিত, ৫ম অধ্যায়, ১০ দিন পর' },
  { id: 'homework', e: '📚', name: 'হোমওয়ার্ক হেল্পার', desc: 'হিন্ট ও পদ্ধতিসহ সাহায্য', ph: 'হোমওয়ার্কের প্রশ্নটি লিখুন…' },
  { id: 'check', e: '🔍', name: 'উত্তর যাচাই', desc: 'আপনার উত্তরের ভুল ধরিয়ে দেবে', ph: 'প্রশ্ন ও আপনার লেখা উত্তর দুটোই লিখুন…' },
  { id: 'translate', e: '🌐', name: 'অনুবাদ', desc: 'বাংলা ↔ ইংরেজি', ph: 'অনুবাদ করার লেখাটি লিখুন…' },
];
const toolOf = (id) => TOOLS.find((t) => t.id === id) || TOOLS[0];

const SUGGEST = {
  junior: {
    ask: ['সালোকসংশ্লেষণ কী এবং কেন দরকার?', 'ভগ্নাংশ যোগ করার নিয়ম কী?', 'বাংলাদেশের জাতীয় প্রতীকগুলো কী কী?'],
    math: ['৩/৪ + ২/৫ কত? ধাপে ধাপে দেখাও', 'একটি আয়তক্ষেত্রের দৈর্ঘ্য ১২ সেমি ও প্রস্থ ৮ সেমি হলে ক্ষেত্রফল কত?', 'ল.সা.গু ও গ.সা.গু বের করার সহজ নিয়ম বুঝিয়ে দাও'],
    explain: ['পদার্থের তিন অবস্থা', 'Noun কাকে বলে? উদাহরণসহ বোঝাও', 'বায়ুমণ্ডলের স্তরগুলো'],
  },
  senior: {
    ask: ['নিউটনের গতির দ্বিতীয় সূত্র কী? উদাহরণসহ বোঝাও', 'ডিএনএ ও আরএনএর পার্থক্য কী?', 'Present Perfect Tense কখন ব্যবহার হয়?'],
    math: ['x² − 5x + 6 = 0 সমীকরণটি সমাধান করো', 'sin 30° + cos 60° এর মান কত? ধাপে ধাপে দেখাও', 'একটি সমান্তর ধারার প্রথম পদ ৩ ও সাধারণ অন্তর ৫ হলে ১০ম পদ কত?'],
    explain: ['রাসায়নিক বন্ধন (আয়নিক ও সমযোজী)', 'ডেটা কমিউনিকেশন ও নেটওয়ার্ক', 'ত্রিকোণমিতিক অনুপাত'],
  },
  generic: {
    notes: ['সালোকসংশ্লেষণের নোট বানিয়ে দাও', 'মুক্তিযুদ্ধের সংক্ষিপ্ত নোট দাও'],
    summary: ['(নিচে আপনার অধ্যায়ের লেখাটি পেস্ট করুন)'],
    quiz: ['আলোর প্রতিফলন নিয়ে কুইজ দাও', 'বীজগণিতের সূত্র নিয়ে কুইজ দাও'],
    mcq: ['ভৌত রাশি ও পরিমাপ – এমসিকিউ দাও', 'ইংরেজি Tense – এমসিকিউ দাও'],
    cq: ['কোষ বিভাজন বিষয়ে একটি সৃজনশীল প্রশ্ন দাও', 'আলো বিষয়ে একটি সৃজনশীল প্রশ্ন দাও'],
    exam: ['আগামী মাসে গণিত পরীক্ষা, প্রস্তুতির প্ল্যান দাও', 'বিজ্ঞান পরীক্ষার আগের ৭ দিনের রিভিশন প্ল্যান দাও'],
    homework: ['আমার হোমওয়ার্কের প্রশ্নটি বুঝতে সাহায্য করো'],
    check: ['প্রশ্ন: সালোকসংশ্লেষণ কী? আমার উত্তর: গাছ সূর্যের আলো দিয়ে খাবার বানায়।'],
    translate: ['"Education is the key to success" বাংলা করো', '"আমি প্রতিদিন সকালে স্কুলে যাই" ইংরেজি করো'],
  },
};
function suggestions(tool, cl) {
  const set = SUGGEST[cl >= 9 ? 'senior' : 'junior'];
  return (set[tool] || SUGGEST.generic[tool] || set.ask).slice(0, 3);
}

// ---------------------------------------------------------------- safe Markdown (escape first, then add our own tags only)
const inline = (s) => s
  .replace(/`([^`\n]+)`/g, '<code>$1</code>')
  .replace(/\*\*([^*\n]+?)\*\*/g, '<strong>$1</strong>')
  .replace(/(^|[^*\w])\*([^*\n]+?)\*(?![*\w])/g, '$1<em>$2</em>');
const isRow = (l) => /^\s*\|.*\|\s*$/.test(l);
const isSep = (l) => /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(l) && l.includes('-');
const cells = (l) => l.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => inline(c.trim()));
export function md(text) {
  const lines = esc(String(text ?? '')).replace(/\r/g, '').split('\n');
  let out = '', i = 0, para = [];
  const flush = () => { if (para.length) { out += '<p>' + para.map(inline).join('<br>') + '</p>'; para = []; } };
  while (i < lines.length) {
    const l = lines[i];
    if (/^\s*```/.test(l)) {                                    // code block
      flush(); const buf = []; i++;
      while (i < lines.length && !/^\s*```/.test(lines[i])) buf.push(lines[i++]);
      i++; out += '<pre><code>' + buf.join('\n') + '</code></pre>'; continue;
    }
    if (!l.trim()) { flush(); i++; continue; }
    let m;
    if ((m = /^\s*(#{1,4})\s+(.*)$/.exec(l))) { flush(); out += `<div class="md-h md-h${m[1].length}">${inline(m[2])}</div>`; i++; continue; }
    if (/^\s*([-*_])\s*\1\s*\1[\s\-*_]*$/.test(l)) { flush(); out += '<hr>'; i++; continue; }
    if (isRow(l) && i + 1 < lines.length && isSep(lines[i + 1])) {   // table
      flush(); const head = cells(l); i += 2; const body = [];
      while (i < lines.length && isRow(lines[i])) body.push(cells(lines[i++]));
      out += '<div class="md-table"><table><thead><tr>' + head.map((c) => `<th>${c}</th>`).join('') + '</tr></thead><tbody>' +
        body.map((r) => '<tr>' + r.map((c) => `<td>${c}</td>`).join('') + '</tr>').join('') + '</tbody></table></div>'; continue;
    }
    if (/^\s*&gt;\s?/.test(l)) {                                // quote
      flush(); const buf = [];
      while (i < lines.length && /^\s*&gt;\s?/.test(lines[i])) buf.push(inline(lines[i++].replace(/^\s*&gt;\s?/, '')));
      out += '<blockquote>' + buf.join('<br>') + '</blockquote>'; continue;
    }
    if (/^\s*[-*•]\s+/.test(l)) {                               // bullet list
      flush(); const items = [];
      while (i < lines.length && /^\s*[-*•]\s+/.test(lines[i])) items.push(inline(lines[i++].replace(/^\s*[-*•]\s+/, '')));
      out += '<ul>' + items.map((x) => `<li>${x}</li>`).join('') + '</ul>'; continue;
    }
    if (/^\s*([0-9০-৯]+|[ক-ঘ])[.)]\s+/.test(l)) {              // numbered list (১. 2) ক))
      flush(); const items = [];
      while (i < lines.length && /^\s*([0-9০-৯]+|[ক-ঘ])[.)]\s+/.test(lines[i])) { const mm = /^\s*([0-9০-৯]+|[ক-ঘ])[.)]\s+(.*)$/.exec(lines[i++]); items.push([mm[1], inline(mm[2])]); }
      out += '<ol class="md-ol">' + items.map(([n, x]) => `<li data-n="${n}">${x}</li>`).join('') + '</ol>'; continue;
    }
    para.push(l); i++;
  }
  flush(); return out;
}

// ---------------------------------------------------------------- server call (SSE streaming)
async function authHeaders() {
  const { data } = await sb.auth.getSession();
  const token = data?.session?.access_token;
  if (!token) throw Object.assign(new Error('unauthorized'), { status: 401 });
  return { Authorization: 'Bearer ' + token, apikey: SUPABASE_ANON_KEY, 'Content-Type': 'application/json' };
}
const FN = () => `${SUPABASE_URL.replace(/\/$/, '')}/functions/v1/ai-tutor`;
async function fnStatus() {
  try {
    const r = await fetch(FN(), { method: 'POST', headers: await authHeaders(), body: JSON.stringify({ action: 'status' }) });
    if (!r.ok) return null; return await r.json();
  } catch { return null; }
}
function friendly(code, status, msg) {
  if (code === 'QUOTA') return msg;
  if (status === 401) return 'আপনার লগইনের মেয়াদ শেষ হয়েছে। আবার লগইন করুন।';
  if (status === 403) return msg || 'আপনার অ্যাকাউন্ট থেকে এখন এআই ব্যবহার করা যাচ্ছে না।';
  if (status === 404 && !msg) return 'এআই টিউটর এখনো চালু করা হয়নি। কিছুক্ষণ পরে চেষ্টা করুন বা ডাউট সলভিংয়ে শিক্ষককে প্রশ্ন করুন।';
  if (code === 'NETWORK') return navigator.onLine === false ? 'ইন্টারনেট সংযোগ পাওয়া যাচ্ছে না। সংযোগ দেখে আবার চেষ্টা করুন।' : 'এআই সার্ভারের সাথে যোগাযোগ করা যাচ্ছে না — ফাংশনটি এখনো ডিপ্লয় হয়নি বা চালু নেই। (অ্যাডমিন: Supabase → Edge Functions → ai-tutor দেখুন)';
  if (code === 'BLOCKED') return 'এই প্রশ্নের উত্তর দেওয়া যাচ্ছে না। পড়াশোনা-সংক্রান্ত প্রশ্ন অন্যভাবে লিখে দেখুন।';
  if (code === 'AI_BUSY') return 'এআই এখন খুব ব্যস্ত। কয়েক সেকেন্ড পরে আবার চেষ্টা করুন।';
  return 'এআই টিউটর এখন উত্তর দিতে পারছে না। কিছুক্ষণ পরে আবার চেষ্টা করুন।';
}

// ---------------------------------------------------------------- page
const CSS = new URL('../../css/ai-tutor.css', import.meta.url).href;
function loadCss() {
  if (document.getElementById('ait-css')) return Promise.resolve();
  return new Promise((res) => { const l = document.createElement('link'); l.id = 'ait-css'; l.rel = 'stylesheet'; l.href = CSS; l.onload = l.onerror = res; document.head.append(l); });
}
const copyText = async (t) => {
  try { await navigator.clipboard.writeText(t); }
  catch { const a = document.createElement('textarea'); a.value = t; a.style.cssText = 'position:fixed;opacity:0'; document.body.append(a); a.select(); document.execCommand('copy'); a.remove(); }
  toast('কপি করা হয়েছে।');
};

export async function aiTutor({ root }) {
  await loadCss();
  const p = state.profile || {};
  const first = (p.full_name || 'শিক্ষার্থী').trim().split(/\s+/)[0];
  const cl = Number(p.class_level) || null;
  document.body.classList.add('ai-mode');
  const leave = () => { if (!location.hash.startsWith('#/profile/ai-tutor')) { document.body.classList.remove('ai-mode'); window.removeEventListener('hashchange', leave); ctrl?.abort(); } };
  window.addEventListener('hashchange', leave);

  let convs = [], cur = { id: null, title: 'নতুন চ্যাট', messages: [] }, tool = 'ask', busy = false, ctrl = null, quota = null, ready = true, stick = true;

  put(root, html`
    <div class="ait">
      <aside class="ait-side" id="side" aria-label="চ্যাট ইতিহাস">
        <div class="ait-side-head"><button class="btn primary block" id="new" type="button">＋ নতুন চ্যাট</button></div>
        <div class="ait-list" id="list"></div>
        <div class="ait-quota" id="quota"></div>
      </aside>
      <div class="ait-scrim" id="scrim"></div>
      <section class="ait-main">
        <header class="ait-head">
          <button class="icon-btn ait-menu" id="menu" type="button" aria-label="চ্যাট তালিকা">☰</button>
          <a class="icon-btn" href="#/profile" aria-label="প্রোফাইলে ফিরুন">←</a>
          <div class="ait-title"><b id="title">এআই টিউটর</b><span id="sub" class="muted small"></span></div>
          <button class="icon-btn" id="clear" type="button" title="কথোপকথন খালি করুন" aria-label="কথোপকথন খালি করুন">🧹</button>
          <button class="icon-btn" id="del" type="button" title="চ্যাট মুছুন" aria-label="চ্যাট মুছুন">🗑️</button>
        </header>
        <div class="ait-body" id="body" role="log" aria-live="off"></div>
        <button class="ait-jump" id="jump" type="button" hidden aria-label="নিচে যান">↓</button>
        <div class="ait-tools" id="chips" role="toolbar" aria-label="স্টাডি টুল"></div>
        <div class="ait-attach" id="attach" hidden></div>
        <form class="ait-composer" id="f" autocomplete="off">
          <button class="ait-cam" id="cam" type="button" aria-label="ছবি দিন" title="প্রশ্ন বা হাতের লেখার ছবি দিন (একসাথে ৪টি পর্যন্ত)">📷</button>
          <input type="file" id="file" accept="image/*" multiple hidden>
          <textarea id="ta" rows="1" maxlength="2000" aria-label="আপনার প্রশ্ন"></textarea>
          <button class="ait-send" id="send" type="submit" aria-label="পাঠান">➤</button>
          <button class="ait-send stop" id="stop" type="button" aria-label="থামান" hidden>■</button>
        </form>
        <p class="ait-note">এআই ভুল করতে পারে — গুরুত্বপূর্ণ বিষয় বই বা শিক্ষকের সাথে মিলিয়ে নিন। <a href="#/profile/doubt">শিক্ষককে প্রশ্ন করুন</a></p>
      </section>
    </div>`);

  const body = $('#body', root), ta = $('#ta', root);

  // ---- history list
  async function loadConvs() {
    const { data } = await sb.from('ai_conversations').select('id,title,tool,updated_at').order('updated_at', { ascending: false }).limit(100);
    convs = data || []; drawList();
  }
  function drawList() {
    const list = $('#list', root);
    put(list, convs.length ? convs.map((c) => html`<div class="ait-item ${c.id === cur.id ? 'on' : ''}" data-open="${c.id}" tabindex="0" role="button">
        <span class="ait-item-t">${toolOf(c.tool).e} ${c.title}</span><span class="ait-item-d">${fmtDate(c.updated_at)}</span>
        <button class="ait-item-x" data-rm="${c.id}" type="button" aria-label="চ্যাটটি মুছুন">✕</button></div>`)
      : html`<p class="muted small center" style="padding:1rem">এখনো কোনো চ্যাট নেই।</p>`);
    $$('[data-open]', list).forEach((el) => {
      const go = () => { if (!busy) openConv(el.dataset.open); };
      el.addEventListener('click', (e) => { if (e.target.closest('[data-rm]')) return; go(); });
      el.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
    });
    $$('[data-rm]', list).forEach((b) => b.addEventListener('click', (e) => { e.stopPropagation(); removeConv(b.dataset.rm); }));
    $('#del', root).hidden = !cur.id; $('#clear', root).hidden = !cur.id;
  }
  function drawQuota() {
    if (!$('#quota', root)) return;            // the student already left the page
    $('#quota', root).textContent = quota ? `আজকের প্রশ্ন: ${bn(quota.used)}/${bn(quota.limit)}` : '';
    $('#quota', root).classList.toggle('low', !!quota && quota.limit - quota.used <= 3);
  }

  // ---- tool chips + composer
  function drawChips() {
    put($('#chips', root), TOOLS.map((t) => html`<button type="button" class="ait-chip ${t.id === tool ? 'on' : ''}" data-t="${t.id}" title="${t.desc}">${t.e} ${t.name}</button>`));
    $$('[data-t]', root).forEach((b) => b.addEventListener('click', () => { tool = b.dataset.t; drawChips(); ta.placeholder = toolOf(tool).ph; if (!cur.messages.length) drawBody(); ta.focus(); }));
    ta.placeholder = toolOf(tool).ph;
  }
  const grow = () => { ta.style.height = 'auto'; ta.style.height = Math.min(ta.scrollHeight, 160) + 'px'; };
  ta.addEventListener('input', grow);
  ta.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && !matchMedia('(pointer:coarse)').matches) { e.preventDefault(); $('#f', root).requestSubmit(); }
  });

  // ---- messages
  const msgHtml = (m, i, last) => m.role === 'user'
    ? html`<div class="msg user"><div class="bubble">${m.imgs && m.imgs.length ? html`<div class="ait-imgs ${m.imgs.length > 1 ? 'multi' : ''}">${m.imgs.map((u) => html`<img class="ait-img" src="${u}" alt="সংযুক্ত ছবি">`)}</div>` : ''}${m.content}</div></div>`
    : html`<div class="msg bot ${m.error ? 'err' : ''}" data-i="${i}"><div class="bot-av" aria-hidden="true">🎓</div>
        <div class="bubble md">${m.error ? html`<p>${m.error}</p>` : raw(md(m.content))}${m.streaming ? html`<span class="caret"></span>` : ''}${m.streaming && !m.content ? html`<span class="typing"><i></i><i></i><i></i></span>` : ''}</div>
        ${m.streaming ? '' : html`<div class="msg-actions">${m.error ? '' : html`<button type="button" data-copy="${i}">📋 কপি</button>`}${last ? html`<button type="button" data-regen="1">🔄 ${m.error ? 'আবার চেষ্টা' : 'নতুন উত্তর'}</button>` : ''}</div>`}</div>`;
  function drawBody() {
    if (!$('#title', root)) return;            // the student already left the page
    $('#title', root).textContent = cur.title || 'এআই টিউটর';
    $('#sub', root).textContent = cur.id ? toolOf(convs.find((c) => c.id === cur.id)?.tool || tool).name : '';
    if (!cur.messages.length) {
      put(body, html`<div class="ait-welcome">
        <div class="ait-hero">🎓</div>
        <h2>হ্যালো, ${first}! 👋</h2>
        <p class="muted">আমি আপনার পার্সোনাল এআই শিক্ষক${cl ? html` — ${classLabel(cl)}${p.group_name ? ' · ' + groupLabel(p.group_name) : ''}-এর জন্য সাজানো` : ''}। বাংলা বা ইংরেজি, যেকোনো ভাষায় প্রশ্ন করুন।</p>
        ${ready ? '' : html`<div class="alert err">এআই টিউটর এখন চালু নেই। আপনি আগের চ্যাট দেখতে পারবেন; নতুন প্রশ্ন করতে চাইলে <a href="#/profile/doubt">ডাউট সলভিংয়ে শিক্ষককে</a> লিখুন।</div>`}
        <div class="ait-tools-grid">${TOOLS.map((t) => html`<button type="button" class="ait-card ${t.id === tool ? 'on' : ''}" data-t2="${t.id}"><span class="e">${t.e}</span><b>${t.name}</b><span class="muted small">${t.desc}</span></button>`)}</div>
        <div class="ait-sugg"><p class="small muted">${toolOf(tool).e} ${toolOf(tool).name} — একটি প্রশ্ন বেছে নিন বা নিজের প্রশ্ন লিখুন:</p>
          ${suggestions(tool, cl).map((s) => html`<button type="button" class="ait-sg" data-sg="${s}">${s}</button>`)}</div>
      </div>`);
      $$('[data-t2]', body).forEach((b) => b.addEventListener('click', () => { tool = b.dataset.t2; drawChips(); drawBody(); ta.focus(); }));
      $$('[data-sg]', body).forEach((b) => b.addEventListener('click', () => { ta.value = b.dataset.sg; grow(); if (tool === 'summary' || tool === 'check') ta.focus(); else send(); }));
    } else {
      put(body, cur.messages.map((m, i) => msgHtml(m, i, i === cur.messages.length - 1 && !busy)));
      wireActions();
    }
    drawList(); if (!cur.messages.length) body.scrollTop = 0; else if (stick) scrollEnd();
  }
  function wireActions() {
    $$('[data-copy]', body).forEach((b) => b.addEventListener('click', () => copyText(cur.messages[Number(b.dataset.copy)].content)));
    $$('[data-regen]', body).forEach((b) => b.addEventListener('click', () => send('', true)));
  }
  const scrollEnd = () => { body.scrollTop = body.scrollHeight; };
  body.addEventListener('scroll', () => {
    stick = body.scrollHeight - body.scrollTop - body.clientHeight < 80; $('#jump', root).hidden = stick;
  });
  $('#jump', root).addEventListener('click', () => { stick = true; scrollEnd(); $('#jump', root).hidden = true; });

  // light update of the streaming bubble (no full re-render → smooth)
  let raf = 0;
  function paintLast() {
    if (raf) return; raf = requestAnimationFrame(() => {
      raf = 0; const m = cur.messages[cur.messages.length - 1], el = $(`.msg.bot[data-i="${cur.messages.length - 1}"] .bubble`, body); if (!el || !m) return;
      el.innerHTML = md(m.content) + (m.streaming ? '<span class="caret"></span>' + (m.content ? '' : '<span class="typing"><i></i><i></i><i></i></span>') : ''); if (stick) scrollEnd();
    });
  }

  function setBusy(v) { busy = v; $('#send', root).hidden = v; $('#stop', root).hidden = !v; $('#f', root).classList.toggle('busy', v); }

  // ---- photo attach (up to MAX_PICS, each shrunk in the browser; sent to the AI, never stored)
  const MAX_PICS = 4, MAX_TOTAL = 6_500_000;
  let pics = [], regenPhotos = [];
  const attach = $('#attach', root), fileIn = $('#file', root);
  function setPics(list) {
    pics = list;
    if (!list.length) { attach.hidden = true; attach.innerHTML = ''; return; }
    attach.hidden = false;
    put(attach, html`${list.map((p, i) => html`<div class="ait-thumb"><img src="${p.url}" alt="নির্বাচিত ছবি ${bn(i + 1)}"><button type="button" data-rm="${i}" aria-label="ছবি সরান">✕</button></div>`)}<span class="muted small">${bn(list.length)}/${bn(MAX_PICS)} ছবি${list.length < MAX_PICS ? ' — আরও দিতে 📷 চাপুন' : ''}। প্রশ্নটি লিখে বা সরাসরি পাঠান</span>`);
    $$('[data-rm]', attach).forEach((b) => b.addEventListener('click', () => setPics(pics.filter((_, j) => j !== Number(b.dataset.rm)))));
  }
  async function shrink(file) {
    const url = URL.createObjectURL(file);
    try {
      const img = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = url; });
      const k = Math.min(1, 1280 / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas'); c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
      const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
      const dataUrl = c.toDataURL('image/jpeg', 0.82);
      return { url: dataUrl, send: { mime: 'image/jpeg', data: dataUrl.split(',')[1] } };
    } finally { URL.revokeObjectURL(url); }
  }
  $('#cam', root).addEventListener('click', () => { if (!busy) fileIn.click(); });
  fileIn.addEventListener('change', async () => {
    const files = [...(fileIn.files || [])]; fileIn.value = '';
    if (!files.length) return;
    let next = pics.slice(), skipped = 0;
    for (const f of files) {
      if (!/^image\//.test(f.type)) { toast('শুধু ছবি দেওয়া যাবে।', 'err'); continue; }
      if (next.length >= MAX_PICS) { skipped++; continue; }
      try {
        const p = await shrink(f);
        if (p.send.data.length > 2_600_000) { toast('একটি ছবি অনেক বড় — কাছ থেকে ছোট করে তুলুন।', 'err'); continue; }
        if (next.reduce((n, x) => n + x.send.data.length, 0) + p.send.data.length > MAX_TOTAL) { toast('ছবিগুলো মিলিয়ে অনেক বড় হয়ে গেছে। কম ছবি দিন।', 'err'); continue; }
        next.push(p);
      } catch { toast('একটি ছবি খোলা যায়নি। অন্য ছবি দিন।', 'err'); }
    }
    if (skipped) toast(`একসাথে সর্বোচ্চ ${bn(MAX_PICS)}টি ছবি দেওয়া যায়।`, 'err');
    setPics(next); ta.focus();
  });

  // ---- send / regenerate
  async function send(textArg, regenerate = false) {
    if (busy) return;
    const text = (textArg || ta.value).trim();
    const photos = regenerate ? [] : pics.slice();
    if (!regenerate && !text && !photos.length) return;
    if (regenerate && (!cur.id)) return;
    const prevMessages = cur.messages.slice();
    if (regenerate) { while (cur.messages.length && cur.messages[cur.messages.length - 1].role === 'assistant') cur.messages.pop(); }
    else { cur.messages.push({ role: 'user', content: text, imgs: photos.length ? photos.map((p) => p.url) : undefined, photos: photos.length ? photos.map((p) => p.send) : undefined }); ta.value = ''; grow(); setPics([]); }
    regenPhotos = []; if (regenerate) { const lu = [...cur.messages].reverse().find((m) => m.role === 'user'); if (lu && lu.photos) regenPhotos = lu.photos; }
    const bot = { role: 'assistant', content: '', streaming: true }; cur.messages.push(bot);
    stick = true; setBusy(true); drawBody();
    ctrl = new AbortController();
    let failed = null;
    try {
      const res = await fetch(FN(), { method: 'POST', headers: await authHeaders(), signal: ctrl.signal,
        body: JSON.stringify({ message: regenerate ? undefined : text, tool, conversation_id: cur.id || undefined, regenerate: regenerate || undefined, images: (photos.length ? photos.map((p) => p.send) : regenPhotos).length ? (photos.length ? photos.map((p) => p.send) : regenPhotos) : undefined }) });
      if (!res.ok) {
        let j = {}; try { j = await res.json(); } catch { /* not json */ }
        failed = { status: res.status, code: j.code || j.error, msg: j.error, conv: j.conversation_id };
        if (j.used != null) { quota = { used: j.used, limit: j.limit }; drawQuota(); }
      } else {
        const reader = res.body.getReader(), dec = new TextDecoder(); let buf = '';
        while (true) {
          const { value, done } = await reader.read(); if (done) break;
          buf += dec.decode(value, { stream: true });
          const parts = buf.split(/\r?\n\r?\n/); buf = parts.pop();
          for (const blk of parts) {
            const ev = /^event:\s*(\w+)/m.exec(blk)?.[1], data = blk.split(/\r?\n/).filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trim()).join('');
            if (!ev || !data) continue; let d; try { d = JSON.parse(data); } catch { continue; }
            if (ev === 'meta') { cur.id = d.conversation_id; cur.title = d.title; quota = { used: d.used, limit: d.limit }; drawQuota(); }
            else if (ev === 'delta') { bot.content += d.t; paintLast(); }
            else if (ev === 'done') { bot.id = d.message_id; quota = { used: d.used, limit: d.limit }; drawQuota(); }
            else if (ev === 'error') { failed = { code: d.error, partial: !!bot.content }; }
          }
        }
      }
    } catch (e) {
      if (e.name !== 'AbortError') { failed = { status: e.status, code: 'NETWORK' }; console.warn('AI tutor request failed:', e); }
    }
    ctrl = null; bot.streaming = false; if (raf) { cancelAnimationFrame(raf); raf = 0; }
    if (failed && !bot.content) {
      const saved = failed.conv || null;              // only a 502 tells us the server already saved the question → retry bubble
      if (!saved || [400, 401, 403].includes(failed.status) || failed.code === 'QUOTA' || failed.code === 'NETWORK') {
        cur.messages = prevMessages; if (!regenerate) { ta.value = text; grow(); if (photos.length) setPics(photos); } if (failed.status === 404) ready = false;
        toast(friendly(failed.code, failed.status, failed.msg), 'err');
      } else {
        if (saved) cur.id = saved;
        bot.error = friendly(failed.code, failed.status, failed.msg);
      }
    } else if (!failed && !bot.content) { bot.error = 'উত্তর থামানো হয়েছে।'; }
    else if (failed && bot.content) { bot.content += '\n\n_(উত্তরটি অসম্পূর্ণ থেকে গেছে — "নতুন উত্তর" চাপুন)_'; }
    setBusy(false);
    if (!failed || bot.content) logActivity('ai_tutor', { tool });
    await loadConvs(); drawBody();
  }

  // ---- conversations
  async function openConv(id) {
    try {
      const rows = must(await sb.from('ai_messages').select('id,role,content').eq('conversation_id', id).order('created_at', { ascending: true }).limit(200));
      const c = convs.find((x) => x.id === id);
      cur = { id, title: c?.title || 'চ্যাট', messages: rows.map((r) => ({ id: r.id, role: r.role, content: r.content })) };
      if (c?.tool) tool = c.tool;
      stick = true; drawChips(); drawBody(); closeDrawer(); setTimeout(scrollEnd, 0);
    } catch (e) { toast(errMsg(e), 'err'); }
  }
  function newChat() {
    if (busy) return;
    cur = { id: null, title: 'নতুন চ্যাট', messages: [] }; stick = true; drawBody(); closeDrawer(); ta.focus();
  }
  async function removeConv(id) {
    if (busy) return;
    if (!(await confirmBox('এই চ্যাটটি স্থায়ীভাবে মুছে ফেলবেন?', { yes: 'মুছুন' }))) return;
    const { error } = await sb.from('ai_conversations').delete().eq('id', id);
    if (error) return toast(errMsg(error), 'err');
    toast('চ্যাট মুছে ফেলা হয়েছে।'); if (cur.id === id) cur = { id: null, title: 'নতুন চ্যাট', messages: [] };
    await loadConvs(); drawBody();
  }
  async function clearConv() {
    if (busy || !cur.id) return;
    if (!(await confirmBox('এই চ্যাটের সব বার্তা মুছে খালি করবেন? (চ্যাটটি তালিকায় থাকবে)', { yes: 'খালি করুন' }))) return;
    const { error } = await sb.from('ai_messages').delete().eq('conversation_id', cur.id);
    if (error) return toast(errMsg(error), 'err');
    cur.messages = []; toast('কথোপকথন খালি করা হয়েছে।'); drawBody();
  }

  // ---- mobile drawer
  const side = $('#side', root), scrim = $('#scrim', root);
  const openDrawer = () => { side.classList.add('open'); scrim.classList.add('open'); };
  function closeDrawer() { side.classList.remove('open'); scrim.classList.remove('open'); }
  $('#menu', root).addEventListener('click', openDrawer); scrim.addEventListener('click', closeDrawer);

  $('#new', root).addEventListener('click', newChat);
  $('#del', root).addEventListener('click', () => removeConv(cur.id));
  $('#clear', root).addEventListener('click', clearConv);
  $('#stop', root).addEventListener('click', () => ctrl?.abort());
  $('#f', root).addEventListener('submit', (e) => { e.preventDefault(); send(); });

  // ---- start
  drawChips(); drawBody(); drawQuota(); grow();
  loadConvs().catch(() => { /* migration not run yet: page still opens */ });
  fnStatus().then((s) => { if (s) { ready = !!s.enabled; quota = { used: s.used, limit: s.limit }; drawQuota(); } else ready = false; if (!cur.messages.length && !busy) drawBody(); });
}
