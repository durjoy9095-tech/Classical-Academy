// Student pages: dashboard, courses, course player, store, cart, library.
import { html, put, icon, $, $$, errMsg, toast, must, money, bn, num, fmtDT, fmtDate, classLabel, groupLabel, PRODUCT_KINDS, ORDER_STATUS, PAY_METHODS,
  safeUrl, ytEmbed, empty, debounce, formObj, btnBusy, confirmBox, gradeOf, raw, courseWindow } from '../lib.js';
import { sb, state, uid, getSetting, logActivity, signedUrl, getBookmarkSet, toggleBookmark } from '../db.js';
import { navigate } from '../router.js';
import { divisions, districtsOf, upazilasOf } from '../bdgeo.js';
import { courseCard, productCard, thumb, avatar, backLink, statusBadge } from '../components.js';
import { courseExtras } from './course-extras.js';
import { saveOffline, isOffline, offlineSupported } from '../offline.js';
import { openReader, readFromUrl, readFromStorage, canRead, driveRemote, driveFetchFull } from '../reader.js';

const groupOk = (item, p) => !item.group_name || !p.group_name || item.group_name === p.group_name;

// ------------------------------------------------------------------ data helpers
async function myEnrollments() {
  const sel = 'course_id, created_at, course:courses(*, teacher:teachers(full_name), subject:subjects(name))';
  const [rows, tr] = await Promise.all([sb.from('enrollments').select(sel).eq('user_id', uid()), sb.from('free_trials').select(sel.replace('created_at', 'created_at, expires_at, status')).eq('user_id', uid())]);
  const have = new Set(must(rows).map((r) => r.course_id));
  const trials = (tr.data || []).filter((t) => t.status !== 'revoked' && new Date(t.expires_at) > new Date() && !have.has(t.course_id)).map((t) => ({ ...t, trial: true }));
  return [...rows.data, ...trials].filter((r) => r.course);
}
async function progressMap(courseIds) {
  if (!courseIds.length) return {};
  const [ls, done] = await Promise.all([
    sb.from('lessons').select('id,course_id').in('course_id', courseIds),
    sb.from('lesson_progress').select('lesson_id').eq('user_id', uid()),
  ]);
  const doneSet = new Set((done.data || []).map((d) => d.lesson_id));
  const out = {};
  courseIds.forEach((id) => { out[id] = { total: 0, done: 0 }; });
  (ls.data || []).forEach((l) => { out[l.course_id].total++; if (doneSet.has(l.id)) out[l.course_id].done++; });
  Object.values(out).forEach((o) => { o.pct = o.total ? Math.round((o.done / o.total) * 100) : 0; });
  return out;
}
async function ownedProductIds() {
  const rows = must(await sb.from('order_items').select('product_id, orders!inner(status,user_id)').in('orders.status', ['paid', 'processing', 'shipped', 'delivered']).eq('orders.user_id', uid()));
  return new Set(rows.map((r) => r.product_id));
}
async function cartCount() {
  const { count } = await sb.from('cart_items').select('*', { count: 'exact', head: true }).eq('user_id', uid());
  return count || 0;
}

// ------------------------------------------------------------------ dashboard
export async function home({ root }) {
  const p = state.profile, nowISO = new Date().toISOString();
  const [enr, anns, att, exams] = await Promise.all([
    myEnrollments(),
    sb.from('announcements').select('*').eq('is_published', true).order('created_at', { ascending: false }).limit(4),
    sb.from('exam_attempts').select('*, exam:exams(title,total_marks,pass_marks)').eq('user_id', uid()).order('started_at', { ascending: false }),
    sb.from('exams').select('*, subject:subjects(name)').eq('is_published', true).eq('class_level', p.class_level || 0).or(`end_at.is.null,end_at.gt.${nowISO}`).order('start_at', { nullsFirst: false }).limit(20),
  ]);
  const ids = enr.map((e) => e.course_id);
  const prog = await progressMap(ids);
  let live = [];
  if (ids.length) {
    const since = new Date(Date.now() - 2 * 3600e3).toISOString();
    live = must(await sb.from('lessons').select('id,title,live_at,video_url,course_id').in('course_id', ids).eq('kind', 'live').gte('live_at', since).order('live_at').limit(5));
  }
  const attempted = new Set((att.data || []).map((a) => a.exam_id));
  const upcoming = (exams.data || []).filter((e) => groupOk(e, p) && !attempted.has(e.id)).slice(0, 4);
  const results = (att.data || []).filter((a) => a.status !== 'in_progress' && a.exam).slice(0, 4);
  const lessonsDone = Object.values(prog).reduce((s, o) => s + o.done, 0);
  const graded = (att.data || []).filter((a) => a.status === 'graded' && a.exam?.total_marks > 0);
  const avg = graded.length ? Math.round(graded.reduce((s, a) => s + (a.total_score / a.exam.total_marks) * 100, 0) / graded.length) : null;
  const hr = new Date().getHours();
  const hello = hr < 5 ? 'শুভ রাত্রি' : hr < 12 ? 'শুভ সকাল' : hr < 16 ? 'শুভ দুপুর' : hr < 19 ? 'শুভ বিকাল' : 'শুভ সন্ধ্যা';

  put(root, html`
    <div class="greet">${avatar(p.avatar_url, p.full_name, 'lg')}
      <div><p>${hello}!</p><h2>স্বাগতম, ${p.full_name}</h2>
        <p>${classLabel(p.class_level)}${p.group_name ? ' · ' + groupLabel(p.group_name) : ''} · @${p.username || ''}</p></div></div>

    <div class="grid g-stats section">
      <div class="card stat"><b>${num(enr.length)}</b><span>ভর্তি করা কোর্স</span></div>
      <div class="card stat"><b>${num(lessonsDone)}</b><span>সম্পন্ন পাঠ</span></div>
      <div class="card stat"><b>${num(att.data?.length || 0)}</b><span>অংশ নেওয়া পরীক্ষা</span></div>
      <div class="card stat"><b>${avg == null ? '—' : num(avg) + '%'}</b><span>গড় ফলাফল</span></div>
    </div>

    <div class="section"><div class="quick">
      ${[['/courses', 'courses', 'কোর্স'], ['/store', 'store', 'স্টোর'], ['/library', 'library', 'লাইব্রেরি'], ['/exams', 'exam', 'পরীক্ষা'], ['/profile/doubt', 'help', 'ডাউট সলভ'], ['/profile/bookmarks', 'bookmark', 'বুকমার্ক']]
        .map(([to, ic, t]) => html`<a href="#${to}">${icon(ic, 26)}<span>${t}</span></a>`)}</div></div>

    ${live.length ? html`<div class="section"><div class="section-head"><h2>লাইভ ক্লাস</h2></div><div class="list">
      ${live.map((l) => html`<a class="li" href="#/course/${l.course_id}"><div class="ico-box">${icon('live', 22)}</div><div class="grow"><h4>${l.title}</h4>
        <p class="muted small">${fmtDT(l.live_at)}</p></div><span class="badge ${new Date(l.live_at) <= new Date() ? 'err' : ''}">${new Date(l.live_at) <= new Date() ? '● লাইভ' : 'আসন্ন'}</span></a>`)}</div></div>` : ''}

    <div class="section"><div class="section-head"><h2>আমার কোর্স</h2><a href="#/courses">সব দেখুন</a></div>
      ${enr.length ? html`<div class="grid g2">${enr.slice(0, 4).map((e) => courseCard(e.course, { progress: prog[e.course_id]?.pct || 0 }))}</div>`
        : html`<div class="card">${empty('এখনো কোনো কোর্সে ভর্তি হননি।', 'courses')}<p class="center"><a class="btn primary" href="#/courses">কোর্স দেখুন</a></p><br></div>`}</div>

    <div class="two-col half">
      <div class="section"><div class="section-head"><h2>আসন্ন পরীক্ষা</h2><a href="#/exams">সব দেখুন</a></div>
        ${upcoming.length ? html`<div class="list">${upcoming.map((e) => html`<a class="li" href="#/exams"><div class="ico-box">${icon('exam', 22)}</div><div class="grow"><h4>${e.title}</h4>
          <p class="muted small">${e.start_at ? fmtDT(e.start_at) : 'যেকোনো সময়'} · ${bn(e.duration_minutes)} মিনিট</p></div></a>`)}</div>` : html`<div class="card">${empty('কোনো আসন্ন পরীক্ষা নেই।', 'exam')}</div>`}</div>
      <div class="section"><div class="section-head"><h2>সাম্প্রতিক ফলাফল</h2></div>
        ${results.length ? html`<div class="list">${results.map((a) => { const t = a.exam.total_marks; const pct = t ? Math.round((a.total_score / t) * 100) : 0;
          return html`<a class="li" href="#/result/${a.id}"><div class="ico-box">${icon('chart', 22)}</div><div class="grow"><h4>${a.exam.title}</h4>
          <p class="muted small">${a.status === 'graded' ? `${num(a.total_score)}/${num(t)} · গ্রেড ${gradeOf(pct).g}` : 'লিখিত খাতা মূল্যায়নাধীন'}</p></div></a>`; })}</div>` : html`<div class="card">${empty('এখনো কোনো ফলাফল নেই।', 'chart')}</div>`}</div>
    </div>

    <div class="section"><div class="section-head"><h2>ঘোষণা</h2></div>
      ${anns.data?.length ? html`<div class="list">${anns.data.map((a) => html`<div class="li"><div class="ico-box">${icon('bell', 20)}</div><div class="grow"><h4>${a.title}</h4>
        ${a.body ? html`<p class="muted small">${a.body}</p>` : ''}<span class="small muted">${fmtDate(a.created_at)}</span></div></div>`)}</div>` : html`<div class="card">${empty('কোনো নতুন ঘোষণা নেই।', 'bell')}</div>`}</div>`);
}

// ------------------------------------------------------------------ courses list
export async function courses({ root, query }) {
  const p = state.profile;
  let cls = Number(query.class) || p.class_level || 6;
  const tab = query.tab === 'all' ? 'all' : 'mine';
  const [enr, bm] = await Promise.all([myEnrollments(), getBookmarkSet()]);
  const enrolledIds = new Set(enr.map((e) => e.course_id));
  const prog = await progressMap([...enrolledIds]);

  put(root, html`
    <div class="section-head"><h2>কোর্স</h2></div>
    <div class="tabs"><button class="tab ${tab === 'mine' ? 'active' : ''}" data-tab="mine">আমার কোর্স (${num(enr.length)})</button>
      <button class="tab ${tab === 'all' ? 'active' : ''}" data-tab="all">সব কোর্স</button></div>
    <div id="filters" class="filters" ${tab === 'mine' ? 'hidden' : ''}>
      <div class="search">${icon('search', 18)}<input id="q" placeholder="কোর্স খুঁজুন…"></div>
      <select id="cls">${[6, 7, 8, 9, 10].map((c) => html`<option value="${c}" ${c === cls ? 'selected' : ''}>${classLabel(c)}</option>`)}</select>
      <select id="subj"><option value="">সব বিষয়</option></select></div>
    <div id="list"></div>`);

  $$('[data-tab]', root).forEach((b) => b.addEventListener('click', () => navigate(`/courses?tab=${b.dataset.tab}&class=${cls}&keep=1`)));
  const list = $('#list', root);
  if (tab === 'mine') {
    put(list, enr.length ? html`<div class="grid g2">${enr.map((e) => courseCard(e.course, { progress: prog[e.course_id]?.pct || 0 }))}</div>`
      : html`<div class="card">${empty('আপনি এখনো কোনো কোর্সে ভর্তি হননি।', 'courses')}<p class="center"><button class="btn primary" data-tab2>সব কোর্স দেখুন</button></p><br></div>`);
    $('[data-tab2]', root)?.addEventListener('click', () => navigate('/courses?tab=all'));
    return;
  }
  const [cs, subs] = await Promise.all([
    sb.from('courses').select('*, teacher:teachers(full_name), subject:subjects(name)').eq('is_published', true).eq('class_level', cls).order('created_at', { ascending: false }).limit(200),
    sb.from('subjects').select('*').eq('class_level', cls).order('name'),
  ]);
  must(cs);
  const all = cs.data.filter((c) => groupOk(c, p) || cls !== p.class_level);
  $('#subj', root).insertAdjacentHTML('beforeend', (subs.data || []).map((s) => html`<option value="${s.id}">${s.name}</option>`.s).join(''));
  const draw = () => {
    const q = $('#q', root).value.trim().toLowerCase(), s = $('#subj', root).value;
    const rows = all.filter((c) => (!s || c.subject_id === s) && (!q || c.title.toLowerCase().includes(q)));
    put(list, rows.length ? html`<div class="grid g2">${rows.map((c) => courseCard(c, { enrolled: enrolledIds.has(c.id) }))}</div>` : empty('কোনো কোর্স পাওয়া যায়নি।', 'courses'));
  };
  $('#q', root).addEventListener('input', debounce(draw, 150)); $('#subj', root).addEventListener('change', draw);
  $('#cls', root).addEventListener('change', (e) => navigate(`/courses?tab=all&class=${e.target.value}&keep=1`));
  draw();
}

// ------------------------------------------------------------------ course detail + player
export async function course({ root, params, stale }) {
  const id = params.id;
  const c = must(await sb.from('courses').select('*, teacher:teachers(*), subject:subjects(name)').eq('id', id).maybeSingle());
  if (!c) return put(root, html`${backLink('/courses')}<div class="card">${empty('কোর্সটি পাওয়া যায়নি।', 'courses')}</div>`);
  const [enrR, lessonsR, doneR, prodR, bm, trialR] = await Promise.all([
    sb.from('enrollments').select('id').eq('user_id', uid()).eq('course_id', id).maybeSingle(),
    sb.from('lessons').select('*').eq('course_id', id).order('position').order('created_at'),
    sb.from('lesson_progress').select('lesson_id').eq('user_id', uid()),
    c.price > 0 ? sb.from('products').select('id').eq('course_id', id).eq('is_published', true).maybeSingle() : Promise.resolve({ data: null }),
    getBookmarkSet(),
    sb.from('free_trials').select('expires_at,status').eq('user_id', uid()).eq('course_id', id).maybeSingle(),
  ]);
  const trial = trialR.data && trialR.data.status !== 'revoked' && new Date(trialR.data.expires_at) > new Date() ? trialR.data : null;
  const enrolled = !!enrR.data || !!trial;
  const lessons = lessonsR.data || [];
  const done = new Set((doneR.data || []).map((d) => d.lesson_id));
  let active = lessons.find((l) => !done.has(l.id)) || lessons[0] || null;
  let bookmarked = bm.has(`course:${id}`);
  const t = c.teacher;

  const draw = () => {
    const pct = lessons.length ? Math.round((lessons.filter((l) => done.has(l.id)).length / lessons.length) * 100) : 0;
    put(root, html`
      ${backLink('/courses')}
      <div class="two-col split">
        <div>
          ${enrolled || active?.is_preview ? playerBlock(active, done) : html`<div class="thumb card" style="aspect-ratio:16/9;border-radius:var(--r)">${safeUrl(c.thumbnail_url) ? html`<img src="${safeUrl(c.thumbnail_url)}" alt="">` : icon('courses', 60)}</div>`}
          <div class="card pad mt">
            <div class="row between wrap gap"><h2 style="margin:0">${c.title}</h2>
              <button class="icon-btn" id="bm" aria-label="বুকমার্ক" style="${bookmarked ? 'background:var(--p600);color:#fff' : ''}">${icon('bookmark', 20)}</button></div>
            <div class="meta mt"><span>${classLabel(c.class_level)}</span>${c.group_name ? html`<span>· ${groupLabel(c.group_name)}</span>` : ''}${c.subject?.name ? html`<span>· ${c.subject.name}</span>` : ''}
              <span class="badge ${c.price > 0 ? '' : 'free'}">${c.discount_percent > 0 && c.price > 0 ? html`<s class="muted">${money(c.price)}</s> ${money(Math.round(c.price * (100 - c.discount_percent) / 100))} <small>(${bn(c.discount_percent)}% ছাড়)</small>` : money(c.price)}</span>${c.duration_text ? html`<span>· ${c.duration_text}</span>` : ''}</div>
            ${c.start_date || c.end_date ? html`<div class="meta mt small">📅 ${c.start_date ? 'শুরু: ' + fmtDate(c.start_date) : ''}${c.start_date && c.end_date ? ' · ' : ''}${c.end_date ? 'শেষ: ' + fmtDate(c.end_date) : ''}</div>` : ''}
            ${enrolled && courseWindow(c) === 'upcoming' ? html`<div class="alert info mt">⏳ ক্লাস শুরু হবে <b>${fmtDate(c.start_date)}</b> তারিখে। আপনার ভর্তি নিশ্চিত আছে — শুরুর দিন থেকে পাঠগুলো এখানেই খুলবে।</div>` : ''}
            ${trial ? html`<div class="alert info mt">ফ্রি ট্রায়াল চালু আছে — মেয়াদ শেষ: ${fmtDT(trial.expires_at)}</div>` : ''}
            ${(c.objectives || []).length ? html`<h4 class="mt">কোর্স শেষে যা শিখবেন</h4><ul class="small">${c.objectives.map((o) => html`<li>${o}</li>`)}</ul>` : ''}
            ${c.description ? html`<p class="mt" style="white-space:pre-line">${c.description}</p>` : ''}
            ${enrolled ? html`<div class="mt"><div class="progress"><i style="width:${pct}%"></i></div><div class="meta small mt">অগ্রগতি: ${bn(pct)}% (${bn(done.size)}/${bn(lessons.length)} পাঠ)</div></div>` : ''}
            ${enrolled ? '' : enrollBox()}
            ${enrolled && !trial && c.price == 0 ? html`<p class="mt"><button class="linklike muted small" id="leave">কোর্স থেকে বের হন</button></p>` : ''}
          </div>
        </div>
        <div>
          <div class="card pad"><h3>পাঠসমূহ</h3>
            ${lessons.length ? html`<div class="list">${lessons.map((l, i) => html`${l.section && l.section !== lessons[i - 1]?.section ? html`<h4 class="small muted" style="margin:.6rem 0 .2rem">${l.section}</h4>` : ''}<button class="lesson ${active?.id === l.id ? 'active' : ''} ${done.has(l.id) ? 'done' : ''}" data-l="${l.id}">
              <span class="ico-box">${done.has(l.id) ? icon('check', 18) : icon(l.kind === 'live' ? 'live' : ['note', 'pdf', 'slides', 'qbank'].includes(l.kind) ? 'file' : 'video', 18)}</span>
              <span class="grow"><b>${bn(i + 1)}. ${l.title}</b>${l.kind === 'live' ? html`<br><span class="small muted">${fmtDT(l.live_at)}</span>` : ''}</span>
              ${l.is_preview && !enrolled ? html`<span class="badge free">ফ্রি প্রিভিউ</span>` : ''}</button>`)}</div>`
              : html`<p class="muted">${enrolled && courseWindow(c) === 'upcoming' ? 'কোর্স শুরু হলে পাঠসমূহ এখানে দেখা যাবে।' : enrolled ? 'এই কোর্সে এখনো কোনো পাঠ যোগ করা হয়নি।' : 'ভর্তি হলে পাঠসমূহ দেখতে পাবেন।'}</p>`}
          </div>
          ${t ? html`<div class="card pad mt center"><h3>শিক্ষক</h3>${avatar(t.avatar_url, t.full_name, 'lg')}<b>${t.full_name}</b>
            <p class="muted small">${[t.subject, t.qualification].filter(Boolean).join(' · ')}</p>${t.experience ? html`<p class="small">অভিজ্ঞতা: ${t.experience}</p>` : ''}${t.bio ? html`<p class="small muted">${t.bio}</p>` : ''}</div>` : ''}
        </div>
      </div>
      <div id="cx"></div>`);
    wire(); courseExtras($('#cx', root), c, enrolled);
  };

  const enrollBox = () => c.price > 0
    ? (prodR.data ? html`<div class="row gap wrap mt"><button class="btn primary" id="buy">${icon('cart', 18)} ${money(c.price)} – এখনই কিনুন</button><button class="btn soft" id="addcart">কার্টে যোগ করুন</button></div>`
      : html`<p class="alert info mt">এই কোর্সটি শীঘ্রই কেনার জন্য উপলব্ধ হবে।</p>`)
    : html`<div class="mt"><button class="btn primary" id="enroll">বিনামূল্যে ভর্তি হন</button></div>`;

  function playerBlock(l, doneSet) {
    if (!l) return html`<div class="card">${empty('কোনো পাঠ নেই।', 'video')}</div>`;
    const yt = ytEmbed(l.video_url), url = safeUrl(l.video_url);
    let body;
    const recYt = l.kind === 'live' && l.live_state === 'ended' ? ytEmbed(l.recording_url) : null;
    const recUrl = l.kind === 'live' && l.live_state === 'ended' ? safeUrl(l.recording_url) : null;
    if (recYt) body = html`<iframe class="player" src="${recYt}" title="${l.title}" allow="accelerometer; encrypted-media; picture-in-picture" allowfullscreen></iframe>`;
    else if (recUrl && /\.(mp4|webm)(\?|#|$)/i.test(recUrl)) body = html`<video class="player" controls controlslist="nodownload" src="${recUrl}"></video>`;
    else if (l.kind === 'live') {
      const due = l.live_state === 'live' || (l.live_state === 'scheduled' && l.live_at && new Date(l.live_at) <= new Date());
      const st = l.live_state === 'ended' ? 'ended' : due ? 'live' : 'scheduled', rec = safeUrl(l.recording_url);
      body = html`<div class="card pad center"><div class="ico-box" style="margin:0 auto .6rem;width:56px;height:56px">${icon('live', 28)}</div><h3>${l.title}</h3>
        <p class="muted">${l.live_at ? fmtDT(l.live_at) : 'সময় শীঘ্রই জানানো হবে'}</p>
        ${st === 'live' ? html`<a class="btn primary" href="#/live/${l.id}">● লাইভ ক্লাসে যোগ দিন</a>`
          : st === 'ended' ? html`<p class="small muted">ক্লাস শেষ হয়েছে।</p><a class="btn primary" href="#/live/${l.id}">${rec ? 'রেকর্ডিং দেখুন' : 'ক্লাসরুম খুলুন'}</a>`
          : html`<a class="btn soft" href="#/live/${l.id}">ক্লাসরুমে যান (অপেক্ষা কক্ষ)</a>`}
        ${l.file_path ? html`<div class="mt"><button class="btn soft" id="openfile">📑 ক্লাস স্লাইড দেখুন</button></div>` : ''}</div>`;
    } else if (['note', 'pdf', 'slides', 'qbank'].includes(l.kind) && l.file_path) {
      body = html`<div class="card pad center"><div class="ico-box" style="margin:0 auto .6rem;width:56px;height:56px">${icon('file', 28)}</div><h3>${l.title}</h3>
        <button class="btn primary" id="openfile">ফাইল খুলুন</button>${url ? html` <a class="btn soft" target="_blank" rel="noopener" href="${url}">অতিরিক্ত লিঙ্ক</a>` : ''}</div>`;
    } else if (l.kind === 'note') {
      body = html`<div class="card pad center"><div class="ico-box" style="margin:0 auto .6rem;width:56px;height:56px">${icon('file', 28)}</div><h3>${l.title}</h3>
        ${url ? html`<a class="btn primary" target="_blank" rel="noopener" href="${url}">নোট খুলুন</a>` : ''}</div>`;
    } else if (yt) body = html`<iframe class="player" src="${yt}" title="${l.title}" allow="accelerometer; encrypted-media; picture-in-picture" allowfullscreen></iframe>`;
    else if (url) body = html`<video class="player" controls controlslist="nodownload" src="${url}"></video>`;
    else body = html`<div class="card">${empty('ভিডিও লিঙ্ক যোগ করা হয়নি।', 'video')}</div>`;
    return html`${body}<div class="row between mt"><b>${l.title}</b>${enrolled ? html`<button class="btn ${doneSet.has(l.id) ? 'soft' : 'primary'} sm" id="mark">${doneSet.has(l.id) ? '✓ সম্পন্ন (বাতিল করুন)' : 'সম্পন্ন চিহ্নিত করুন'}</button>` : ''}</div>`;
  }

  function wire() {
    $$('[data-l]', root).forEach((b) => b.addEventListener('click', () => {
      active = lessons.find((l) => l.id === b.dataset.l); draw(); $('.player,.card.pad.center', root)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }));
    $('#openfile', root)?.addEventListener('click', async () => { if (canRead(active.file_path)) return openReader({ title: active.title, load: readFromStorage(active.file_path) }); try { window.open(await signedUrl(active.file_path, 600), '_blank', 'noopener'); } catch (err) { toast(errMsg(err), 'err'); } });
    $('#mark', root)?.addEventListener('click', async (e) => {
      e.target.disabled = true;
      try {
        if (done.has(active.id)) { must(await sb.from('lesson_progress').delete().eq('user_id', uid()).eq('lesson_id', active.id)); done.delete(active.id); }
        else { must(await sb.from('lesson_progress').upsert({ user_id: uid(), lesson_id: active.id })); done.add(active.id); logActivity('lesson_done', { lesson: active.title }); }
        draw();
      } catch (err) { toast(errMsg(err), 'err'); e.target.disabled = false; }
    });
    $('#bm', root)?.addEventListener('click', async () => {
      try { await toggleBookmark('course', id, !bookmarked); bookmarked = !bookmarked; draw(); toast(bookmarked ? 'বুকমার্ক করা হয়েছে।' : 'বুকমার্ক সরানো হয়েছে।'); } catch (err) { toast(errMsg(err), 'err'); }
    });
    $('#enroll', root)?.addEventListener('click', async (e) => {
      btnBusy(e.currentTarget, true, ' অপেক্ষা করুন…');
      const { error } = await sb.from('enrollments').insert({ user_id: uid(), course_id: id });
      if (error) { toast(errMsg(error), 'err'); return btnBusy(e.currentTarget, false); }
      logActivity('enroll', { course: c.title }); toast('কোর্সে ভর্তি সম্পন্ন হয়েছে!'); navigate(`/course/${id}?keep=1`);
    });
    $('#leave', root)?.addEventListener('click', async () => {
      if (!(await confirmBox('এই কোর্স থেকে বের হতে চান? আপনার অগ্রগতি থেকে যাবে।'))) return;
      const { error } = await sb.from('enrollments').delete().eq('user_id', uid()).eq('course_id', id);
      if (error) return toast(errMsg(error), 'err'); toast('কোর্স থেকে বের হয়েছেন।'); navigate('/courses');
    });
    const addCart = async (go) => {
      const { error } = await sb.from('cart_items').upsert({ user_id: uid(), product_id: prodR.data.id, qty: 1 });
      if (error) return toast(errMsg(error), 'err');
      toast('কার্টে যোগ হয়েছে।'); if (go) navigate('/cart');
    };
    $('#buy', root)?.addEventListener('click', () => addCart(true));
    $('#addcart', root)?.addEventListener('click', () => addCart(false));
  }
  draw();
}

// ------------------------------------------------------------------ store
export async function store({ root, query }) {
  const [prods, owned, enrolled, cnt, cats] = await Promise.all([
    sb.from('products').select('*').eq('is_published', true).order('created_at', { ascending: false }),
    ownedProductIds(), myEnrollments(), cartCount(), sb.from('product_categories').select('id,name').order('name'),
  ]);
  must(prods); let cat = '';
  const enrolledIds = new Set(enrolled.map((e) => e.course_id));
  const isOwned = (p) => !p.is_physical && owned.has(p.id) || (p.course_id && enrolledIds.has(p.course_id));
  let kind = query.kind || '';
  put(root, html`
    <div class="section-head"><h2>ডিজিটাল স্টোর</h2><a class="btn soft sm" href="#/cart">${icon('cart', 16)} কার্ট${cnt ? ` (${bn(cnt)})` : ''}</a></div>
    <div class="tabs" id="kinds"><button class="tab active" data-k="">সব</button>${Object.entries(PRODUCT_KINDS).map(([k, v]) => html`<button class="tab" data-k="${k}">${v}</button>`)}</div>
    <div class="filters"><div class="search">${icon('search', 18)}<input id="q" placeholder="পণ্য খুঁজুন…"></div>${(cats.data || []).length ? html`<select id="cat" style="width:auto"><option value="">সব ক্যাটাগরি</option>${cats.data.map((c) => html`<option value="${c.id}">${c.name}</option>`)}</select>` : ''}</div><div id="list"></div>`);
  $('#cat', root)?.addEventListener('change', (e) => { cat = e.target.value; draw(); });
  const list = $('#list', root);
  const draw = () => {
    const q = $('#q', root).value.trim().toLowerCase();
    const rows = prods.data.filter((p) => (!kind || p.kind === kind) && (!cat || p.category_id === cat) && (!q || p.title.toLowerCase().includes(q)));
    put(list, rows.length ? html`<div class="grid g3">${rows.map((p) => productCard(p, isOwned(p)))}</div>` : empty('কোনো পণ্য পাওয়া যায়নি।', 'store'));
  };
  $$('#kinds .tab', root).forEach((b) => { b.classList.toggle('active', b.dataset.k === kind); b.addEventListener('click', () => { kind = b.dataset.k; $$('#kinds .tab', root).forEach((x) => x.classList.toggle('active', x === b)); draw(); }); });
  $('#q', root).addEventListener('input', debounce(draw, 150));
  draw();
}

export async function product({ root, params }) {
  const p = must(await sb.from('products').select('*').eq('id', params.id).maybeSingle());
  if (!p) return put(root, html`${backLink('/store')}<div class="card">${empty('পণ্যটি পাওয়া যায়নি।', 'store')}</div>`);
  const [owned, enrolled] = await Promise.all([ownedProductIds(), myEnrollments()]);
  const soldOut = p.is_physical && p.stock != null && p.stock <= 0;
  const has = !p.is_physical && (owned.has(p.id) || (p.course_id && enrolled.some((e) => e.course_id === p.course_id)));
  const hadPhys = p.is_physical && owned.has(p.id);
  put(root, html`${backLink('/store', 'স্টোরে ফিরুন')}
    <div class="two-col half"><div class="card">${thumb(p.image_url, 'store', 'sq')}</div>
      <div class="card pad"><span class="badge">${PRODUCT_KINDS[p.kind]}</span><h2 class="mt">${p.title}</h2>
        <div class="price" style="font-size:1.6rem">${money(p.price)}</div>
        ${p.is_physical ? html`<div class="alert info mt">📦 এটি ছাপানো বই — আপনার ঠিকানায় ডেলিভারি দেওয়া হবে। ডেলিভারি চার্জ চেকআউটে দেখানো হবে।${hadPhys ? html`<br>✓ আপনি আগে এটি কিনেছেন — <a href="#/profile/orders">অর্ডার দেখুন</a>` : ''}</div>` : ''}
        ${p.description ? html`<p class="mt" style="white-space:pre-line">${p.description}</p>` : ''}
        ${p.sample_url && safeUrl(p.sample_url) ? html`<div class="mt"><button class="btn soft" id="sample">📖 একটু পড়ে নিন</button><span class="muted small"> কেনার আগে নমুনা অংশ পড়ে দেখুন</span></div>` : ''}
        <div class="row gap wrap mt">${has
          ? html`<span class="badge ok">✓ আপনার কেনা</span>${p.course_id ? html`<a class="btn primary" href="#/course/${p.course_id}">কোর্সে যান</a>` : p.file_path ? html`<a class="btn primary" href="#/library?tab=bought">লাইব্রেরিতে খুলুন</a>` : ''}`
          : soldOut ? html`<span class="badge err">স্টক শেষ</span>` : html`<button class="btn primary" id="add">${icon('cart', 18)} কার্টে যোগ করুন</button><button class="btn soft" id="now">এখনই কিনুন</button>`}${p.is_physical && p.stock != null && p.stock > 0 && p.stock <= 5 ? html`<span class="small muted">মাত্র ${bn(p.stock)}টি বাকি</span>` : ''}</div></div></div>`);
  const add = async (go) => {
    const { error } = await sb.from('cart_items').upsert({ user_id: uid(), product_id: p.id, qty: 1 });
    if (error) return toast(errMsg(error), 'err'); toast('কার্টে যোগ হয়েছে।'); if (go) navigate('/cart');
  };
  $('#add', root)?.addEventListener('click', () => add(false)); $('#now', root)?.addEventListener('click', () => add(true));
  $('#sample', root)?.addEventListener('click', () => openReader({ title: `${p.title} — নমুনা অংশ`, load: readFromUrl(p.sample_url) }));
}

// ------------------------------------------------------------------ cart + checkout
export async function cart({ root }) {
  const [items, pay, ship] = await Promise.all([
    sb.from('cart_items').select('qty, product:products(*)').eq('user_id', uid()),
    getSetting('payment'), getSetting('shipping'),
  ]);
  const rows = must(items).filter((i) => i.product && i.product.is_published);
  const total = rows.reduce((s, i) => s + Number(i.product.price) * i.qty, 0);
  const hasPhys = rows.some((i) => i.product.is_physical);
  const home = ship.home_district || 'নোয়াখালী';
  const numbers = [['bkash', pay.bkash], ['nagad', pay.nagad], ['rocket', pay.rocket]].filter(([, v]) => v);
  put(root, html`${backLink('/store', 'স্টোরে ফিরুন')}<h2>আমার কার্ট</h2>
    ${rows.length ? html`
    <div class="two-col split"><div class="list">
      ${rows.map((i) => html`<div class="li">${thumb(i.product.image_url, 'store', '')}
        <div class="grow"><h4>${i.product.title}</h4><p class="muted small">${PRODUCT_KINDS[i.product.kind]} · ${money(i.product.price)}</p></div>
        ${i.product.kind === 'course' ? '' : html`<input type="number" min="1" max="20" value="${i.qty}" data-qty="${i.product.id}" style="width:64px" aria-label="পরিমাণ">`}
        <button class="icon-btn" data-rm="${i.product.id}" aria-label="সরান">${icon('trash', 18)}</button></div>`)}</div>
      <div class="card pad"><h3>অর্ডার সারাংশ</h3><div class="row between"><span>সর্বমোট</span><b class="price" id="sub" style="font-size:1.4rem">${money(total)}</b></div>
        <div class="row between mt" id="feerow" hidden><span>ডেলিভারি চার্জ</span><b id="feeamt"></b></div>
        <div class="row between mt" id="discrow" hidden><span>ছাড় <span id="pctlbl"></span></span><b id="discamt" style="color:var(--ok)"></b></div>
        <div class="row between" id="payrow" hidden><b>মোট পরিশোধযোগ্য</b><b class="price" id="payamt" style="font-size:1.4rem"></b></div>
        <form id="co" class="mt">
          ${hasPhys ? html`<h4>📦 ডেলিভারির তথ্য</h4>${ship.note ? html`<p class="small muted">${ship.note}</p>` : ''}
            <div class="field"><label>প্রাপকের নাম</label><input name="rname" required maxlength="80" value="${state.profile?.full_name || ''}"></div>
            <div class="field"><label>প্রাপকের মোবাইল নম্বর</label><input name="rphone" required inputmode="numeric" maxlength="14" placeholder="01XXXXXXXXX" value="${state.profile?.mobile || ''}"></div>
            <div class="field"><label>বিভাগ</label><select name="division" id="div" required><option value="">— বিভাগ বাছুন —</option>${divisions().map((d) => html`<option value="${d}">${d}</option>`)}</select></div>
            <div class="field"><label>জেলা</label><select name="district" id="dist" required disabled><option value="">— আগে বিভাগ বাছুন —</option></select></div>
            <div class="field"><label>উপজেলা / থানা</label><select name="upazila" id="upz" required disabled><option value="">— আগে জেলা বাছুন —</option></select></div>
            <p class="small muted" id="zonenote">${home}-এর ভেতরে ডেলিভারি চার্জ ${money(Number(ship.inside ?? 100))}, বাইরে ${money(Number(ship.outside ?? 130))}।</p>
            <div class="field"><label>বিস্তারিত ঠিকানা</label><textarea name="address" required maxlength="400" placeholder="গ্রাম/মহল্লা, বাড়ি ও রাস্তার নাম, ল্যান্ডমার্ক"></textarea></div>` : ''}
          ${total > 0 || hasPhys ? html`
            <div class="field"><label>প্রোমো কোড (থাকলে)</label><div class="row gap"><input name="promo" id="promo" maxlength="20" style="text-transform:uppercase;flex:1" placeholder="যেমন: WELCOME10"><button type="button" class="btn soft" id="applypromo">প্রয়োগ করুন</button></div><div class="hint" id="promohint">কোড লিখে "প্রয়োগ করুন" চাপলে ছাড়ের পর কত টাকা দিতে হবে দেখতে পাবেন।</div></div>
            <div id="payfields">
            <div class="alert info"><div class="row between"><span>এই পরিমাণ টাকা পাঠান</span><b class="price" id="sendamt" style="font-size:1.35rem"></b></div>
              ${pay.note ? html`<p class="small" style="margin:.4rem 0 0">${pay.note}</p>` : ''}
              ${numbers.length ? numbers.map(([k, v]) => html`<div class="row between" data-pn="${k}" style="margin-top:.5rem;gap:.5rem"><span><b>${PAY_METHODS[k]}:</b> <span dir="ltr" style="font-size:1.05rem">${v}</span></span><button type="button" class="btn soft sm" data-copy="${v}">কপি</button></div>`) : html`<p class="small">পেমেন্টের তথ্য শীঘ্রই যোগ করা হবে।</p>`}</div>
            <div class="field"><label>পেমেন্ট মাধ্যম</label><select name="method" id="pmethod" required>${Object.entries(PAY_METHODS).map(([k, v]) => html`<option value="${k}">${v}</option>`)}</select></div>
            <div class="field"><label>যে নম্বর থেকে পাঠিয়েছেন</label><input name="phone" inputmode="numeric" maxlength="14" placeholder="01XXXXXXXXX"></div>
            <div class="field"><label>ট্রানজেকশন আইডি (TrxID)</label><input name="trx" id="trx" maxlength="40" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="যেমন: 9ABC1D2EFG"><div class="hint">টাকা পাঠানোর পর বিকাশ/নগদ থেকে আসা মেসেজে TrxID থাকে। হুবহু কপি করে দিন।</div></div></div>` : ''}
          <button class="btn primary block" type="submit" id="cobtn">${total > 0 ? 'অর্ডার নিশ্চিত করুন' : 'বিনামূল্যে সংগ্রহ করুন'}</button>
        </form></div></div>` : html`<div class="card">${empty('আপনার কার্ট খালি।', 'cart')}<p class="center"><a class="btn primary" href="#/store">স্টোরে যান</a></p><br></div>`}`);
  $$('[data-rm]', root).forEach((b) => b.addEventListener('click', async () => {
    const { error } = await sb.from('cart_items').delete().eq('user_id', uid()).eq('product_id', b.dataset.rm);
    if (error) return toast(errMsg(error), 'err'); navigate('/cart?keep=1');
  }));
  $$('[data-qty]', root).forEach((i) => i.addEventListener('change', async () => {
    const q = Math.min(20, Math.max(1, parseInt(i.value, 10) || 1));
    const { error } = await sb.from('cart_items').update({ qty: q }).eq('user_id', uid()).eq('product_id', i.dataset.qty);
    if (error) return toast(errMsg(error), 'err'); navigate('/cart?keep=1');
  }));
  // promo: validate on "apply", show discounted payable amount; a 100% code makes the order free (no payment details needed)
  let pct = 0, appliedCode = '';
  const itemsPay = () => Math.max(0, total - Math.round(total * pct) / 100);
  const feeNow = () => {
    if (!hasPhys) return 0;
    const d = $('#dist', root)?.value || '';
    if (!d) return 0;   // fee appears once the district is chosen
    const f = d === home ? Number(ship.inside ?? 100) : Number(ship.outside ?? 130);
    const fo = Number(ship.free_over || 0);
    return fo > 0 && itemsPay() >= fo ? 0 : f;
  };
  const payable = () => itemsPay() + feeNow();
  const syncPromo = () => {
    const pay = payable(), free = (total > 0 || hasPhys) && pay === 0;
    $('#feerow', root).hidden = !hasPhys;
    $('#feeamt', root).textContent = hasPhys ? (!$('#dist', root)?.value ? 'জেলা বাছুন' : feeNow() === 0 ? 'ফ্রি' : money(feeNow())) : '';
    $('#discrow', root).hidden = !pct;
    $('#payrow', root).hidden = !(pct || hasPhys);
    $('#pctlbl').textContent = pct ? `(${bn(pct)}%)` : '';
    $('#discamt').textContent = pct ? '− ' + money(total - pay).replace('বিনামূল্যে', '৳০') : '';
    const sa = $('#sendamt', root); if (sa) sa.textContent = pay === 0 ? '' : money(pay);
    $('#payamt').textContent = (pct || hasPhys) ? (pay === 0 ? 'বিনামূল্যে' : money(pay)) : '';
    const pf = $('#payfields', root); if (pf) pf.hidden = free;
    $('#cobtn').textContent = free ? 'বিনামূল্যে সংগ্রহ করুন' : 'অর্ডার নিশ্চিত করুন';
  };
  const fill = (sel, list, ph) => { sel.innerHTML = ''; sel.append(new Option(ph, '')); list.forEach((x) => sel.append(new Option(x, x))); sel.disabled = !list.length; };
  $('#div', root)?.addEventListener('change', (e) => { fill($('#dist', root), districtsOf(e.target.value), '— জেলা বাছুন —'); fill($('#upz', root), [], '— আগে জেলা বাছুন —'); syncPromo(); });
  $('#dist', root)?.addEventListener('change', (e) => { fill($('#upz', root), e.target.value ? upazilasOf($('#div', root).value, e.target.value) : [], '— উপজেলা বাছুন —'); syncPromo(); });
  if (rows.length) syncPromo();
  $$('[data-copy]', root).forEach((b) => b.addEventListener('click', async () => {
    const t = b.dataset.copy;
    try { await navigator.clipboard.writeText(t); } catch { const x = document.createElement('input'); x.value = t; document.body.append(x); x.select(); try { document.execCommand('copy'); } catch {} x.remove(); }
    toast('নম্বর কপি হয়েছে: ' + t);
  }));
  const showNum = () => { const m = $('#pmethod', root)?.value; $$('[data-pn]', root).forEach((r) => { r.hidden = m && m !== 'other' && r.dataset.pn !== m; }); };
  $('#pmethod', root)?.addEventListener('change', showNum); showNum();
  $('#promo', root)?.addEventListener('input', () => { if (pct && $('#promo').value.trim().toUpperCase() !== appliedCode) { pct = 0; appliedCode = ''; $('#promohint').textContent = 'কোড বদলেছে — আবার "প্রয়োগ করুন" চাপুন।'; syncPromo(); } });
  $('#applypromo', root)?.addEventListener('click', async (e) => {
    const code = $('#promo').value.trim().toUpperCase(); if (!code) return toast('প্রোমো কোড লিখুন।', 'err');
    btnBusy(e.currentTarget, true, ' যাচাই হচ্ছে…');
    const { data, error } = await sb.rpc('validate_promo', { p_code: code }); btnBusy(e.currentTarget, false);
    if (error) return toast(errMsg(error), 'err');
    if (!data) { pct = 0; appliedCode = ''; syncPromo(); $('#promohint').textContent = 'কোডটি সঠিক নয়, মেয়াদোত্তীর্ণ বা ব্যবহারসীমা শেষ।'; return toast('প্রোমো কোডটি সঠিক নয়।', 'err'); }
    pct = Math.min(100, Number(data)); appliedCode = code; syncPromo();
    $('#promohint').textContent = pct >= 100 ? '✓ কোড প্রযোজ্য — অর্ডারটি বিনামূল্যে, পেমেন্ট তথ্য লাগবে না।' : `✓ কোড প্রযোজ্য — ${bn(pct)}% ছাড়।`;
  });
  $('#co', root)?.addEventListener('submit', async (e) => {
    e.preventDefault(); const v = formObj(e.target); const btn = $('button[type=submit]', e.target);
    const code = (v.promo || '').trim().toUpperCase();
    if (code && code !== appliedCode) return toast('আগে "প্রয়োগ করুন" চেপে প্রোমো কোডটি যাচাই করুন।', 'err');
    const trx = (v.trx || '').replace(/\s/g, '').toUpperCase();
    if (payable() > 0 && !trx) return toast('ট্রানজেকশন আইডি দিন।', 'err');
    if (payable() > 0 && !/^[A-Z0-9_-]{6,30}$/.test(trx)) return toast('ট্রানজেকশন আইডি সঠিক নয়। ৬–৩০টি ইংরেজি অক্ষর/অঙ্ক হবে, মেসেজ থেকে হুবহু কপি করুন।', 'err');
    if (payable() > 0 && (v.phone || '').trim() && !/^(\+?88)?01[0-9]{9}$/.test(v.phone.replace(/[\s-]/g, ''))) return toast('যে নম্বর থেকে টাকা পাঠিয়েছেন সেটি সঠিকভাবে লিখুন (01XXXXXXXXX)।', 'err');
    if (hasPhys && !(v.division && v.district && v.upazila)) return toast('বিভাগ, জেলা ও উপজেলা বাছুন।', 'err');
    if (hasPhys && !/^(\+?88)?01[0-9]{9}$/.test((v.rphone || '').replace(/[\s-]/g, ''))) return toast('প্রাপকের সঠিক মোবাইল নম্বর দিন (01XXXXXXXXX)।', 'err');
    btnBusy(btn, true, ' অপেক্ষা করুন…');
    const { data, error } = await sb.rpc('checkout', { p_method: v.method || 'other', p_trx: payable() > 0 ? trx : '', p_phone: payable() > 0 ? (v.phone || '') : '', p_promo: (v.promo || '').trim().toUpperCase() || null, p_address: (v.address || '').trim() || null, p_name: (v.rname || '').trim() || null, p_ship_phone: (v.rphone || '').trim() || null, p_division: hasPhys ? (v.division || null) : null, p_district: hasPhys ? (v.district || null) : null, p_upazila: hasPhys ? (v.upazila || null) : null });
    if (error) { btnBusy(btn, false); return toast(errMsg(error), 'err'); }
    logActivity('order', { order: data }); navigate(`/order/${data}`);
  });
}

export async function order({ root, params }) {
  const o = must(await sb.from('orders').select('*, order_items(qty, price, product:products(title, kind, course_id, is_physical, file_path, drive_file_id)), payments(*)').eq('id', params.id).maybeSingle());
  if (!o) return put(root, html`${backLink('/profile/orders')}<div class="card">${empty('অর্ডার পাওয়া যায়নি।', 'receipt')}</div>`);
  const pay = o.payments?.[0];
  const hard = o.order_items.some((i) => i.product?.is_physical);
  const soft = o.order_items.some((i) => i.product && !i.product.is_physical);
  const done = ['paid', 'processing', 'shipped', 'delivered'].includes(o.status);
  const STEPS = [['pending', 'অর্ডার গ্রহণ'], ['paid', 'পেমেন্ট নিশ্চিত'], ['processing', 'প্রস্তুত হচ্ছে'], ['shipped', 'পাঠানো হয়েছে'], ['delivered', 'পৌঁছেছে']];
  const at = STEPS.findIndex(([k]) => k === o.status);
  put(root, html`${backLink('/profile/orders', 'অর্ডার তালিকা')}
    <div class="card pad center"><div class="ico-box" style="margin:0 auto .6rem;width:64px;height:64px;border-radius:20px;background:${['paid', 'processing', 'shipped', 'delivered'].includes(o.status) ? '#dcfce7' : 'var(--p100)'};color:${['paid', 'processing', 'shipped', 'delivered'].includes(o.status) ? 'var(--ok)' : 'var(--p600)'}">${icon(['paid', 'processing', 'shipped', 'delivered'].includes(o.status) ? 'check' : 'clock', 32)}</div>
      <h2>${['paid', 'processing', 'shipped', 'delivered'].includes(o.status) ? 'ক্রয় সম্পন্ন হয়েছে!' : o.status === 'cancelled' ? 'অর্ডার বাতিল হয়েছে' : 'অর্ডার গ্রহণ করা হয়েছে'}</h2>
      <p class="muted">${o.status === 'pending' ? (soft ? 'আপনার পেমেন্ট যাচাই করা হচ্ছে। যাচাই শেষ হলে কোর্স ও ফাইল আনলক হবে।' : 'আপনার পেমেন্ট যাচাই করা হচ্ছে। যাচাই শেষ হলে বই পাঠানোর কাজ শুরু হবে।') : done ? (hard && !soft ? 'পেমেন্ট নিশ্চিত হয়েছে। নিচে ডেলিভারির অবস্থা দেখুন।' : hard ? 'পেমেন্ট নিশ্চিত হয়েছে। ফাইল এখনই ব্যবহার করুন, ছাপানো বইয়ের ডেলিভারি নিচে দেখুন।' : 'আপনার কোর্স ও ফাইল এখন ব্যবহারের জন্য প্রস্তুত।') : 'পেমেন্ট যাচাই করা যায়নি। প্রয়োজনে সাপোর্টে যোগাযোগ করুন।'}</p>
      <p>অর্ডার নং: <code>${o.id.slice(0, 8).toUpperCase()}</code> · ${statusBadge(o.status, ORDER_STATUS)}</p>
      <div class="list" style="text-align:left;max-width:520px;margin:1rem auto">${o.order_items.map((i) => html`<div class="li"><div class="grow"><h4>${i.product?.title}</h4><p class="muted small">পরিমাণ ${bn(i.qty)}</p></div><b>${money(i.price * i.qty)}</b></div>`)}
        ${Number(o.shipping_fee) > 0 ? html`<div class="row between pad"><span>ডেলিভারি চার্জ</span><b>${money(o.shipping_fee)}</b></div>` : hard ? html`<div class="row between pad"><span>ডেলিভারি চার্জ</span><b>ফ্রি</b></div>` : ''}
        <div class="row between pad"><b>মোট</b><b class="price">${money(o.total)}</b></div>
        ${pay && o.total > 0 ? html`<p class="small muted">${PAY_METHODS[pay.method] || ''} · TrxID: ${pay.trx_id}</p>` : ''}</div>
      ${hard && o.status !== 'cancelled' ? html`<div style="text-align:left;max-width:520px;margin:1rem auto"><h4>📦 ডেলিভারি</h4>
        <div class="row gap wrap small" style="justify-content:space-between;margin:.6rem 0">${STEPS.map(([k, l], i) => html`<span style="flex:1;min-width:70px;text-align:center;opacity:${i <= at ? 1 : .4}"><b style="display:block;font-size:1.2rem">${i <= at ? '●' : '○'}</b>${l}</span>`)}</div>
        <p class="small"><b>${o.ship_name || ''}</b> · ${o.ship_phone || ''}<br>${[o.ship_upazila, o.ship_district, o.ship_division].filter(Boolean).join(', ')}<br>${o.shipping_address || ''}</p>
        ${o.courier || o.tracking_no ? html`<div class="alert info">🚚 কুরিয়ার: <b>${o.courier || '—'}</b>${o.tracking_no ? html`<br>ট্র্যাকিং নম্বর: <b>${o.tracking_no}</b>` : ''}</div>` : ''}</div>` : ''}
      <div class="row gap wrap" style="justify-content:center">${soft ? html`<a class="btn primary" href="#/courses">আমার কোর্স</a><a class="btn soft" href="#/library?tab=bought">আমার ফাইল</a>` : html`<a class="btn primary" href="#/store">আরও বই দেখুন</a>`}</div></div>`);
}

// ------------------------------------------------------------------ library
export async function library({ root, query }) {
  const p = state.profile;
  const tab = ['free', 'bought', 'marks'].includes(query.tab) ? query.tab : 'free';
  const [booksR, boughtR, subs, bm] = await Promise.all([
    sb.from('books').select('*, subject:subjects(name)').eq('is_published', true).order('created_at', { ascending: false }),
    sb.from('order_items').select('product:products(*), orders!inner(status,user_id)').in('orders.status', ['paid', 'processing', 'shipped', 'delivered']).eq('orders.user_id', uid()),
    sb.from('subjects').select('*').order('name'), getBookmarkSet(),
  ]);
  must(booksR); must(boughtR);
  const books = booksR.data.map((b) => ({ ...b, _type: 'book' }));
  const seen = new Set();
  const bought = boughtR.data.map((r) => r.product).filter((x) => x && (x.file_path || x.drive_file_id) && !seen.has(x.id) && seen.add(x.id))
    .map((x) => ({ id: x.id, title: x.title, author: PRODUCT_KINDS[x.kind], description: x.description, cover_url: x.image_url, file_path: x.file_path, drive_file_id: x.drive_file_id, _type: 'product' }));
  let cls = query.class || '';
  put(root, html`<div class="section-head"><h2>ডিজিটাল লাইব্রেরি</h2><a class="btn soft sm" href="#/profile/offline">${icon('offline', 16)} অফলাইন</a></div>
    <div class="tabs">${[['free', 'ফ্রি বই'], ['bought', `আমার কেনা (${bn(bought.length)})`], ['marks', 'বুকমার্ক']].map(([k, v]) => html`<button class="tab ${tab === k ? 'active' : ''}" data-tab="${k}">${v}</button>`)}</div>
    <div class="filters"><div class="search">${icon('search', 18)}<input id="q" placeholder="নাম বা লেখক দিয়ে খুঁজুন…"></div>
      <select id="cls"><option value="">সব শ্রেণি</option>${[6, 7, 8, 9, 10].map((c) => html`<option value="${c}" ${String(c) === String(cls || '') ? 'selected' : ''}>${classLabel(c)}</option>`)}</select>
      <select id="subj"><option value="">সব বিষয়</option>${(subs.data || []).map((s) => html`<option value="${s.id}">${s.name}${s.class_level ? ' (' + classLabel(s.class_level) + ')' : ''}</option>`)}</select></div>
    <div id="list"></div>`);
  $$('[data-tab]', root).forEach((b) => b.addEventListener('click', () => navigate(`/library?tab=${b.dataset.tab}&keep=1`)));
  if (!query.class && p.class_level && tab === 'free') { /* show all by default; student can filter */ }
  const list = $('#list', root);
  const src = tab === 'bought' ? bought : tab === 'marks' ? [...books, ...bought].filter((x) => bm.has(`${x._type}:${x.id}`)) : books;
  const draw = () => {
    const q = $('#q', root).value.trim().toLowerCase(), c = $('#cls', root).value, s = $('#subj', root).value;
    const rows = src.filter((b) => (!c || String(b.class_level) === c) && (!s || b.subject_id === s) && (!q || (b.title + ' ' + (b.author || '')).toLowerCase().includes(q)));
    put(list, rows.length ? html`<div class="grid g3">${rows.map((b) => html`<div class="card">${thumb(b.cover_url, 'library', 'sq')}
      <div class="item-body"><h3>${b.title}</h3><div class="meta">${b.author ? html`<span>${b.author}</span>` : ''}${b.class_level ? html`<span>· ${classLabel(b.class_level)}</span>` : ''}${b.subject?.name ? html`<span>· ${b.subject.name}</span>` : ''}</div>
        <div class="row gap wrap mt"><button class="btn primary sm" data-open="${b.id}">${icon('eye', 16)} খুলুন</button><button class="btn soft sm" data-off="${b.id}" title="অ্যাপের ভেতরে ডাউনলোড (ফোনের ফাইলে যায় না)">${icon('download', 16)} ${isOffline(b.id) ? 'ডাউনলোড হয়েছে ✓' : 'ডাউনলোড'}</button>
          <button class="btn ${bm.has(`${b._type}:${b.id}`) ? 'primary' : 'soft'} sm" data-bm="${b.id}" aria-label="বুকমার্ক">${icon('bookmark', 16)}</button></div></div></div>`)}</div>` : empty(tab === 'free' ? 'কোনো বই পাওয়া যায়নি।' : tab === 'bought' ? 'আপনি এখনো কোনো ফাইল কেনেননি।' : 'কোনো বুকমার্ক নেই।', 'library'));
    const find = (id) => src.find((x) => x.id === id);
    $$('[data-open]', list).forEach((b) => b.addEventListener('click', async () => {
      const f = find(b.dataset.open); logActivity('open_file', { title: f.title });
      if (f.drive_file_id) return openReader({ title: f.title, remote: driveRemote(f._type, f.id) });
      if (canRead(f.file_path)) return openReader({ title: f.title, load: readFromStorage(f.file_path) });
      toast('এই ফাইল শুধু পিডিএফ হলে অ্যাপের ভেতরে খোলে।', 'err');
    }));
    $$('[data-off]', list).forEach((b) => b.addEventListener('click', async () => {
      if (!offlineSupported()) return toast('এই ব্রাউজারে অফলাইন সংরক্ষণ সমর্থিত নয়।', 'err');
      const f = find(b.dataset.off); b.disabled = true;
      try { await saveOffline({ id: f.id, title: f.title, path: f.file_path, getResponse: f.drive_file_id ? () => driveFetchFull(f._type, f.id) : undefined }); toast('ডাউনলোড হয়েছে — প্রোফাইল → অফলাইন থেকে ইন্টারনেট ছাড়াই পড়তে পারবেন।'); b.innerHTML = icon('download', 16).s + ' ডাউনলোড হয়েছে ✓'; }
      catch (e) { toast(errMsg(e), 'err'); } b.disabled = false;
    }));
    $$('[data-bm]', list).forEach((b) => b.addEventListener('click', async () => {
      const f = find(b.dataset.bm), k = `${f._type}:${f.id}`, on = !bm.has(k);
      try { await toggleBookmark(f._type, f.id, on); on ? bm.add(k) : bm.delete(k); if (tab === 'marks' && !on) return navigate('/library?tab=marks&keep=1'); draw(); } catch (e) { toast(errMsg(e), 'err'); }
    }));
  };
  ['#q'].forEach((s) => $(s, root).addEventListener('input', debounce(draw, 150))); $('#cls', root).addEventListener('change', draw); $('#subj', root).addEventListener('change', draw);
  draw();
    }
