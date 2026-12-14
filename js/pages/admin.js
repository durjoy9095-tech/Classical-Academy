// Admin / teacher / moderator panel sections.
import { html, put, icon, $, $$, errMsg, toast, must, money, bn, num, fmtDT, fmtDate, classLabel, groupLabel, ROLES, PRODUCT_KINDS, EXAM_KINDS, ORDER_STATUS, PAY_METHODS, CLASS_LABELS, GROUPS,
  empty, openModal, confirmBox, debounce, btnBusy, formObj, gradeOf, safeUrl, courseWindow } from '../lib.js';
import { sb, state, uid, role, isAdminUp, getSetting, logActivity, searchProfiles } from '../db.js';
import { navigate, ADMIN_NAV, canAdmin, navOk } from '../router.js';
import { avatar, statusBadge } from '../components.js';
import { crudPage, openForm, yesNo, pub, imgCell } from './admin-core.js';
import { cutPdf } from '../pdfcut.js';
import { allDistricts } from '../bdgeo.js';

const isSuper = () => role() === 'super_admin';
const opt = (map) => Object.entries(map).map(([v, l]) => ({ v, l }));
const classOpts = Object.entries(CLASS_LABELS).map(([v, l]) => ({ v, l }));
const groupOpts = opt(GROUPS);
const subjectOpts = async () => must(await sb.from('subjects').select('id,name,class_level').order('class_level').order('name')).map((s) => ({ v: s.id, l: `${s.name}${s.class_level ? ' (' + classLabel(s.class_level) + ')' : ''}` }));
const courseOpts = async () => must(await sb.from('courses').select('id,title,class_level').order('class_level').order('title')).map((c) => ({ v: c.id, l: `${c.title}${c.class_level ? ' (' + classLabel(c.class_level) + ')' : ''}` }));
const teacherOpts = async () => must(await sb.from('teachers').select('id,full_name').order('full_name')).map((t) => ({ v: t.id, l: t.full_name }));
let myTeacherCache = null;
async function myTeacher() {
  if (myTeacherCache?.uid !== uid()) myTeacherCache = { uid: uid(), row: (await sb.from('teachers').select('*').eq('profile_id', uid()).maybeSingle()).data };
  return myTeacherCache.row;
}

// ------------------------------------------------------------------ dispatcher
import { sections } from '../admin/registry.js';
import { reviewBadge } from '../admin/helpers.js';
import { mountImport } from '../admin/qimport.js';
export async function adminSection({ root, params, query, path, stale }) {
  const p = `/admin/${params.section}`;
  if (!canAdmin(p)) return put(root, html`<div class="card pad center"><h3>অনুমতি নেই</h3><p class="muted">এই অংশে প্রবেশের অনুমতি আপনার নেই।</p><a class="btn primary" href="#/admin">ড্যাশবোর্ডে ফিরুন</a></div>`);
  const fn = sections[params.section];
  if (!fn) return put(root, html`<div class="card pad center">পেজ পাওয়া যায়নি।</div>`);
  return fn({ root, params, query, stale });
}

// ------------------------------------------------------------------ dashboard
export async function adminHome({ root }) {
  const count = async (table, f) => { let q = sb.from(table).select('*', { count: 'exact', head: true }); if (f) q = f(q); const { count: c } = await q; return c ?? 0; };
  const r = role();
  const cards = [];
  if (['super_admin', 'admin'].includes(r)) {
    const [st, te, co, ex, po, su] = await Promise.all([count('profiles', (q) => q.eq('role', 'student')), count('teachers'), count('courses'), count('exams'), count('orders', (q) => q.eq('status', 'pending')), count('support_requests', (q) => q.eq('status', 'open'))]);
    cards.push(['users', 'শিক্ষার্থী', st, '/admin/users'], ['user', 'শিক্ষক', te, '/admin/teachers'], ['courses', 'কোর্স', co, '/admin/courses'], ['exam', 'পরীক্ষা', ex, '/admin/exams'], ['receipt', 'অপেক্ষমাণ অর্ডার', po, '/admin/orders'], ['chat', 'খোলা সাপোর্ট', su, '/admin/support']);
  } else if (r === 'moderator') {
    const [an, su] = await Promise.all([count('announcements'), count('support_requests', (q) => q.eq('status', 'open'))]);
    cards.push(['bell', 'ঘোষণা', an, '/admin/announcements'], ['chat', 'খোলা সাপোর্ট', su, '/admin/support']);
  } else {
    const t = await myTeacher();
    const [co, ex, db] = await Promise.all([t ? count('courses', (q) => q.eq('teacher_id', t.id)) : 0, count('exams', (q) => q.eq('created_by', uid())), count('support_requests', (q) => q.eq('kind', 'doubt').eq('status', 'open'))]);
    cards.push(['courses', 'আমার কোর্স', co, '/admin/courses'], ['exam', 'আমার পরীক্ষা', ex, '/admin/exams'], ['chat', 'অপেক্ষমাণ ডাউট', db, '/admin/support']);
  }
  const links = ADMIN_NAV.filter((n) => navOk(n) && n.to !== '/admin');
  put(root, html`<h2 class="page-title">স্বাগতম, ${state.profile.full_name} <span class="badge">${ROLES[r]}</span></h2>
    <div class="grid g-stats">${cards.map(([ic, l, n, to]) => html`<a class="card stat hover" href="#${to}" style="color:inherit">${icon(ic, 26)}<b>${num(n)}</b><span>${l}</span></a>`)}</div>
    <div class="section"><h3>দ্রুত অ্যাক্সেস</h3><div class="quick">${links.map((n) => html`<a href="#${n.to}">${icon(n.ic, 24)}<span>${n.label}</span></a>`)}</div></div>`);
}

// ------------------------------------------------------------------ users
sections.users = async ({ root }) => {
  let rows = [], filter = '';
  const load = async () => { rows = await searchProfiles(filter, { limit: 100 }); };
  await load();
  const canChange = (u) => u.id !== uid() && (isSuper() || (['student', 'teacher', 'moderator'].includes(u.role)));
  const roleOpts = () => (isSuper() ? Object.keys(ROLES) : ['student', 'moderator', 'teacher']);
  put(root, html`<div class="toolbar"><h2>ব্যবহারকারী</h2><div class="search">${icon('search', 18)}<input id="q" placeholder="নাম, ইউজারনেম, ইমেইল, মোবাইল…"></div>
    <select id="rf" style="width:auto"><option value="">সব ভূমিকা</option>${Object.entries(ROLES).map(([k, v]) => html`<option value="${k}">${v}</option>`)}</select></div><div id="tbl"></div>`);
  const draw = () => {
    const rf = $('#rf', root).value;
    const list = rows.filter((u) => !rf || u.role === rf);
    put($('#tbl', root), list.length ? html`<p class="muted small">${bn(list.length)} জন দেখানো হচ্ছে${rows.length >= 100 ? ' (সর্বোচ্চ ১০০ জন — আরও পেতে নাম, মোবাইল, ইমেইল বা ইউজারনেম লিখে খুঁজুন)' : ''}</p><div class="table-wrap"><table><thead><tr><th></th><th>নাম</th><th>ইউজারনেম</th><th>ইমেইল / মোবাইল</th><th>শ্রেণি</th><th>ভূমিকা</th><th>যোগদান</th><th>কাজ</th></tr></thead><tbody>
      ${list.map((u) => html`<tr><td>${avatar(u.avatar_url, u.full_name, 'sm')}</td><td><b>${u.full_name}</b></td><td>@${u.username || ''}</td><td>${u.email}<br><span class="muted small">${u.mobile || ''}</span></td>
        <td>${u.class_level ? classLabel(u.class_level) + (u.group_name ? ' · ' + groupLabel(u.group_name) : '') : '—'}</td>
        <td>${canChange(u) ? html`<select data-role="${u.id}" style="min-width:130px">${roleOpts().map((r) => html`<option value="${r}" ${u.role === r ? 'selected' : ''}>${ROLES[r]}</option>`)}</select>` : html`<span class="badge">${ROLES[u.role]}</span>`}</td>
        <td>${fmtDate(u.created_at)}${u.status === 'suspended' ? html`<br><span class="badge err">সাসপেন্ড</span>` : ''}${u.mobile_verified ? html`<br><span class="badge ok">মোবাইল যাচাইকৃত</span>` : ''}</td><td style="white-space:nowrap"><button class="btn soft sm" data-enr="${u.id}">কোর্সে ভর্তি</button>${isAdminUp() && u.role === 'student' && u.mobile && !u.mobile_verified ? html` <button class="btn soft sm" data-mv="${u.id}" title="যার টেলিগ্রাম নেই, তার নম্বর নিজে নিশ্চিত করে যাচাই করুন">নম্বর যাচাই</button>` : ''}${isAdminUp() && u.role === 'student' && u.mobile_verified ? html` <button class="btn ghost sm" data-mu="${u.id}" title="যাচাই বাতিল">যাচাই বাতিল</button>` : ''}${isAdminUp() && u.id !== uid() && u.role !== 'super_admin' ? html` <button class="btn ${u.status === 'suspended' ? 'primary' : 'danger'} sm" data-susp="${u.id}">${u.status === 'suspended' ? 'সক্রিয় করুন' : 'সাসপেন্ড'}</button>` : ''}</td></tr>`)}</tbody></table></div>` : html`<div class="card">${empty('কোনো ব্যবহারকারী নেই।', 'users')}</div>`);
    $$('[data-role]', root).forEach((s) => s.addEventListener('change', async () => {
      const u = rows.find((x) => x.id === s.dataset.role), nr = s.value;
      if (!(await confirmBox(`${u.full_name}-এর ভূমিকা "${ROLES[nr]}" করতে চান?`, { danger: false, yes: 'পরিবর্তন করুন' }))) { s.value = u.role; return; }
      try {
        must(await sb.from('profiles').update({ role: nr }).eq('id', u.id));
        if (nr === 'teacher') {   // make sure a public teacher profile exists
          const ex = await sb.from('teachers').select('id').eq('profile_id', u.id).maybeSingle();
          if (!ex.data) must(await sb.from('teachers').insert({ profile_id: u.id, full_name: u.full_name, avatar_url: u.avatar_url }));
        }
        u.role = nr; toast('ভূমিকা পরিবর্তিত হয়েছে।'); draw();
      } catch (e) { s.value = u.role; toast(errMsg(e), 'err'); }
    }));
    $$('[data-susp]', root).forEach((b) => b.addEventListener('click', async () => {
      const u = rows.find((x) => x.id === b.dataset.susp), to = u.status === 'suspended' ? 'active' : 'suspended';
      if (!(await confirmBox(to === 'suspended' ? `${u.full_name}-কে সাসপেন্ড করবেন? সে কোর্স ও চেকআউট ব্যবহার করতে পারবে না।` : `${u.full_name}-কে আবার সক্রিয় করবেন?`, { danger: to === 'suspended', yes: 'নিশ্চিত' }))) return;
      const { error } = await sb.rpc('set_user_status', { p_user: u.id, p_status: to }); if (error) return toast(errMsg(error), 'err'); u.status = to; toast('হালনাগাদ হয়েছে।'); draw();
    }));
    $$('[data-enr]', root).forEach((b) => b.addEventListener('click', () => enrollModal(rows.find((x) => x.id === b.dataset.enr))));
    $$('[data-mv]', root).forEach((b) => b.addEventListener('click', () => verifyMobileModal(rows.find((x) => x.id === b.dataset.mv), () => { draw(); })));
    $$('[data-mu]', root).forEach((b) => b.addEventListener('click', async () => {
      const u = rows.find((x) => x.id === b.dataset.mu);
      if (!(await confirmBox(`${u.full_name}-এর মোবাইল যাচাই বাতিল করবেন? সে আবার যাচাই না করা পর্যন্ত ভর্তি/কেনাকাটা করতে পারবে না।`, { yes: 'বাতিল করুন' }))) return;
      const { error } = await sb.rpc('admin_set_mobile_verified', { p_user: u.id, p_verified: false, p_method: null, p_note: 'অ্যাডমিন বাতিল করেছেন' });
      if (error) return toast(errMsg(error), 'err'); u.mobile_verified = false; toast('যাচাই বাতিল হয়েছে।'); draw();
    }));
  };
  const reload = async () => { filter = $('#q', root).value.trim(); try { rows = await searchProfiles(filter, { role: $('#rf', root).value || null, limit: 100 }); } catch (e) { return toast(errMsg(e), 'err'); } draw(); };
  $('#q', root).addEventListener('input', debounce(reload, 300)); $('#rf', root).addEventListener('change', reload);
  draw();
};
// Admin confirms a student's number by hand (for students without Telegram). Saved in the audit log with the method and note.
function verifyMobileModal(u, done) {
  openModal(html`<h3>${u.full_name} — মোবাইল নম্বর যাচাই</h3>
    <div class="alert info mb"><b>${bn(u.mobile)}</b><br><span class="small">এই নম্বরটি যে সত্যিই এই শিক্ষার্থী বা তার অভিভাবকের, তা নিজে নিশ্চিত হয়ে তারপর যাচাই করুন।</span></div>
    <div class="field"><label>কীভাবে নিশ্চিত হয়েছেন?</label><select id="m">
      <option>ফোনে কল করে</option><option>সরাসরি দেখা করে</option><option>অভিভাবকের মাধ্যমে</option><option>অন্য উপায়ে</option></select></div>
    <div class="field"><label>নোট (ঐচ্ছিক)</label><input id="n" maxlength="300" placeholder="যেমন: অভিভাবকের সাথে কথা হয়েছে"></div>
    <p class="muted small">এই কাজটি অডিট লগে আপনার নামসহ জমা থাকবে।</p>
    <div class="row end mt"><button class="btn ghost" data-close>বাতিল</button><button class="btn primary" id="ok">যাচাই করুন</button></div>`,
    { onMount: (m, close) => $('#ok', m).addEventListener('click', async (e) => {
      btnBusy(e.currentTarget, true, ' হচ্ছে…');
      const { error } = await sb.rpc('admin_set_mobile_verified', { p_user: u.id, p_verified: true, p_method: $('#m', m).value, p_note: $('#n', m).value.trim() || null });
      if (error) { btnBusy(e.currentTarget, false); return toast(errMsg(error), 'err'); }
      u.mobile_verified = true; toast('নম্বর যাচাই করা হয়েছে।'); close(); done();
    }) });
}
async function enrollModal(u) {
  const [cs, en] = await Promise.all([sb.from('courses').select('id,title,class_level').order('title'), sb.from('enrollments').select('id,course_id').eq('user_id', u.id)]);
  const mine = new Set((en.data || []).map((e) => e.course_id));
  openModal(html`<h3>${u.full_name} — কোর্সে ভর্তি</h3>
    <div class="field"><label>কোর্স যোগ করুন</label><select id="cs"><option value="">— নির্বাচন করুন —</option>${(cs.data || []).filter((c) => !mine.has(c.id)).map((c) => html`<option value="${c.id}">${c.title} (${classLabel(c.class_level)})</option>`)}</select></div>
    <button class="btn primary sm" id="add">ভর্তি করুন</button>
    <h4 class="mt">বর্তমান কোর্স</h4><div class="list">${(en.data || []).length ? (en.data).map((e) => html`<div class="li"><div class="grow">${(cs.data || []).find((c) => c.id === e.course_id)?.title || 'কোর্স'}</div><button class="btn ghost sm" data-rm="${e.id}">সরান</button></div>`) : html`<p class="muted">কোনো কোর্স নেই।</p>`}</div>
    <div class="row end mt"><button class="btn ghost" data-close>বন্ধ করুন</button></div>`, { onMount: (m, close) => {
    $('#add', m).addEventListener('click', async () => {
      const id = $('#cs', m).value; if (!id) return;
      const { error } = await sb.from('enrollments').insert({ user_id: u.id, course_id: id }); if (error) return toast(errMsg(error), 'err'); toast('ভর্তি করা হয়েছে।'); close();
    });
    $$('[data-rm]', m).forEach((b) => b.addEventListener('click', async () => { const { error } = await sb.from('enrollments').delete().eq('id', b.dataset.rm); if (error) return toast(errMsg(error), 'err'); toast('সরানো হয়েছে।'); close(); }));
  } });
}

// ------------------------------------------------------------------ teachers / subjects
sections.teachers = crudPage({
  title: 'শিক্ষক', table: 'teachers', order: { col: 'sort_order', asc: true }, search: (r) => `${r.full_name} ${r.subject}`,
  select: '*, profile:profiles(email)',
  columns: [{ label: 'ছবি', render: (r) => imgCell(r.avatar_url) }, { label: 'নাম', render: (r) => html`<b>${r.full_name}</b>` }, { label: 'বিষয়', render: (r) => r.subject || '—' },
    { label: 'যোগ্যতা', render: (r) => r.qualification || '—' }, { label: 'লগইন অ্যাকাউন্ট', render: (r) => r.profile?.email || html`<span class="muted">নেই</span>` }, { label: 'ক্রম', render: (r) => bn(r.sort_order) }],
  fields: [{ name: 'full_name', label: 'পূর্ণ নাম', required: true }, { name: 'avatar_url', label: 'প্রোফাইল ছবি', type: 'image', folder: 'teachers' },
    { name: 'subject', label: 'বিষয়' }, { name: 'qualification', label: 'শিক্ষাগত যোগ্যতা' }, { name: 'experience', label: 'অভিজ্ঞতা', hint: 'যেমন: ৫ বছর' },
    { name: 'profile_id', label: 'লগইন অ্যাকাউন্ট (ঐচ্ছিক)', type: 'select', hint: 'শুধু "শিক্ষক" ভূমিকার ব্যবহারকারী দেখাবে',
      load: async () => must(await sb.from('profiles').select('id,full_name,email').eq('role', 'teacher').order('full_name')).map((p) => ({ v: p.id, l: `${p.full_name} (${p.email})` })) },
    { name: 'sort_order', label: 'প্রদর্শন ক্রম', type: 'number', default: 0, step: 1 }, { name: 'bio', label: 'পরিচিতি', type: 'textarea' }],
});
sections.subjects = crudPage({
  title: 'বিষয়', table: 'subjects', order: { col: 'class_level', asc: true }, search: (r) => r.name,
  columns: [{ label: 'বিষয়ের নাম', render: (r) => html`<b>${r.name}</b>` }, { label: 'শ্রেণি', render: (r) => classLabel(r.class_level) }],
  fields: [{ name: 'name', label: 'বিষয়ের নাম', required: true }, { name: 'class_level', label: 'শ্রেণি', type: 'select', options: classOpts, int: true, required: true }],
});

// ------------------------------------------------------------------ courses + lessons
sections.courses = async (ctx) => {
  const admin = isAdminUp(); const mt = admin ? null : await myTeacher();
  if (!admin && !mt) return put(ctx.root, html`<div class="card pad center"><h3>শিক্ষক প্রোফাইল নেই</h3><p class="muted">অ্যাডমিন আপনার শিক্ষক প্রোফাইল তৈরি করলে কোর্স যোগ করতে পারবেন। (অ্যাডমিন প্যানেল → শিক্ষক)</p></div>`);
  return crudPage({
    title: 'কোর্স', table: 'courses', select: '*, teacher:teachers(full_name), subject:subjects(name)', search: (r) => `${r.title} ${r.teacher?.full_name || ''}`,
    modify: (q) => admin ? q : q.eq('teacher_id', mt.id),
    columns: [{ label: 'ছবি', render: (r) => imgCell(r.thumbnail_url) }, { label: 'কোর্স', render: (r) => html`<b>${r.title}</b><br><span class="muted small">${classLabel(r.class_level)}${r.group_name ? ' · ' + groupLabel(r.group_name) : ''}</span>` },
      { label: 'বিষয়', render: (r) => r.subject?.name || '—' }, { label: 'শিক্ষক', render: (r) => r.teacher?.full_name || '—' }, { label: 'মূল্য', render: (r) => money(r.price) }, { label: 'সময়কাল', render: (r) => { const w = courseWindow(r); return html`${w === 'ended' ? html`<span class="badge err">সম্পন্ন</span>` : w === 'upcoming' ? html`<span class="badge warn">শুরু হবে</span>` : r.end_date || r.start_date ? html`<span class="badge ok">চলছে</span>` : ''}<br><span class="muted small">${r.start_date ? fmtDate(r.start_date) : '—'} → ${r.end_date ? fmtDate(r.end_date) : '—'}</span>`; } }, { label: 'ফিচার্ড', render: (r) => yesNo(r.featured) }, { label: 'অবস্থা', render: (r) => pub(r.is_published) }],
    extra: (r) => html`<a class="btn primary sm" href="#/admin/lessons/${r.id}">পাঠ</a> <a class="btn soft sm" href="#/admin/course-students/${r.id}">শিক্ষার্থী</a> `,
    fields: [{ name: 'title', label: 'কোর্সের নাম', required: true }, { name: 'class_level', label: 'শ্রেণি', type: 'select', options: classOpts, int: true, required: true },
      { name: 'group_name', label: 'বিভাগ (নবম–দশম)', type: 'select', options: groupOpts, hint: 'সব বিভাগের জন্য ফাঁকা রাখুন' },
      { name: 'subject_id', label: 'বিষয়', type: 'select', load: subjectOpts },
      { name: 'teacher_id', label: 'শিক্ষক', type: 'select', load: teacherOpts, hidden: !admin }, { name: 'price', label: 'মূল্য (৳) — ০ হলে ফ্রি', type: 'number', min: 0, default: 0, required: true },
      { name: 'start_date', label: 'কোর্স শুরুর তারিখ', type: 'date', hint: 'এই তারিখের আগে ভর্তি হওয়া যাবে, কিন্তু পাঠ খুলবে না। ফাঁকা = সাথে সাথে চালু।' },
      { name: 'end_date', label: 'কোর্স শেষের তারিখ', type: 'date', hint: 'এই তারিখ শেষ হলে কোর্সটি নিজে থেকেই সব শিক্ষার্থীর কাছ থেকে সরে যাবে এবং "সম্পন্ন কোর্স" তালিকায় যোগ হবে। ফাঁকা = কখনো শেষ হবে না।' },
      { name: 'thumbnail_url', label: 'থাম্বনেইল', type: 'image', folder: 'courses' }, { name: 'featured', label: 'ওয়েলকাম পেজে দেখান', type: 'checkbox', hidden: !admin },
      { name: 'discount_percent', label: 'ছাড় (%)', type: 'number', min: 0, step: 1, default: 0, hint: 'চেকআউটে মূল্য থেকে স্বয়ংক্রিয় ছাড়' }, { name: 'duration_text', label: 'কোর্সের মেয়াদ', hint: 'যেমন: ৩ মাস' },
      { name: 'objectives', label: 'কোর্স শেষে যা শিখবেন (প্রতি লাইনে একটি)', type: 'lines' },
      { name: 'is_published', label: 'প্রকাশ করুন', type: 'checkbox' }, { name: 'description', label: 'বিবরণ', type: 'textarea' }],
    defaults: () => (admin ? {} : { teacher_id: mt.id }),
    validate: (p) => { if (p.start_date && p.end_date && p.end_date < p.start_date) throw new Error('শেষের তারিখ শুরুর তারিখের আগে হতে পারে না।'); },
    beforeSave: (p, row) => { if (!admin) { p.teacher_id = mt.id; delete p.featured; } return p; },
  })(ctx);
};

sections['revoke-access'] = async ({ root }) => {
  let people = []; let cur = null;
  put(root, html`<div class="toolbar"><h2>🛡 অ্যাক্সেস প্রত্যাহার</h2></div>
    <p class="muted small">ভুল করে কাউকে কোর্স, বই বা ফাইল দিয়ে ফেললে এখান থেকে সেই শিক্ষার্থীর কাছ থেকে সব বা বাছাই করা অ্যাক্সেস সরিয়ে নিতে পারবেন। অর্ডারের রেকর্ড মোছে না, অবস্থা "প্রত্যাহার" হয়ে থাকে। সবার জন্য খোলা ফ্রি লাইব্রেরির বই এক জনের জন্য আলাদা করে বন্ধ করা যায় না।</p>
    <div class="card pad"><div class="search">${icon('search', 18)}<input id="q" placeholder="নাম, মোবাইল, ইউজারনেম বা ইমেইল লিখুন…" autocomplete="off"></div><div id="res" class="mt"></div></div><div id="det" class="mt"></div>`);
  let seq = 0;
  const drawRes = async () => {
    const q = $('#q', root).value.trim();
    if (q.length < 2) return put($('#res', root), html`<p class="muted small">অন্তত ২টি অক্ষর বা অঙ্ক লিখুন — নাম, মোবাইল নম্বর (০১৭… বা +৮৮০১৭…), ইমেইল বা ইউজারনেম, যেকোনোটা দিয়ে খোঁজা যাবে।</p>`);
    const my = ++seq; let list;
    try { list = (await searchProfiles(q, { role: 'student', limit: 15 })); } catch (e) { return put($('#res', root), html`<p class="muted">${errMsg(e)}</p>`); }
    if (my !== seq) return; people = list;
    put($('#res', root), list.length ? html`<div class="list">${list.map((u) => html`<button class="li" data-u="${u.id}" style="width:100%;text-align:left"><div class="grow"><b>${u.full_name}</b> <span class="muted small">@${u.username || ''}</span><br><span class="muted small">${u.mobile || ''} · ${u.email}</span></div><span class="btn soft sm">দেখুন</span></button>`)}</div>` : html`<p class="muted">কাউকে পাওয়া যায়নি।</p>`);
    $$('[data-u]', root).forEach((b) => b.addEventListener('click', () => show(people.find((x) => x.id === b.dataset.u))));
  };
  const act = async (u, kind, id, ask) => {
    if (!(await confirmBox(ask, { yes: 'হ্যাঁ, সরান' }))) return;
    const { data, error } = await sb.rpc('admin_revoke_access', { p_user: u.id, p_kind: kind, p_id: id || null, p_note: null });
    if (error) return toast(errMsg(error), 'err');
    toast(kind === 'all' ? `সরানো হয়েছে — কোর্স ${bn(data.enrollments)}, ট্রায়াল ${bn(data.trials)}, অর্ডার ${bn(data.orders)}${data.skipped_printed ? `। ছাপানো বইয়ের ${bn(data.skipped_printed)}টি অর্ডার বাদ রাখা হয়েছে` : ''}।` : 'অ্যাক্সেস সরানো হয়েছে।');
    show(u);
  };
  const show = async (u) => {
    cur = u;
    const [en, tr, od] = await Promise.all([
      sb.from('enrollments').select('id, created_at, course:courses(title)').eq('user_id', u.id).order('created_at', { ascending: false }),
      sb.from('free_trials').select('id, expires_at, status, course:courses(title)').eq('user_id', u.id).eq('status', 'active'),
      sb.from('orders').select('id, total, status, created_at, order_items(qty, product:products(title, is_physical))').eq('user_id', u.id).in('status', ['paid', 'processing', 'shipped', 'delivered']).order('created_at', { ascending: false }),
    ]);
    const E = must(en), T = must(tr), O = must(od);
    const printed = (o) => o.order_items.some((i) => i.product?.is_physical);
    put($('#det', root), html`<div class="card pad"><div class="row between wrap gap"><div><h3 style="margin:0">${u.full_name}</h3><span class="muted small">${u.mobile || ''} · ${u.email}</span></div>
      ${E.length + T.length + O.length ? html`<button class="btn danger" id="all">⛔ সব অ্যাক্সেস সরিয়ে নিন</button>` : ''}</div>
      <h4 class="mt">কোর্স ভর্তি (${bn(E.length)})</h4>${E.length ? html`<div class="list">${E.map((e) => html`<div class="li"><div class="grow"><b>${e.course?.title || 'কোর্স'}</b><br><span class="muted small">${fmtDate(e.created_at)}</span></div><button class="btn danger sm" data-en="${e.id}">সরান</button></div>`)}</div>` : html`<p class="muted small">কোনো কোর্সে ভর্তি নেই।</p>`}
      <h4 class="mt">ফ্রি ট্রায়াল (${bn(T.length)})</h4>${T.length ? html`<div class="list">${T.map((t) => html`<div class="li"><div class="grow"><b>${t.course?.title || 'কোর্স'}</b><br><span class="muted small">মেয়াদ: ${fmtDT(t.expires_at)}</span></div><button class="btn danger sm" data-tr="${t.id}">সরান</button></div>`)}</div>` : html`<p class="muted small">চালু ট্রায়াল নেই।</p>`}
      <h4 class="mt">কেনা / পাওয়া পণ্য ও ফাইল (${bn(O.length)})</h4>${O.length ? html`<div class="list">${O.map((o) => html`<div class="li"><div class="grow">${o.order_items.map((i) => html`<div><b>${i.product?.title}</b> × ${bn(i.qty)} ${i.product?.is_physical ? html`<span class="badge">ছাপানো</span>` : ''}</div>`)}
        <span class="muted small">${fmtDate(o.created_at)} · ${Number(o.total) === 0 ? 'ফ্রি (বিনামূল্যে পাওয়া)' : money(o.total)} · ${ORDER_STATUS[o.status]}</span></div><button class="btn danger sm" data-od="${o.id}" data-p="${printed(o) ? 1 : ''}">সরান</button></div>`)}</div>` : html`<p class="muted small">কোনো পণ্য নেই।</p>`}</div>`);
    $('#all', root)?.addEventListener('click', () => act(u, 'all', null, `${u.full_name}-এর কাছ থেকে ${bn(E.length)}টি কোর্স, ${bn(T.length)}টি ট্রায়াল এবং ${bn(O.length)}টি পণ্য/ফাইলের অ্যাক্সেস সরানো হবে। (ছাপানো বইয়ের অর্ডার বাদ থাকবে।) নিশ্চিত?`));
    $$('[data-en]', root).forEach((b) => b.addEventListener('click', () => act(u, 'enrollment', b.dataset.en, 'এই কোর্সের ভর্তি সরিয়ে দেবেন?')));
    $$('[data-tr]', root).forEach((b) => b.addEventListener('click', () => act(u, 'trial', b.dataset.tr, 'এই ফ্রি ট্রায়াল বন্ধ করবেন?')));
    $$('[data-od]', root).forEach((b) => b.addEventListener('click', () => act(u, 'order', b.dataset.od, b.dataset.p ? 'এটি ছাপানো বইয়ের অর্ডার — প্রত্যাহার করলে ডেলিভারি তালিকা থেকেও বাদ যাবে। নিশ্চিত?' : 'এই অর্ডারের ফাইল/কোর্সের অ্যাক্সেস সরিয়ে দেবেন?')));
    $('#det', root).scrollIntoView?.({ behavior: 'smooth', block: 'start' });
  };
  $('#q', root).addEventListener('input', debounce(drawRes, 300)); drawRes();
};

sections['completed-courses'] = async ({ root }) => {
  const admin = isAdminUp(); let mt = null;
  if (!admin) mt = await myTeacher();
  let q = sb.from('courses').select('*, teacher:teachers(full_name), subject:subjects(name)').order('end_date', { ascending: false });
  if (!admin) q = q.eq('teacher_id', mt?.id || '00000000-0000-0000-0000-000000000000');
  const all = must(await q); const rows = all.filter((c) => courseWindow(c) === 'ended');
  const { data: en } = rows.length ? await sb.from('enrollments').select('course_id').in('course_id', rows.map((c) => c.id)) : { data: [] };
  const cnt = {}; (en || []).forEach((e) => { cnt[e.course_id] = (cnt[e.course_id] || 0) + 1; });
  put(root, html`<div class="toolbar"><h2>✅ সম্পন্ন কোর্স</h2><span class="muted small">মোট ${bn(rows.length)}টি</span></div>
    <p class="muted small">শেষের তারিখ পার হলে কোর্স নিজে থেকেই এখানে যোগ হয় এবং শিক্ষার্থীদের কাছ থেকে সরে যায়। আবার চালু করতে কোর্স সম্পাদনায় শেষের তারিখ বাড়িয়ে দিন বা মুছে দিন।</p>
    ${rows.length ? html`<div class="table-wrap"><table><thead><tr><th>কোর্স</th><th>শিক্ষক</th><th>সময়কাল</th><th>শিক্ষার্থী</th><th>কাজ</th></tr></thead><tbody>
      ${rows.map((c) => html`<tr><td><b>${c.title}</b><br><span class="muted small">${classLabel(c.class_level)}${c.subject?.name ? ' · ' + c.subject.name : ''}</span></td><td>${c.teacher?.full_name || '—'}</td>
        <td class="small">${c.start_date ? fmtDate(c.start_date) : '—'} → <b>${fmtDate(c.end_date)}</b></td><td>${bn(cnt[c.id] || 0)} জন</td>
        <td><a class="btn soft sm" href="#/admin/course-students/${c.id}">শিক্ষার্থী</a> <a class="btn primary sm" href="#/admin/lessons/${c.id}">পাঠ</a> <a class="btn ghost sm" href="#/admin/courses">সম্পাদনা</a></td></tr>`)}</tbody></table></div>`
      : html`<div class="card">${empty('এখনো কোনো কোর্স সম্পন্ন হয়নি।', 'courses')}</div>`}`);
};

sections.lessonsFor = (courseId) => crudPage({
  title: 'পাঠসমূহ', back: '/admin/courses', table: 'lessons', filter: { course_id: courseId }, order: { col: 'position', asc: true }, search: (r) => r.title,
  columns: [{ label: 'ক্রম', render: (r) => bn(r.position) }, { label: 'শিরোনাম', render: (r) => html`<b>${r.title}</b>` }, { label: 'ধরন', render: (r) => ({ video: 'ভিডিও', live: 'লাইভ', note: 'নোট', pdf: 'পিডিএফ', slides: 'স্লাইড', qbank: 'প্রশ্নব্যাংক' })[r.kind] || r.kind },
    { label: 'রিভিউ', render: (r) => reviewBadge(r.review_status) }, { label: 'অবস্থা', render: (r) => pub(r.is_published) },
    { label: 'সময়', render: (r) => r.live_at ? fmtDT(r.live_at) : '—' }, { label: 'লাইভ রুম', render: (r) => r.kind === 'live' ? html`<a class="btn soft sm" href="#/live/${r.id}">${r.live_state === 'live' ? '● চলছে' : r.live_state === 'ended' ? 'শেষ' : 'ক্লাস চালান'}</a>` : '—' }, { label: 'ফ্রি প্রিভিউ', render: (r) => yesNo(r.is_preview) }],
  fields: [{ name: 'title', label: 'পাঠের শিরোনাম', required: true }, { name: 'kind', label: 'ধরন', type: 'select', options: [{ v: 'video', l: 'রেকর্ডেড ভিডিও' }, { v: 'live', l: 'লাইভ ক্লাস' }, { v: 'note', l: 'নোট / লিঙ্ক' }, { v: 'pdf', l: 'পিডিএফ' }, { v: 'slides', l: 'স্লাইড' }, { v: 'qbank', l: 'প্রশ্নব্যাংক / অনুশীলন' }], default: 'video', required: true },
    { name: 'section', label: 'অধ্যায় / সেকশন', hint: 'যেমন: অধ্যায় ১ – সেট' }, { name: 'file_path', label: 'ফাইল আপলোড (পিডিএফ / স্লাইড / নোট)', type: 'file', folder: 'lessons', accept: '.pdf,.ppt,.pptx,.doc,.docx,image/*', hint: 'শুধু ভর্তিকৃত শিক্ষার্থী দেখতে পাবে। লাইভ ক্লাসে দিলে এটি ক্লাসরুমের "ক্লাস স্লাইড" হয় (পিডিএফ দিন) — শিক্ষক ক্লাসরুম থেকেও দিতে পারেন।' }, { name: 'is_published', label: 'প্রকাশ করুন', type: 'checkbox', default: true },
    { name: 'video_url', label: 'ভিডিও / লাইভ / নোটের লিঙ্ক', type: 'url', hint: 'রেকর্ডেড ভিডিও/নোটের লিঙ্ক। লাইভ ক্লাসে ফাঁকা রাখুন — শিক্ষক ক্লাসের সময় ক্লাসরুম থেকে ইউটিউব লাইভের লিংক বসাবেন।' },
    { name: 'live_at', label: 'লাইভ ক্লাসের সময়', type: 'datetime', hint: 'এই সময়ে ক্লাস নিজে থেকে চালু হবে এবং শিক্ষক নোটিফিকেশন পাবেন' },
    { name: 'live_teacher', label: 'এই লাইভ ক্লাসের শিক্ষক', type: 'select', hint: 'ফাঁকা রাখলে কোর্সের শিক্ষকই ক্লাস নেবেন', hidden: !isAdminUp(), load: async () => must(await sb.from('teachers').select('id,full_name').order('full_name')).map((t) => ({ v: t.id, l: t.full_name })) }, { name: 'recording_url', label: 'ক্লাস শেষে রেকর্ডিং লিঙ্ক (ঐচ্ছিক)', type: 'url' }, { name: 'position', label: 'ক্রম নম্বর', type: 'number', step: 1, default: 1 }, { name: 'is_preview', label: 'ভর্তি না হলেও দেখা যাবে (প্রিভিউ)', type: 'checkbox' }],
  defaults: () => ({ course_id: courseId }),
});
export const lessonsPage = (ctx) => sections.lessonsFor(ctx.params.id)(ctx);

export async function courseStudents({ root, params }) {
  const c = must(await sb.from('courses').select('title').eq('id', params.id).maybeSingle());
  const [en, ls, pr] = await Promise.all([sb.from('enrollments').select('created_at, student:profiles(id,full_name,username,email,class_level)').eq('course_id', params.id),
    sb.from('lessons').select('id').eq('course_id', params.id), sb.from('lesson_progress').select('user_id,lesson_id')]);
  const lessonIds = new Set((ls.data || []).map((l) => l.id)), total = lessonIds.size;
  const done = {}; (pr.data || []).forEach((p) => { if (lessonIds.has(p.lesson_id)) done[p.user_id] = (done[p.user_id] || 0) + 1; });
  put(root, html`<a class="btn ghost sm mb" href="#/admin/courses">${icon('back', 16)} পেছনে</a><h2>${c?.title} — ভর্তিকৃত শিক্ষার্থী</h2>
    ${(en.data || []).length ? html`<div class="table-wrap"><table><thead><tr><th>নাম</th><th>ইউজারনেম</th><th>শ্রেণি</th><th>ভর্তির তারিখ</th><th>অগ্রগতি</th></tr></thead><tbody>
      ${en.data.map((e) => { const d = done[e.student?.id] || 0, pct = total ? Math.round((d / total) * 100) : 0;
        return html`<tr><td><b>${e.student?.full_name || 'শিক্ষার্থী'}</b></td><td>@${e.student?.username || ''}</td><td>${classLabel(e.student?.class_level)}</td><td>${fmtDate(e.created_at)}</td>
        <td style="min-width:140px"><div class="progress"><i style="width:${pct}%"></i></div><span class="small muted">${bn(d)}/${bn(total)} (${bn(pct)}%)</span></td></tr>`; })}</tbody></table></div>`
      : html`<div class="card">${empty('এখনো কেউ ভর্তি হয়নি।', 'users')}</div>`}`);
}

// ------------------------------------------------------------------ exams / questions / results
sections.exams = async (ctx) => {
  const admin = isAdminUp();
  return crudPage({
    title: 'পরীক্ষা', table: 'exams', select: '*, subject:subjects(name), course:courses(title)', search: (r) => r.title, modify: (q) => admin ? q : q.eq('created_by', uid()),
    columns: [{ label: 'পরীক্ষা', render: (r) => html`<b>${r.title}</b><br><span class="muted small">${classLabel(r.class_level)}${r.group_name ? ' · ' + groupLabel(r.group_name) : ''} · ${r.subject?.name || ''}</span>` },
      { label: 'ধরন', render: (r) => EXAM_KINDS[r.kind] }, { label: 'কাদের জন্য', render: (r) => r.for_all ? 'সব শিক্ষার্থী' : r.course?.title ? html`${r.course.title}<br><span class="muted small">শুধু কোর্সের শিক্ষার্থী</span>` : html`<span style="color:var(--warn,#b45309)">⚠ কেউ পাবে না</span>` }, { label: 'সময়সূচি', render: (r) => html`${r.start_at ? fmtDT(r.start_at) : 'যেকোনো সময়'}${r.end_at ? html`<br><span class="muted small">শেষ: ${fmtDT(r.end_at)}</span>` : ''}` },
      { label: 'সময়/মান', render: (r) => html`${bn(r.duration_minutes)} মি. / ${num(r.total_marks)}` }, { label: 'অবস্থা', render: (r) => pub(r.is_published) }],
    extra: (r) => html`<a class="btn primary sm" href="#/admin/questions/${r.id}">প্রশ্ন</a> <a class="btn soft sm" href="#/admin/results?exam=${r.id}">ফলাফল</a> `,
    fields: [{ name: 'title', label: 'পরীক্ষার নাম', required: true }, { name: 'class_level', label: 'শ্রেণি', type: 'select', options: classOpts, int: true, required: true },
      { name: 'group_name', label: 'বিভাগ', type: 'select', options: groupOpts, hint: 'সবার জন্য ফাঁকা রাখুন' }, { name: 'subject_id', label: 'বিষয়', type: 'select', load: subjectOpts },
      { name: 'kind', label: 'ধরন', type: 'select', options: opt(EXAM_KINDS), default: 'mcq', required: true }, { name: 'duration_minutes', label: 'সময় (মিনিট)', type: 'number', min: 1, step: 1, default: 30, required: true },
      { name: 'start_at', label: 'শুরুর সময়', type: 'datetime' }, { name: 'end_at', label: 'শেষ সময় (এর পর শুরু করা যাবে না)', type: 'datetime' },
      { name: 'pass_marks', label: 'পাস নম্বর', type: 'number', min: 0, default: 0 }, { name: 'randomize', label: 'প্রশ্নের ক্রম এলোমেলো করুন (প্রতি শিক্ষার্থীর জন্য আলাদা)', type: 'checkbox' }, { name: 'ai_grading', label: 'লিখিত/সৃজনশীল উত্তর জমা দেওয়ামাত্র এআই দিয়ে নম্বর দিন (শিক্ষক পরে বদলাতে পারবেন)', type: 'checkbox', default: true }, { name: 'course_id', label: 'কোন কোর্সের শিক্ষার্থীরা পরীক্ষা দেখবে ও দিতে পারবে', type: 'select', load: courseOpts, hint: 'শুধু ওই কোর্সে ভর্তি শিক্ষার্থীরা পাবে' }, { name: 'for_all', label: 'সব শিক্ষার্থীর জন্য — কোর্সে ভর্তি না থাকলেও দেখবে', type: 'checkbox' }, { name: 'is_published', label: 'শিক্ষার্থীদের জন্য প্রকাশ করুন', type: 'checkbox' }],
    defaults: () => ({ created_by: uid() }),
    validate: (p) => { if (!p.for_all && !p.course_id) throw new Error('কোর্স বেছে নিন, অথবা "সব শিক্ষার্থীর জন্য" টিক দিন।'); if (p.start_at && p.end_at && new Date(p.end_at) <= new Date(p.start_at)) throw new Error('শেষ সময় শুরুর সময়ের পরে হতে হবে।'); },
  })(ctx);
};

export async function questionsPage({ root, params }) {
  const ex = must(await sb.from('exams').select('id,title,kind').eq('id', params.id).maybeSingle());
  if (!ex) return put(root, html`<div class="card">${empty('পরীক্ষা পাওয়া যায়নি।', 'exam')}</div>`);
    put(root, html`<div id="qimp"></div><div id="qcrud"></div>`);
  mountImport($('#qimp', root), ex, () => questionsPage({ root, params }));
  return crudPage({
    title: `প্রশ্ন — ${ex.title}`, back: '/admin/exams', table: 'questions', filter: { exam_id: ex.id }, order: { col: 'position', asc: true }, wide: true, search: (r) => r.body,
    columns: [{ label: 'ক্রম', render: (r) => bn(r.position) }, { label: 'ধরন', render: (r) => r.kind === 'mcq' ? 'এমসিকিউ' : 'লিখিত' },
      { label: 'প্রশ্ন', render: (r) => html`${r.image_url ? html`<span class="badge">🖼 ছবি</span> ` : ''}${r.body.slice(0, 110)}${r.body.length > 110 ? '…' : ''}${r.kind === 'mcq' ? html`<br><span class="muted small">সঠিক: ${r.options?.[r.correct_index] ?? '—'}</span>` : ''}` }, { label: 'নম্বর', render: (r) => num(r.marks) }],
    fields: [{ name: 'kind', label: 'ধরন', type: 'select', options: [{ v: 'mcq', l: 'এমসিকিউ' }, { v: 'written', l: 'লিখিত' }], default: 'mcq', required: true },
      { name: 'marks', label: 'নম্বর', type: 'number', min: 0, default: 1, required: true }, { name: 'position', label: 'ক্রম', type: 'number', step: 1, default: 1 },
      { name: 'body', label: 'প্রশ্ন', type: 'textarea', required: true },
      { name: 'image_url', label: 'উদ্দীপকের ছবি (ঐচ্ছিক — এমসিকিউ ও লিখিত দুটোতেই চলে)', type: 'image', folder: 'questions', hint: 'ছবি দিলে শিক্ষার্থী প্রশ্নের নিচে ছবিটি দেখবে। নতুন ছবি বাছলে আগেরটি বদলে যাবে।' },
      { name: 'model_answer', label: 'আদর্শ উত্তর / নম্বর বিভাজন (এআই মূল্যায়নের জন্য — শিক্ষার্থীরা কখনো দেখবে না)', type: 'textarea', hint: 'যেমন: ক) ২ নম্বর — …; খ) ২ নম্বর — …; গ) ৩ নম্বর — …। না দিলে এআই নিজের জ্ঞান থেকে মূল্যায়ন করবে।', showWhen: { field: 'kind', equals: 'written' } },
      { name: 'options', label: 'অপশন (এমসিকিউ) — প্রতি লাইনে একটি', type: 'lines', hint: 'কমপক্ষে ২টি অপশন দিন', showWhen: { field: 'kind', equals: 'mcq' } },
      { name: 'correct_index', label: 'সঠিক উত্তরের নম্বর (এমসিকিউ)', type: 'number', step: 1, min: 1, showWhen: { field: 'kind', equals: 'mcq' }, hint: 'যেমন: দ্বিতীয় অপশন সঠিক হলে ২ লিখুন', toForm: (v) => v == null ? '' : v + 1, fromForm: (v) => v == null ? null : Number(v) - 1 }],
    defaults: () => ({ exam_id: ex.id }),
    validate: (p) => {
      if (p.kind === 'mcq') {
        if (!p.options || p.options.length < 2) throw new Error('এমসিকিউ-তে কমপক্ষে ২টি অপশন দিন।');
        if (p.correct_index == null || p.correct_index < 0 || p.correct_index >= p.options.length) throw new Error('সঠিক উত্তরের নম্বর অপশনের সংখ্যার মধ্যে হতে হবে।');
      } else { p.options = null; p.correct_index = null; }
    },
    })({ root: $('#qcrud', root) });
}

// AI marking of written answers (Edge Function grade-exam). Returns the status text from the server.
async function aiGrade(attemptId, force = false) {
  const { data, error } = await sb.functions.invoke('grade-exam', { body: { attempt_id: attemptId, force } });
  if (error) throw new Error('এআই মূল্যায়ন এখন সম্ভব হয়নি। (ফাংশন ডিপ্লয় ও GEMINI_API_KEY সিক্রেট আছে কিনা দেখুন)');
  return data?.status;
}
const aiTag = (a) => a.graded_by === 'ai' ? html`<br><span class="muted small">🤖 এআই-মূল্যায়িত</span>` : a.graded_by === 'teacher' ? html`<br><span class="muted small">শিক্ষক-মূল্যায়িত</span>`
  : a.ai_status === 'review' ? html`<br><span class="small" style="color:var(--warn,#b45309)">⚠ হাতের লেখা পড়া যায়নি — শিক্ষক দেখুন</span>`
  : ['pending', 'failed', 'grading'].includes(a.ai_status) ? html`<br><span class="muted small">🤖 এআই মূল্যায়ন বাকি</span>` : '';
const aiPending = (a) => a.status === 'submitted' && ['pending', 'failed', 'grading'].includes(a.ai_status);

export async function resultsPage({ root, query }) {
  const admin = isAdminUp();
  const exams = must(await sb.from('exams').select('id,title').order('created_at', { ascending: false }));
  let exam = query.exam || '';
  const load = async () => {
    let q = sb.from('exam_attempts').select('*, student:profiles(full_name,username,class_level), exam:exams(title,total_marks,pass_marks,ai_grading)').neq('status', 'in_progress').order('submitted_at', { ascending: false }).limit(500);
    if (exam) q = q.eq('exam_id', exam); return must(await q);
  };
  let rows = await load();
  put(root, html`<div class="toolbar"><h2>ফলাফল</h2><select id="ex" style="width:auto;max-width:280px"><option value="">সব পরীক্ষা</option>${exams.map((e) => html`<option value="${e.id}" ${e.id === exam ? 'selected' : ''}>${e.title}</option>`)}</select>
    <button class="btn soft" id="aib">🤖 বাকি সব এআই দিয়ে মূল্যায়ন</button> <button class="btn soft" id="csv">${icon('download', 18)} CSV</button></div><div id="tbl"></div>`);
  const draw = () => {
    put($('#tbl', root), rows.length ? html`<div class="table-wrap"><table><thead><tr><th>শিক্ষার্থী</th><th>পরীক্ষা</th><th>এমসিকিউ</th><th>লিখিত</th><th>মোট</th><th>গ্রেড</th><th>অবস্থা</th><th>জমার সময়</th><th></th></tr></thead><tbody>
      ${rows.map((a) => { const t = a.exam?.total_marks || 0, pct = t ? (a.total_score / t) * 100 : 0;
        return html`<tr><td><b>${a.student?.full_name || 'শিক্ষার্থী'}</b><br><span class="muted small">@${a.student?.username || ''}</span></td><td>${a.exam?.title}</td><td>${a.mcq_score == null ? '—' : num(a.mcq_score)}</td><td>${a.written_score == null ? '—' : num(a.written_score)}</td>
        <td><b>${num(a.total_score)}</b>/${num(t)}</td><td>${a.status === 'graded' ? gradeOf(pct).g : '—'}</td><td>${statusBadge(a.status, { submitted: 'মূল্যায়ন বাকি', graded: 'সম্পন্ন' })}${aiTag(a)}</td><td>${fmtDT(a.submitted_at)}</td>
        <td>${aiPending(a) ? html`<button class="btn soft sm" data-ai="${a.id}">🤖 এআই</button> ` : ''}${a.status === 'submitted' || a.written_score != null ? html`<button class="btn primary sm" data-grade="${a.id}">${a.status === 'submitted' ? 'মূল্যায়ন' : 'দেখুন'}</button>` : ''}</td></tr>`; })}</tbody></table></div>` : html`<div class="card">${empty('কোনো ফলাফল নেই।', 'chart')}</div>`);
    $$('[data-ai]', root).forEach((b) => b.addEventListener('click', async () => {
      btnBusy(b, true, ' …');
      try { await aiGrade(b.dataset.ai); rows = await load(); toast('এআই মূল্যায়ন সম্পন্ন।'); draw(); } catch (err) { btnBusy(b, false); toast(errMsg(err), 'err'); }
    }));
    $$('[data-grade]', root).forEach((b) => b.addEventListener('click', () => gradeModal(rows.find((x) => x.id === b.dataset.grade), async () => { rows = await load(); draw(); })));
  };
  $('#ex', root).addEventListener('change', async (e) => { exam = e.target.value; rows = await load(); draw(); });
  $('#aib', root).addEventListener('click', async (e) => {
    const todo = rows.filter(aiPending); if (!todo.length) return toast('এআই-এর জন্য কোনো উত্তরপত্র বাকি নেই।');
    if (!(await confirmBox(`${bn(todo.length)} টি উত্তরপত্র এআই দিয়ে মূল্যায়ন করবেন? একটি একটি করে চলবে, পেজ খোলা রাখুন।`, { yes: 'শুরু করুন', danger: false }))) return;
    const b = e.currentTarget; let done = 0, bad = 0;
    for (const a of todo) {
      btnBusy(b, true, ` ${bn(done + bad + 1)}/${bn(todo.length)}…`);
      try { await aiGrade(a.id); done++; } catch { bad++; }
    }
    btnBusy(b, false); rows = await load(); draw(); toast(`${bn(done)} টি সম্পন্ন${bad ? `, ${bn(bad)} টি হয়নি (পরে আবার চেষ্টা করুন)` : ''}।`, bad ? 'err' : undefined);
  });
  $('#csv', root).addEventListener('click', () => {
    const esc = (s) => `"${String(s ?? '').replace(/"/g, '""')}"`;
    const lines = [['শিক্ষার্থী', 'ইউজারনেম', 'পরীক্ষা', 'এমসিকিউ', 'লিখিত', 'মোট', 'পূর্ণমান', 'অবস্থা'].map(esc).join(',')]
      .concat(rows.map((a) => [a.student?.full_name, a.student?.username, a.exam?.title, a.mcq_score, a.written_score, a.total_score, a.exam?.total_marks, a.status].map(esc).join(',')));
    const url = URL.createObjectURL(new Blob(['﻿' + lines.join('\n')], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a'); a.href = url; a.download = 'results.csv'; a.click(); URL.revokeObjectURL(url);
  });
  draw();
}
async function gradeModal(a, done) {
  const qs = must(await sb.from('questions').select('*').eq('exam_id', a.exam_id).order('position'));
  const written = qs.filter((q) => q.kind === 'written'), max = written.reduce((s, q) => s + Number(q.marks), 0);
  let ai = []; try { const r = await sb.from('attempt_ai').select('results').eq('attempt_id', a.id).maybeSingle(); ai = r.data?.results || []; } catch { /* no AI result yet */ }
  const aiOf = (id) => ai.find((x) => x.id === id);
  const aiSum = ai.reduce((t, x) => t + (Number(x.score) || 0), 0);
  openModal(html`<h3>${a.student?.full_name} — ${a.exam?.title}</h3>
    ${a.ai_status === 'review' ? html`<p class="alert info">⚠ এআই হাতের লেখা স্পষ্ট পড়তে পারেনি, তাই নম্বর প্রকাশ করেনি। ছবি দেখে নিজে নম্বর দিন।</p>` : ''}
    ${qs.map((q, i) => html`<div class="q-edit"><b>${bn(i + 1)}. ${q.body}</b> <span class="badge">${num(q.marks)}</span>
      ${q.kind === 'mcq' ? html`<p class="small ${a.answers?.[q.id] === q.correct_index ? '' : 'muted'}">উত্তর: ${a.answers?.[q.id] != null ? q.options?.[a.answers[q.id]] : '—'} ${a.answers?.[q.id] === q.correct_index ? '✓' : ''}</p>`
                : html`<div class="alert info" style="white-space:pre-line;margin:.5rem 0 0">${a.answers?.[q.id] || ((a.answers?.['img:' + q.id] || []).length ? '(লিখিত উত্তর নেই — ছবি দেখুন)' : 'উত্তর দেয়নি')}</div>
          <div class="row gap wrap mt" data-gimgs="${q.id}"></div>
          ${aiOf(q.id) ? html`<div class="alert info" style="margin:.5rem 0 0"><b>🤖 এআই: ${num(aiOf(q.id).score)} / ${num(q.marks)}</b>${aiOf(q.id).readable === false ? ' (পড়া যায়নি)' : ''}<div class="small" style="white-space:pre-line">${aiOf(q.id).feedback || ''}</div></div>` : ''}
          ${q.model_answer ? html`<details class="mt"><summary class="small muted">আদর্শ উত্তর / নম্বর বিভাজন</summary><div class="small" style="white-space:pre-line">${q.model_answer}</div></details>` : ''}`}</div>`)}
    <form id="g"><div class="field"><label>লিখিত অংশের প্রাপ্ত নম্বর (সর্বোচ্চ ${num(max)})</label><input type="number" name="s" min="0" max="${max}" step="any" value="${a.written_score ?? (ai.length && a.ai_status !== 'review' ? aiSum : '')}" required></div>
      <div class="row end gap">${a.exam?.ai_grading !== false ? html`<button type="button" class="btn soft" id="reai">🤖 আবার এআই দিয়ে মূল্যায়ন</button>` : ''}<button type="button" class="btn ghost" data-close>বন্ধ</button><button class="btn primary" type="submit">নম্বর সংরক্ষণ</button></div></form>`, { wide: true, onMount: (m, close) => {
    $('#g', m).addEventListener('submit', async (e) => {
      e.preventDefault(); const s = Number(e.target.s.value);
      if (!(s >= 0 && s <= max)) return toast(`নম্বর ০ থেকে ${bn(max)} এর মধ্যে হতে হবে।`, 'err');
      const { error } = await sb.from('exam_attempts').update({ written_score: s, status: 'graded', graded_by: 'teacher', ai_status: a.ai_status ? 'done' : null }).eq('id', a.id);
      if (error) return toast(errMsg(error), 'err'); toast('নম্বর সংরক্ষিত হয়েছে।'); close(); done();
    });
    $('#reai', m)?.addEventListener('click', async (e) => {
      if (!(await confirmBox('এআই আবার মূল্যায়ন করলে আগের নম্বর বদলে যাবে (আপনার হাতে দেওয়া নম্বরসহ)। করবেন?', { yes: 'আবার মূল্যায়ন', danger: true }))) return;
      btnBusy(e.currentTarget, true, ' মূল্যায়ন হচ্ছে…');
      try { await aiGrade(a.id, true); toast('এআই মূল্যায়ন সম্পন্ন।'); close(); done(); } catch (err) { btnBusy(e.currentTarget, false); toast(errMsg(err), 'err'); }
    });
    } });
  // handwritten answer photos (only paths inside this student's own folder are trusted)
  setTimeout(async () => {
    for (const q of written) {
      const box = document.querySelector(`[data-gimgs="${q.id}"]`); if (!box) continue;
      for (const path of (a.answers?.['img:' + q.id] || []).filter((x) => typeof x === 'string' && x.startsWith(a.user_id + '/'))) {
        const { data } = await sb.storage.from('doubt-images').createSignedUrl(path, 3600); if (!data?.signedUrl) continue;
        const l = document.createElement('a'); l.href = data.signedUrl; l.target = '_blank'; l.rel = 'noopener';
        l.innerHTML = '<img alt="শিক্ষার্থীর উত্তরের ছবি" style="width:140px;height:140px;object-fit:cover;border-radius:10px;border:1px solid var(--line)">'; l.firstChild.src = data.signedUrl; box.append(l);
      }
    }
  }, 50);
}

// ------------------------------------------------------------------ library books / store products
// "https://drive.google.com/file/d/<ID>/view?..." or "...?id=<ID>" or just the ID
const driveId = (v) => { const t = String(v || '').trim(); if (!t) return null; const m = t.match(/\/d\/([A-Za-z0-9_-]{10,})/) || t.match(/[?&]id=([A-Za-z0-9_-]{10,})/) || t.match(/^([A-Za-z0-9_-]{10,})$/); if (!m) throw new Error('Drive লিংকটি চেনা যায়নি। ফাইলের "Share → Copy link" লিংক দিন।'); return m[1]; };
sections.books = crudPage({
  title: 'লাইব্রেরি বই', table: 'books', select: '*, subject:subjects(name)', search: (r) => `${r.title} ${r.author}`,
  columns: [{ label: 'কভার', render: (r) => imgCell(r.cover_url) }, { label: 'বই', render: (r) => html`<b>${r.title}</b><br><span class="muted small">${r.author || ''}</span>` }, { label: 'শ্রেণি', render: (r) => r.class_level ? classLabel(r.class_level) : 'সব' },
    { label: 'বিষয়', render: (r) => r.subject?.name || '—' }, { label: 'অবস্থা', render: (r) => pub(r.is_published) }],
  fields: [{ name: 'title', label: 'বইয়ের নাম', required: true }, { name: 'author', label: 'লেখক' }, { name: 'class_level', label: 'শ্রেণি', type: 'select', options: classOpts, int: true },
    { name: 'subject_id', label: 'বিষয়', type: 'select', load: subjectOpts }, { name: 'cover_url', label: 'কভার ছবি', type: 'image', folder: 'covers' },
    { name: 'drive_file_id', label: 'অথবা Google Drive ফাইলের লিংক (বড় বইয়ের জন্য)', hint: 'ফাইলটি Drive-এ ব্যক্তিগত রাখুন এবং সার্ভিস অ্যাকাউন্টের ইমেইলের সাথে শেয়ার করুন। শিক্ষার্থী কখনো Drive লিংক পাবে না।', fromForm: driveId },
    { name: 'file_path', label: 'বইয়ের ফাইল (পিডিএফ)', type: 'file', accept: '.pdf,.epub,.doc,.docx,.ppt,.pptx', hint: 'গোপন স্টোরেজে রাখা হবে' },
    { name: 'is_published', label: 'প্রকাশ করুন', type: 'checkbox', default: true }, { name: 'description', label: 'বিবরণ', type: 'textarea' }],
  validate: (p, row) => { if (!(p.file_path || row?.file_path || p.drive_file_id || row?.drive_file_id)) throw new Error('বইয়ের ফাইল আপলোড করুন, অথবা Drive লিংক দিন।'); },
});
// which input boxes each product kind needs (the form only shows these)
const hasDigital = (r) => !!(r && (r.file_path || r.drive_file_id));
const legacyDigitalBook = (r) => !!(r && r.kind === 'book' && !r.is_physical && hasDigital(r));   // an old digital "বই" keeps its file boxes
const PRODUCT_SHOW = {
  sample: (v) => v.kind === 'book' || v.kind === 'pdf',                                               // "একটু পড়ে নিন"
  physical: (v) => v.kind === 'material',                                                             // printed/hand-delivered switch is only a choice for "শিক্ষা উপকরণ"
  stock: (v, r) => v.kind === 'book' ? !legacyDigitalBook(r) : v.kind === 'material' && v.is_physical,
  digital: (v, r) => ['pdf', 'notes', 'slides'].includes(v.kind) || (v.kind === 'material' && !v.is_physical) || (v.kind === 'book' && legacyDigitalBook(r)),
};
sections.products = crudPage({
  beforeSave: (p, row, local = {}) => {
    if ((local.sample_from != null || local.sample_to != null) && p.sample_url === undefined) throw new Error('নমুনার পাতার সীমা দিয়েছেন, কিন্তু পিডিএফ ফাইল বাছেননি।');
    if (local.sample_remove && p.sample_url === undefined) p.sample_url = null;
    // printed or not follows the kind: বই = printed, পিডিএফ/নোট/স্লাইড = digital, শিক্ষা উপকরণ = the admin's choice
    if (p.kind === 'book') p.is_physical = !(legacyDigitalBook(row) && row.kind === p.kind);   // an old digital "বই" keeps working as it was
    else if (['pdf', 'notes', 'slides'].includes(p.kind)) p.is_physical = false;
    if (!p.is_physical) p.stock = null;
    // switching a product to a printed book drops its old digital file, so the buyer is not handed a file too
    if (row && row.kind !== p.kind && p.is_physical) { p.file_path = null; p.drive_file_id = null; }
    // switching away from a kind that has no samples
    if (row && row.kind !== p.kind && !['book', 'pdf'].includes(p.kind) && row.sample_url) p.sample_url = null;
    return p;
  },
  title: 'স্টোর পণ্য', table: 'products', modify: (q) => q.neq('kind', 'course'), search: (r) => r.title,
  intro: 'প্রিমিয়াম কোর্স স্বয়ংক্রিয়ভাবে স্টোরে যুক্ত হয় — কোর্স পেজে মূল্য দিন।',
  columns: [{ label: 'ছবি', render: (r) => imgCell(r.image_url) }, { label: 'পণ্য', render: (r) => html`<b>${r.title}</b>` }, { label: 'ধরন', render: (r) => PRODUCT_KINDS[r.kind] }, { label: 'মূল্য', render: (r) => money(r.price) },
    { label: 'নমুনা', render: (r) => yesNo(!!r.sample_url) }, { label: 'ছাপানো / স্টক', render: (r) => r.is_physical ? html`<span class="badge">ছাপানো</span> ${r.stock == null ? html`<span class="muted small">সীমাহীন</span>` : r.stock <= 0 ? html`<span class="badge err">স্টক শেষ</span>` : html`<span class="small">স্টক ${bn(r.stock)}</span>`}` : '—' },
    { label: 'ফাইল', render: (r) => yesNo(!!(r.file_path || r.drive_file_id)) }, { label: 'অবস্থা', render: (r) => pub(r.is_published) }],
  fields: [{ name: 'title', label: 'পণ্যের নাম', required: true },
    { name: 'kind', label: 'ধরন', type: 'select', options: opt(Object.fromEntries(Object.entries(PRODUCT_KINDS).filter(([k]) => k !== 'course'))), default: 'book', required: true,
      hint: 'বই = ছাপানো হার্ড কপি (ডেলিভারি হবে)। পিডিএফ বই, স্টাডি নোট, অনলাইন স্লাইড = ডিজিটাল ফাইল। ধরন বাছলে নিচে শুধু সেটার দরকারি ঘরগুলো আসবে।' },
    { name: 'price', label: 'মূল্য (৳)', type: 'number', min: 0, default: 0, required: true }, { name: 'image_url', label: 'পণ্যের ছবি / প্রচ্ছদ', type: 'image', folder: 'products' },
    { name: 'is_physical', showIf: PRODUCT_SHOW.physical, label: '📦 এটি হাতে-পাওয়া (ছাপানো) পণ্য — ঠিকানায় ডেলিভারি দিতে হবে', type: 'checkbox', hint: 'চালু করলে শিক্ষার্থীকে ঠিকানা দিতে হবে ও ডেলিভারি চার্জ লাগবে। বন্ধ থাকলে এটি ডিজিটাল ফাইল।' },
    { name: 'stock', showIf: PRODUCT_SHOW.stock, label: 'স্টকে কতটি আছে', type: 'number', min: 0, step: 1, hint: 'ফাঁকা রাখলে সীমাহীন ধরা হবে। 0 দিলে "স্টক শেষ" দেখাবে। প্রতি অর্ডারে নিজে কমে যাবে।' },
    { name: 'sample_url', showIf: PRODUCT_SHOW.sample, label: '📖 "একটু পড়ে নিন" — বইয়ের পিডিএফ (নমুনার জন্য)', type: 'file', accept: '.pdf', bucket: 'public-media', folder: 'samples', prepare: (file, local) => cutPdf(file, local.sample_from, local.sample_to),
      hint: 'পুরো বইয়ের পিডিএফই দিতে পারেন (সর্বোচ্চ ১৫০ MB) — নিচে পাতার সীমা লিখলে শুধু সেই পাতাগুলো আপনার ফোন/কম্পিউটারেই কেটে আলাদা করে আপলোড হবে, পুরো বই কোথাও যাবে না। নমুনা সবার জন্য খোলা থাকে।' },
    { name: 'sample_from', showIf: PRODUCT_SHOW.sample, local: true, type: 'number', min: 1, step: 1, label: 'নমুনা — কোন পাতা থেকে', hint: 'পিডিএফের পাতার ক্রম (১ম, ২য় পাতা…), বইয়ে ছাপা নম্বর নয়।' },
    { name: 'sample_to', showIf: PRODUCT_SHOW.sample, local: true, type: 'number', min: 1, step: 1, label: 'নমুনা — কোন পাতা পর্যন্ত', hint: 'সর্বোচ্চ ৫০ পাতা। যেমন ১ থেকে ২০ লিখলে প্রথম ২০ পাতা নমুনা হবে।' },
    { name: 'sample_remove', showIf: PRODUCT_SHOW.sample, local: true, type: 'checkbox', label: 'আগের নমুনা সরিয়ে দিন (নতুন ফাইল না দিলে)' },
    { name: 'file_path', showIf: PRODUCT_SHOW.digital, label: 'ডিজিটাল ফাইল (ছোট ফাইলের জন্য)', type: 'file', hint: 'ক্রয় সম্পন্ন হলে শিক্ষার্থী লাইব্রেরিতে পাবে। বড় ফাইল হলে নিচের Drive লিংক ব্যবহার করুন।' },
    { name: 'drive_file_id', showIf: PRODUCT_SHOW.digital, label: 'অথবা Google Drive ফাইলের লিংক (বড় ফাইলের জন্য)', hint: 'ফাইলটি Drive-এ ব্যক্তিগত রাখুন এবং সার্ভিস অ্যাকাউন্টের ইমেইলের সাথে শেয়ার করুন। শিক্ষার্থী কখনো Drive লিংক পাবে না।', fromForm: driveId },
    { name: 'description', label: 'বিবরণ', type: 'textarea' }, { name: 'is_published', label: 'প্রকাশ করুন', type: 'checkbox' }],
});

// ------------------------------------------------------------------ orders / payments
sections.orders = async ({ root }) => {
  let status = 'pending', rows = [];
  const isHard = (o) => o.order_items.some((i) => i.product?.is_physical);
  const load = async () => { rows = must(await sb.from('orders').select('*, student:profiles(full_name,username,mobile), payments(*), order_items(qty, price, product:products(title, is_physical))').order('created_at', { ascending: false }).limit(300)); };
  await load();
  const TABS = [['pending', 'যাচাই বাকি'], ['ship', '📦 ডেলিভারি বাকি'], ['paid', 'পরিশোধিত'], ['cancelled', 'বাতিল'], ['', 'সব']];
  put(root, html`<div class="toolbar"><h2>অর্ডার</h2></div><div class="tabs">${TABS.map(([k, v]) => html`<button class="tab ${k === status ? 'active' : ''}" data-s="${k}">${v}</button>`)}</div>
    <div class="search mt">${icon('search', 18)}<input id="oq" placeholder="TrxID, অর্ডার নং, নাম বা মোবাইল দিয়ে খুঁজুন…" autocomplete="off"></div><div id="tbl"></div>`);
  const ago = (t) => { const m = Math.max(0, Math.round((Date.now() - new Date(t).getTime()) / 60000)); return m < 60 ? `${bn(m)} মিনিট` : m < 1440 ? `${bn(Math.floor(m / 60))} ঘণ্টা` : `${bn(Math.floor(m / 1440))} দিন`; };
  const norm = (x) => String(x || '').toLowerCase();
  const shipBox = (o) => html`<div class="small" style="margin-top:.4rem;padding:.45rem .6rem;background:var(--p50,#f5f3ff);border-radius:8px">📦 <b>${o.ship_name || o.student?.full_name}</b> · ${o.ship_phone || ''} · ${o.ship_zone === 'inside' ? 'জেলার ভেতরে' : o.ship_zone === 'outside' ? 'জেলার বাইরে' : ''}<br>${[o.ship_upazila, o.ship_district, o.ship_division].filter(Boolean).join(', ')}<br>${o.shipping_address || ''}${o.courier || o.tracking_no ? html`<br>🚚 ${o.courier || ''} ${o.tracking_no ? html`· ট্র্যাকিং: <b>${o.tracking_no}</b>` : ''}` : ''}</div>`;
  const shipModal = (o) => openModal(html`<h3>ডেলিভারির তথ্য — <code>${o.id.slice(0, 8).toUpperCase()}</code></h3>
    <form id="sf"><div class="field"><label>অবস্থা</label><select name="status"><option value="processing" ${o.status === 'processing' ? 'selected' : ''}>প্রস্তুত হচ্ছে</option><option value="shipped" ${o.status === 'shipped' ? 'selected' : ''}>পাঠানো হয়েছে</option><option value="delivered" ${o.status === 'delivered' ? 'selected' : ''}>পৌঁছেছে</option></select></div>
      <div class="field"><label>কুরিয়ারের নাম</label><input name="courier" maxlength="60" value="${o.courier || ''}" placeholder="যেমন: Sundarban, Pathao, Steadfast, RedX"></div>
      <div class="field"><label>ট্র্যাকিং / কনসাইনমেন্ট নম্বর</label><input name="tracking" maxlength="80" value="${o.tracking_no || ''}"></div>
      <div class="row gap"><button class="btn primary" type="submit">সংরক্ষণ</button><button class="btn ghost" type="button" data-close>বাতিল</button></div></form>`, {
    onMount: (box, close) => { $('#sf', box).addEventListener('submit', async (e) => {
      e.preventDefault(); const v = formObj(e.target), btn = $('button[type=submit]', e.target); btnBusy(btn, true, ' সংরক্ষণ হচ্ছে…');
      const { error } = await sb.rpc('set_order_status', { p_order: o.id, p_status: v.status, p_courier: v.courier || null, p_tracking: v.tracking || null });
      btnBusy(btn, false); if (error) return toast(errMsg(error), 'err');
      close(); toast('ডেলিভারির তথ্য হালনাগাদ হয়েছে।'); await load(); draw();
    }); } });
  const draw = () => {
    const q = norm($('#oq', root)?.value).trim().replace(/\s+/g, '');
    const hit = (o) => { const p = o.payments?.[0]; return [o.id, o.id.slice(0, 8), o.student?.full_name, o.student?.username, o.student?.mobile, p?.trx_id, p?.sender_number, o.ship_phone].some((x) => norm(x).replace(/\s+/g, '').includes(q)); };
    const pc = rows.filter((o) => o.status === 'pending').length, tab = $('[data-s="pending"]', root); if (tab) tab.textContent = `যাচাই বাকি${pc ? ' (' + bn(pc) + ')' : ''}`;
    const list = rows.filter((o) => q ? hit(o) : (!status || (status === 'paid' ? ['paid', 'processing', 'shipped', 'delivered'].includes(o.status) : status === 'ship' ? (isHard(o) && ['paid', 'processing', 'shipped'].includes(o.status)) : o.status === status)));
    put($('#tbl', root), list.length ? html`<div class="table-wrap"><table><thead><tr><th>অর্ডার</th><th>শিক্ষার্থী</th><th>পণ্য</th><th>মোট</th><th>পেমেন্ট</th><th>অবস্থা</th><th>কাজ</th></tr></thead><tbody>
      ${list.map((o) => { const p = o.payments?.[0]; return html`<tr><td><code>${o.id.slice(0, 8).toUpperCase()}</code><br><span class="muted small">${fmtDT(o.created_at)}</span></td>
        <td><b>${o.student?.full_name}</b><br><span class="muted small">${o.student?.mobile || ''}</span></td><td>${o.order_items.map((i) => html`<div>${i.product?.title} × ${bn(i.qty)} ${i.product?.is_physical ? html`<span class="badge">ছাপানো</span>` : ''}</div>`)}${isHard(o) ? shipBox(o) : ''}</td>
        <td><b>${money(o.total)}</b>${Number(o.shipping_fee) > 0 ? html`<br><span class="muted small">(ডেলিভারি ${money(o.shipping_fee)} সহ)</span>` : ''}</td>
        <td>${p && o.total > 0 ? html`${PAY_METHODS[p.method] || p.method}<br><span class="small">TrxID: <b>${p.trx_id}</b></span><br><span class="muted small">${p.sender_number || ''}</span>${o.status === 'pending' ? html`<br><span class="small" style="color:#b45309">⏳ ${ago(o.created_at)} ধরে অপেক্ষায়</span>` : ''}` : '—'}</td><td>${statusBadge(o.status, ORDER_STATUS)}</td>
        <td>${o.status === 'pending' ? html`<button class="btn primary sm" data-ok="${o.id}">নিশ্চিত</button> <button class="btn danger sm" data-no="${o.id}">বাতিল</button>` : isHard(o) && ['paid', 'processing', 'shipped'].includes(o.status) ? html`<button class="btn soft sm" data-ship="${o.id}">📦 ডেলিভারি</button>` : ''}</td></tr>`; })}</tbody></table></div>` : html`<div class="card">${empty('কোনো অর্ডার নেই।', 'receipt')}</div>`);
    $$('[data-ship]', root).forEach((b) => b.addEventListener('click', () => shipModal(rows.find((x) => x.id === b.dataset.ship))));
    $$('[data-ok]', root).forEach((b) => b.addEventListener('click', async () => {
      if (!(await confirmBox('পেমেন্ট যাচাই হয়েছে? নিশ্চিত করলে শিক্ষার্থী কোর্স/ফাইল পেয়ে যাবে (ছাপানো বই হলে ডেলিভারির কাজ শুরু করতে পারবেন)।', { danger: false, yes: 'নিশ্চিত করুন' }))) return;
      const { error } = await sb.rpc('confirm_order', { p_order: b.dataset.ok }); if (error) return toast(errMsg(error), 'err'); toast('অর্ডার নিশ্চিত হয়েছে।'); await load(); draw();
    }));
    $$('[data-no]', root).forEach((b) => b.addEventListener('click', async () => {
      if (!(await confirmBox('এই অর্ডার বাতিল করবেন? ছাপানো বইয়ের স্টক ফিরে যাবে।'))) return;
      const { error } = await sb.rpc('reject_order', { p_order: b.dataset.no }); if (error) return toast(errMsg(error), 'err'); toast('অর্ডার বাতিল হয়েছে।'); await load(); draw();
    }));
  };
  $('#oq', root).addEventListener('input', debounce(() => draw(), 200));
  $$('[data-s]', root).forEach((b) => b.addEventListener('click', () => { status = b.dataset.s; $('#oq', root).value = ''; $$('[data-s]', root).forEach((x) => x.classList.toggle('active', x === b)); draw(); }));
  draw();
};
sections.payments = async ({ root }) => {
  const rows = must(await sb.from('payments').select('*, student:profiles(full_name,username), order:orders(id,status)').order('created_at', { ascending: false }).limit(300));
  const verified = rows.filter((r) => r.status === 'verified').reduce((s, r) => s + Number(r.amount), 0);
  put(root, html`<div class="toolbar"><h2>পেমেন্ট রেকর্ড</h2></div><div class="grid g-stats mb"><div class="card stat"><b>${money(verified) === 'বিনামূল্যে' ? '৳০' : money(verified)}</b><span>যাচাইকৃত মোট আয়</span></div>
    <div class="card stat"><b>${num(rows.filter((r) => r.status === 'pending').length)}</b><span>যাচাই বাকি</span></div></div>
    ${rows.length ? html`<div class="table-wrap"><table><thead><tr><th>তারিখ</th><th>শিক্ষার্থী</th><th>পরিমাণ</th><th>মাধ্যম</th><th>TrxID</th><th>প্রেরকের নম্বর</th><th>অবস্থা</th></tr></thead><tbody>
      ${rows.map((p) => html`<tr><td>${fmtDT(p.created_at)}</td><td>${p.student?.full_name}</td><td>${money(p.amount)}</td><td>${PAY_METHODS[p.method] || '—'}</td><td>${p.trx_id || '—'}</td><td>${p.sender_number || '—'}</td>
      <td>${statusBadge(p.status, { pending: 'বাকি', verified: 'যাচাইকৃত', rejected: 'বাতিল' })}</td></tr>`)}</tbody></table></div>` : html`<div class="card">${empty('কোনো পেমেন্ট নেই।', 'receipt')}</div>`}`);
};

// ------------------------------------------------------------------ announcements / support
sections.announcements = crudPage({
  title: 'ঘোষণা', table: 'announcements', search: (r) => r.title,
  columns: [{ label: 'শিরোনাম', render: (r) => html`<b>${r.title}</b><br><span class="muted small">${(r.body || '').slice(0, 90)}</span>` }, { label: 'তারিখ', render: (r) => fmtDate(r.created_at) }, { label: 'অবস্থা', render: (r) => pub(r.is_published) }],
  fields: [{ name: 'title', label: 'শিরোনাম', required: true }, { name: 'body', label: 'বিস্তারিত', type: 'textarea' }, { name: 'is_published', label: 'প্রকাশ করুন', type: 'checkbox', default: true }],
});
sections.support = async ({ root }) => {
  let kind = '', st = 'open', rows = [];
  const load = async () => { rows = must(await sb.from('support_requests').select('*, student:profiles!support_requests_user_id_fkey(full_name,username,class_level)').order('created_at', { ascending: false }).limit(300)); };
  await load();
  put(root, html`<div class="toolbar"><h2>সাপোর্ট ও ডাউট</h2>
    <select id="k" style="width:auto"><option value="">সব ধরন</option><option value="support">সাপোর্ট</option><option value="doubt">ডাউট</option></select>
    <select id="s" style="width:auto"><option value="open">অপেক্ষমাণ</option><option value="answered">উত্তর দেওয়া</option><option value="closed">বন্ধ</option><option value="">সব</option></select></div><div id="tbl"></div>`);
  const draw = () => {
    const list = rows.filter((r) => (!kind || r.kind === kind) && (!st || r.status === st));
    put($('#tbl', root), list.length ? html`<div class="list">${list.map((r) => html`<div class="card pad"><div class="row between wrap"><div><b>${r.subject}</b> <span class="badge">${r.kind === 'doubt' ? 'ডাউট' : 'সাপোর্ট'}</span></div>${statusBadge(r.status, { open: 'অপেক্ষমাণ', answered: 'উত্তর দেওয়া', closed: 'বন্ধ' })}</div>
      <p class="muted small">${r.student?.full_name} (@${r.student?.username}) · ${r.student?.class_level ? classLabel(r.student.class_level) : ''} · ${fmtDT(r.created_at)}</p><p style="white-space:pre-line">${r.message}</p>
      ${r.reply ? html`<div class="alert ok" style="white-space:pre-line"><b>উত্তর:</b> ${r.reply}</div>` : ''}
      <div class="row gap wrap"><button class="btn primary sm" data-reply="${r.id}">${r.reply ? 'উত্তর সম্পাদনা' : 'উত্তর দিন'}</button>${r.status !== 'closed' ? html`<button class="btn ghost sm" data-close-t="${r.id}">বন্ধ করুন</button>` : ''}</div></div>`)}</div>` : html`<div class="card">${empty('কিছু নেই।', 'chat')}</div>`);
    $$('[data-reply]', root).forEach((b) => b.addEventListener('click', () => {
      const r = rows.find((x) => x.id === b.dataset.reply);
      openModal(html`<h3>উত্তর দিন</h3><p class="muted" style="white-space:pre-line">${r.message}</p><form id="rf"><div class="field"><label>আপনার উত্তর</label><textarea name="reply" required maxlength="4000">${r.reply || ''}</textarea></div>
        <div class="row end gap"><button type="button" class="btn ghost" data-close>বাতিল</button><button class="btn primary" type="submit">পাঠান</button></div></form>`, { onMount: (m, close) => {
        $('#rf', m).addEventListener('submit', async (e) => { e.preventDefault(); const reply = e.target.reply.value.trim(); if (!reply) return;
          const { error } = await sb.from('support_requests').update({ reply, status: 'answered', replied_by: uid() }).eq('id', r.id);
          if (error) return toast(errMsg(error), 'err'); toast('উত্তর পাঠানো হয়েছে।'); close(); await load(); draw(); });
      } });
    }));
    $$('[data-close-t]', root).forEach((b) => b.addEventListener('click', async () => { const { error } = await sb.from('support_requests').update({ status: 'closed' }).eq('id', b.dataset.closeT); if (error) return toast(errMsg(error), 'err'); await load(); draw(); }));
  };
  $('#k', root).addEventListener('change', (e) => { kind = e.target.value; draw(); }); $('#s', root).addEventListener('change', (e) => { st = e.target.value; draw(); });
  draw();
};

// ------------------------------------------------------------------ welcome page + settings (Super Admin)
const saveSetting = async (key, value) => must(await sb.from('site_settings').upsert({ key, value, updated_at: new Date().toISOString() }));
sections.welcome = async ({ root }) => {
  const w = await getSetting('welcome');
  put(root, html`<h2 class="page-title">ওয়েলকাম পেজ ম্যানেজ করুন</h2>
    <form id="f" class="card pad"><div class="form-grid">
      <div class="field" style="grid-column:1/-1"><label>প্রধান শিরোনাম</label><input name="hero_title" value="${w.hero_title || ''}" maxlength="120"></div>
      <div class="field" style="grid-column:1/-1"><label>উপশিরোনাম</label><input name="hero_subtitle" value="${w.hero_subtitle || ''}" maxlength="240"></div>
      <div class="field" style="grid-column:1/-1"><label>পরিচিতি</label><textarea name="intro" rows="3">${w.intro || ''}</textarea></div>
      <div class="field"><label>ইউটিউব চ্যানেল লিঙ্ক</label><input name="youtube_channel_url" type="url" value="${w.youtube_channel_url || ''}" placeholder="https://youtube.com/@..."></div>
      <div class="field" style="grid-column:1/-1"><label>ইউটিউব ভিডিও লিঙ্ক (প্রতি লাইনে একটি)</label><textarea name="video_urls" rows="4">${(w.video_urls || []).join('\n')}</textarea></div>
      <div class="field"><label>যোগাযোগের ফোন</label><input name="contact_phone" value="${w.contact_phone || ''}"></div>
      <div class="field"><label>যোগাযোগের ইমেইল</label><input name="contact_email" type="email" value="${w.contact_email || ''}"></div>
      <div class="field"><label>ঠিকানা</label><input name="contact_address" value="${w.contact_address || ''}"></div>
      <div class="field"><label>সাপোর্টের সময়</label><input name="support_hours" value="${w.support_hours || ''}" placeholder="যেমন: প্রতিদিন সকাল ১০টা – রাত ৮টা"></div></div>
      <button class="btn primary" type="submit">সংরক্ষণ করুন</button> <a class="btn ghost" href="#/" target="_blank">পেজ দেখুন</a></form>
    <p class="muted mt">নির্বাচিত কোর্স, শিক্ষক ও ঘোষণা সংশ্লিষ্ট সেকশন থেকে পরিচালিত হয়: <a href="#/admin/courses">কোর্স</a> · <a href="#/admin/teachers">শিক্ষক</a> · <a href="#/admin/announcements">ঘোষণা</a>।</p>`);
  $('#f', root).addEventListener('submit', async (e) => {
    e.preventDefault(); const v = formObj(e.target), btn = $('button[type=submit]', e.target); btnBusy(btn, true, ' সংরক্ষণ হচ্ছে…');
    try {
      const video_urls = v.video_urls.split('\n').map((s) => s.trim()).filter(Boolean);
      await saveSetting('welcome', { ...w, ...v, video_urls }); toast('ওয়েলকাম পেজ হালনাগাদ হয়েছে।');
    } catch (err) { toast(errMsg(err), 'err'); } btnBusy(btn, false);
  });
};
sections.settings = async ({ root }) => {
  const [pay, ship] = await Promise.all([getSetting('payment'), getSetting('shipping')]);
  put(root, html`<h2 class="page-title">সাইট সেটিংস</h2>
    <form id="f" class="card pad"><h3>পেমেন্ট তথ্য</h3><p class="muted small">শিক্ষার্থীরা চেকআউটের সময় এই নম্বরগুলো দেখে টাকা পাঠাবে। তারপর "অর্ডার" পেজ থেকে আপনি TrxID মিলিয়ে নিশ্চিত করবেন।</p>
      <div class="form-grid"><div class="field"><label>বিকাশ নম্বর</label><input name="bkash" value="${pay.bkash || ''}"></div><div class="field"><label>নগদ নম্বর</label><input name="nagad" value="${pay.nagad || ''}"></div>
        <div class="field"><label>রকেট নম্বর</label><input name="rocket" value="${pay.rocket || ''}"></div></div>
      <div class="field"><label>নির্দেশনা</label><textarea name="note" rows="3">${pay.note || ''}</textarea></div><button class="btn primary" type="submit">সংরক্ষণ করুন</button></form>
    <form id="fs" class="card pad mt"><h3>📦 ছাপানো বইয়ের ডেলিভারি চার্জ</h3><p class="muted small">শুধু কার্টে ছাপানো পণ্য থাকলে প্রতি অর্ডারে একবার যোগ হবে। ডিজিটাল পণ্যে কোনো ডেলিভারি চার্জ লাগে না।</p>
      <div class="form-grid"><div class="field"><label>আপনার জেলা (এখানে কম চার্জ)</label><select name="home_district">${allDistricts().map((d) => html`<option value="${d}" ${d === (ship.home_district || 'নোয়াখালী') ? 'selected' : ''}>${d}</option>`)}</select></div>
        <div class="field"><label>নিজের জেলার ভেতরে (৳)</label><input name="inside" type="number" min="0" step="1" value="${ship.inside ?? 100}" required></div>
        <div class="field"><label>নিজের জেলার বাইরে (৳)</label><input name="outside" type="number" min="0" step="1" value="${ship.outside ?? 130}" required></div>
        <div class="field"><label>এতো টাকার বই কিনলে ডেলিভারি ফ্রি (৳)</label><input name="free_over" type="number" min="0" step="1" value="${ship.free_over ?? 0}"><div class="hint">0 বা ফাঁকা = ফ্রি ডেলিভারি নেই। পণ্যের মূল্য (ছাড়ের পর) এর চেয়ে বেশি বা সমান হলে ফ্রি।</div></div></div>
      <div class="field"><label>ডেলিভারি নোট (চেকআউটে দেখাবে)</label><textarea name="note" rows="2" placeholder="যেমন: জেলার ভেতরে ২-৩ দিন, বাইরে ৪-৭ দিনে পৌঁছাবে।">${ship.note || ''}</textarea></div><button class="btn primary" type="submit">সংরক্ষণ করুন</button></form>
    <div class="card pad mt"><h3>ভূমিকা (Role) ব্যবস্থাপনা</h3><p class="muted">ব্যবহারকারীর ভূমিকা বদলাতে <a href="#/admin/users">ব্যবহারকারী</a> পেজে যান। শুধু সুপার অ্যাডমিন অ্যাডমিন/সুপার অ্যাডমিন নিয়োগ দিতে পারেন।</p></div>`);
  $('#f', root).addEventListener('submit', async (e) => {
    e.preventDefault(); const v = formObj(e.target), btn = $('button[type=submit]', e.target); btnBusy(btn, true, ' সংরক্ষণ হচ্ছে…');
    try { await saveSetting('payment', { ...pay, ...v }); toast('সংরক্ষিত হয়েছে।'); } catch (err) { toast(errMsg(err), 'err'); } btnBusy(btn, false);
  });
  $('#fs', root).addEventListener('submit', async (e) => {
    e.preventDefault(); const v = formObj(e.target), btn = $('button[type=submit]', e.target); btnBusy(btn, true, ' সংরক্ষণ হচ্ছে…');
    try { await saveSetting('shipping', { home_district: v.home_district || 'নোয়াখালী', inside: Math.max(0, Number(v.inside) || 0), outside: Math.max(0, Number(v.outside) || 0), free_over: Math.max(0, Number(v.free_over) || 0), note: (v.note || '').trim() }); toast('ডেলিভারি চার্জ সংরক্ষিত হয়েছে।'); } catch (err) { toast(errMsg(err), 'err'); } btnBusy(btn, false);
  });
};
