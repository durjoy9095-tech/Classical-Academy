// Moderator panel: enrolment, trials, inbox, review, moderation, store ops, menus, FAQ, marketing, videos.
import { html, put, icon, $, $$, errMsg, toast, must, money, bn, num, fmtDT, fmtDate, classLabel, groupLabel, CLASS_LABELS, PAY_METHODS, empty, confirmBox, openModal, btnBusy, formObj, safeUrl, debounce } from '../lib.js';
import { sb, uid, isAdminUp, role, getSetting } from '../db.js';
import { avatar, statusBadge } from '../components.js';
import { crudPage, yesNo, pub, imgCell, downloadCSV } from '../pages/admin-core.js';
import { reg } from '../admin/registry.js';
import { modLog, studentPicker, courseOptions, promptNote, tabbed, reviewBadge, statusMap } from '../admin/helpers.js';

const classOpts = Object.entries(CLASS_LABELS).map(([v, l]) => ({ v, l }));

// ------------------------------------------------------------------ student enrolment + installments
reg('enrollment', async ({ root }) => {
  const courses = await courseOptions();
  let student = null, rows = [];
  const load = async () => { rows = must(await sb.from('enrollments').select('*, student:profiles(full_name,username,mobile), course:courses(title), batch:batches(name)').order('created_at', { ascending: false }).limit(500)); };
  await load();
  put(root, html`<h2 class="page-title">ভর্তি ও কিস্তি ব্যবস্থাপনা</h2>
    <div class="card pad"><h3>নতুন ভর্তি</h3><div id="pick"></div>
      <div class="form-grid"><div class="field"><label>কোর্স</label><select id="course"><option value="">— নির্বাচন করুন —</option>${courses.map((c) => html`<option value="${c.id}">${c.title} (${classLabel(c.class_level)})</option>`)}</select></div>
        <div class="field"><label>ব্যাচ (ঐচ্ছিক)</label><select id="batch"><option value="">— ব্যাচ নেই —</option></select></div>
        <div class="field"><label>কিস্তির সংখ্যা</label><input id="inst" type="number" min="0" max="12" value="0"><div class="hint">০ = এককালীন। কিস্তি হলে প্রথমটি পরিশোধিত ধরা হবে।</div></div></div>
      <button class="btn primary" id="go">ভর্তি করুন</button></div>
    <div class="toolbar mt"><h2>সকল ভর্তি</h2><div class="search">${icon('search', 18)}<input id="q" placeholder="নাম / মোবাইল / কোর্স…"></div></div><div id="tbl"></div>`);
  studentPicker($('#pick', root), (p) => { student = p; });
  $('#course', root).addEventListener('change', async (e) => {
    const b = $('#batch', root); b.innerHTML = '<option value="">— ব্যাচ নেই —</option>';
    if (!e.target.value) return;
    const { data } = await sb.from('batches').select('id,name').eq('course_id', e.target.value).order('name');
    b.insertAdjacentHTML('beforeend', (data || []).map((x) => html`<option value="${x.id}">${x.name}</option>`.s).join(''));
  });
  $('#go', root).addEventListener('click', async (e) => {
    const course = $('#course', root).value; if (!student) return toast('আগে শিক্ষার্থী নির্বাচন করুন।', 'err'); if (!course) return toast('কোর্স নির্বাচন করুন।', 'err');
    btnBusy(e.currentTarget, true, ' অপেক্ষা করুন…');
    const { error } = await sb.rpc('staff_enroll', { p_user: student.id, p_course: course, p_batch: $('#batch', root).value || null, p_installments: Number($('#inst', root).value) || 0 });
    btnBusy(e.currentTarget, false); if (error) return toast(errMsg(error), 'err');
    toast('ভর্তি সম্পন্ন হয়েছে।'); await load(); draw();
  });
  const draw = () => {
    const q = $('#q', root).value.trim().toLowerCase();
    const list = rows.filter((r) => !q || `${r.student?.full_name} ${r.student?.mobile} ${r.student?.username} ${r.course?.title}`.toLowerCase().includes(q));
    put($('#tbl', root), list.length ? html`<div class="table-wrap"><table><thead><tr><th>শিক্ষার্থী</th><th>কোর্স</th><th>ব্যাচ</th><th>কিস্তি</th><th>তারিখ</th><th>কাজ</th></tr></thead><tbody>
      ${list.map((r) => html`<tr><td><b>${r.student?.full_name}</b><br><span class="muted small">${r.student?.mobile || ''}</span></td><td>${r.course?.title}</td><td>${r.batch?.name || '—'}</td>
        <td>${r.installments_total ? html`${bn(r.installments_paid)}/${bn(r.installments_total)} ${r.next_due ? html`<br><span class="muted small">পরবর্তী: ${fmtDate(r.next_due)}</span>` : html`<span class="badge ok">পরিশোধিত</span>`}` : '—'}</td><td>${fmtDate(r.created_at)}</td>
        <td style="white-space:nowrap">${r.installments_total && r.installments_paid < r.installments_total ? html`<button class="btn primary sm" data-pay="${r.id}">কিস্তি পরিশোধ</button> ` : ''}<button class="btn danger sm" data-rm="${r.id}">বাতিল</button></td></tr>`)}</tbody></table></div>` : html`<div class="card">${empty('কোনো ভর্তি নেই।', 'users')}</div>`);
    $$('[data-pay]', root).forEach((b) => b.addEventListener('click', async () => { const { error } = await sb.rpc('mark_installment', { p_enrollment: b.dataset.pay }); if (error) return toast(errMsg(error), 'err'); toast('কিস্তি পরিশোধ নথিভুক্ত হয়েছে।'); await load(); draw(); }));
    $$('[data-rm]', root).forEach((b) => b.addEventListener('click', async () => {
      if (!(await confirmBox('এই ভর্তি বাতিল করবেন? শিক্ষার্থী কোর্সের অ্যাক্সেস হারাবে।'))) return;
      const { error } = await sb.rpc('staff_unenroll', { p_enrollment: b.dataset.rm }); if (error) return toast(errMsg(error), 'err'); toast('ভর্তি বাতিল হয়েছে।'); await load(); draw();
    }));
  };
  $('#q', root).addEventListener('input', debounce(draw, 150)); draw();
});

// ------------------------------------------------------------------ free trials
reg('trials', async ({ root }) => {
  const [courses, cfg] = await Promise.all([courseOptions(true), getSetting('trial')]);
  let student = null, rows = [];
  const load = async () => { rows = must(await sb.from('free_trials').select('*, student:profiles!free_trials_user_id_fkey(full_name,mobile,username), course:courses(title)').order('created_at', { ascending: false }).limit(300)); };
  await load();
  put(root, html`<h2 class="page-title">ফ্রি ট্রায়াল সাবস্ক্রিপশন</h2>
    <div class="card pad"><div id="pick"></div><div id="info"></div>
      <div class="form-grid"><div class="field"><label>কোর্স</label><select id="course"><option value="">— নির্বাচন করুন —</option>${courses.filter((c) => c.price > 0).map((c) => html`<option value="${c.id}">${c.title} (${classLabel(c.class_level)})</option>`)}</select></div>
        <div class="field"><label>মেয়াদ (দিন)</label><input id="days" type="number" min="1" max="60" value="${cfg.default_days || 7}"></div></div>
      <button class="btn primary" id="go">ট্রায়াল চালু করুন</button></div>
    <div class="toolbar mt"><h2>ট্রায়াল ইতিহাস</h2><button class="btn soft" id="exp">${icon('download', 18)}</button></div><div id="tbl"></div>`);
  studentPicker($('#pick', root), (p) => { student = p; });
  const state_ = (r) => r.status === 'revoked' ? ['বাতিল', 'err'] : new Date(r.expires_at) <= new Date() ? ['মেয়াদ শেষ', 'warn'] : ['চালু', 'ok'];
  const draw = () => {
    put($('#tbl', root), rows.length ? html`<div class="table-wrap"><table><thead><tr><th>শিক্ষার্থী</th><th>কোর্স</th><th>শুরু</th><th>মেয়াদ শেষ</th><th>অবস্থা</th><th></th></tr></thead><tbody>
      ${rows.map((r) => { const [l, c] = state_(r); return html`<tr><td><b>${r.student?.full_name}</b><br><span class="muted small">${r.student?.mobile || ''}</span></td><td>${r.course?.title}</td><td>${fmtDate(r.starts_at)}</td><td>${fmtDT(r.expires_at)}</td>
        <td><span class="badge ${c}">${l}</span></td><td>${c === 'ok' ? html`<button class="btn danger sm" data-rev="${r.id}">বাতিল করুন</button>` : ''}</td></tr>`; })}</tbody></table></div>` : html`<div class="card">${empty('এখনো কোনো ট্রায়াল নেই।', 'clock')}</div>`);
    $$('[data-rev]', root).forEach((b) => b.addEventListener('click', async () => {
      if (!(await confirmBox('ট্রায়াল বাতিল করবেন?'))) return;
      const { error } = await sb.rpc('revoke_trial', { p_trial: b.dataset.rev }); if (error) return toast(errMsg(error), 'err'); toast('ট্রায়াল বাতিল হয়েছে।'); await load(); draw();
    }));
  };
  $('#go', root).addEventListener('click', async (e) => {
    const course = $('#course', root).value; if (!student) return toast('আগে মোবাইল নম্বর দিয়ে শিক্ষার্থী খুঁজুন।', 'err'); if (!course) return toast('কোর্স নির্বাচন করুন।', 'err');
    btnBusy(e.currentTarget, true, ' অপেক্ষা করুন…');
    const { error } = await sb.rpc('activate_trial', { p_user: student.id, p_course: course, p_days: Number($('#days', root).value) || 7 });
    btnBusy(e.currentTarget, false); if (error) return toast(/already enrolled/.test(error.message) ? 'শিক্ষার্থী ইতিমধ্যে কোর্সে ভর্তি।' : /duplicate/.test(error.message) ? 'এই কোর্সে ট্রায়াল ইতিমধ্যে চালু আছে।' : errMsg(error), 'err');
    toast('ফ্রি ট্রায়াল চালু হয়েছে।'); await load(); draw();
  });
  $('#exp', root).addEventListener('click', () => downloadCSV('trials.csv', ['শিক্ষার্থী', 'মোবাইল', 'কোর্স', 'শুরু', 'মেয়াদ শেষ', 'অবস্থা'], rows.map((r) => [r.student?.full_name, r.student?.mobile, r.course?.title, r.starts_at, r.expires_at, state_(r)[0]])));
  draw();
});

// ------------------------------------------------------------------ one way inbox
reg('inbox', async ({ root }) => {
  let target = null, rows = [];
  const load = async () => { rows = must(await sb.from('inbox_messages').select('*, student:profiles!inbox_messages_user_id_fkey(full_name,mobile)').order('created_at', { ascending: false }).limit(200)); };
  await load();
  put(root, html`<h2 class="page-title">ওয়ান-ওয়ে ইনবক্স</h2><p class="muted">এখান থেকে পাঠানো বার্তা শিক্ষার্থীর "মেসেজ বক্স"-এ যাবে। শিক্ষার্থী উত্তর দিতে পারবে না।</p>
    <form id="f" class="card pad"><div class="form-grid"><div class="field"><label>প্রাপক</label><select name="audience" id="aud"><option value="all">সব শিক্ষার্থী</option><option value="class">নির্দিষ্ট শ্রেণি</option><option value="user">একজন শিক্ষার্থী</option></select></div>
      <div class="field" id="clsb" hidden><label>শ্রেণি</label><select name="class_level">${classOpts.map((c) => html`<option value="${c.v}">${c.l}</option>`)}</select></div></div>
      <div id="pick" hidden></div>
      <div class="field"><label>শিরোনাম</label><input name="title" required maxlength="120"></div><div class="field"><label>বার্তা</label><textarea name="body" required maxlength="2000"></textarea></div>
      <button class="btn primary" type="submit">${icon('mail', 18)} পাঠান</button></form>
    <div class="section"><h3>পাঠানো বার্তা</h3><div id="tbl"></div></div>`);
  studentPicker($('#pick', root), (p) => { target = p; });
  $('#aud', root).addEventListener('change', (e) => { $('#clsb', root).hidden = e.target.value !== 'class'; $('#pick', root).hidden = e.target.value !== 'user'; });
  const draw = () => put($('#tbl', root), rows.length ? html`<div class="list">${rows.map((m) => html`<div class="card pad"><div class="row between wrap"><b>${m.title}</b><span class="badge">${m.audience === 'all' ? 'সবাই' : m.audience === 'class' ? classLabel(m.class_level) : m.student?.full_name || 'একজন'}</span></div>
    <p class="muted small">${fmtDT(m.created_at)}</p><p style="white-space:pre-line">${m.body}</p><button class="btn danger sm" data-del="${m.id}">মুছুন</button></div>`)}</div>` : html`<div class="card">${empty('এখনো কোনো বার্তা পাঠানো হয়নি।', 'mail')}</div>`);
  $('#tbl', root).addEventListener('click', async (e) => {
    const b = e.target.closest('[data-del]'); if (!b || !(await confirmBox('বার্তাটি মুছে ফেলবেন?'))) return;
    const { error } = await sb.from('inbox_messages').delete().eq('id', b.dataset.del); if (error) return toast(errMsg(error), 'err'); await load(); draw();
  });
  $('#f', root).addEventListener('submit', async (e) => {
    e.preventDefault(); const v = formObj(e.target); const btn = $('button[type=submit]', e.target);
    if (v.audience === 'user' && !target) return toast('প্রাপক শিক্ষার্থী নির্বাচন করুন।', 'err');
    btnBusy(btn, true, ' পাঠানো হচ্ছে…');
    const row = { title: v.title.trim(), body: v.body.trim(), audience: v.audience, class_level: v.audience === 'class' ? Number(v.class_level) : null, user_id: v.audience === 'user' ? target.id : null };
    const { error } = await sb.from('inbox_messages').insert(row); btnBusy(btn, false);
    if (error) return toast(errMsg(error), 'err'); await modLog('inbox_send', 'inbox', null, row.title);
    toast('বার্তা পাঠানো হয়েছে।'); e.target.reset(); await load(); draw();
  });
  draw();
});

// ------------------------------------------------------------------ academic content review
reg('review', async ({ root }) => {
  const defs = [
    { key: 'courses', table: 'courses', label: 'কোর্স', sel: '*, teacher:teachers(full_name)', title: (r) => r.title, sub: (r) => `${classLabel(r.class_level)} · ${r.teacher?.full_name || ''}`, pubField: 'is_published' },
    { key: 'lessons', table: 'lessons', label: 'পাঠ / ভিডিও / নোট / পিডিএফ', sel: '*, course:courses(title)', title: (r) => r.title, sub: (r) => `${r.course?.title || ''} · ${r.kind}`, pubField: 'is_published' },
    { key: 'exams', table: 'exams', label: 'পরীক্ষা', sel: '*', title: (r) => r.title, sub: (r) => classLabel(r.class_level), pubField: 'is_published' },
    { key: 'books', table: 'books', label: 'বই / পিডিএফ / স্লাইড', sel: '*', title: (r) => r.title, sub: (r) => r.author || '', pubField: 'is_published' },
  ];
  tabbed(root, 'একাডেমিক কনটেন্ট রিভিউ', defs.map((d) => ({ key: d.key, label: d.label, render: async (box) => {
    let rows = [], f = 'pending';
    const load = async () => { rows = must(await sb.from(d.table).select(d.sel).order('created_at', { ascending: false }).limit(300)); };
    await load();
    put(box, html`<div class="tabs">${[['pending', 'রিভিউ বাকি'], ['changes_requested', 'পরিবর্তন চাওয়া'], ['rejected', 'প্রত্যাখ্যাত'], ['approved', 'অনুমোদিত'], ['', 'সব']].map(([k, v]) => html`<button class="tab ${k === f ? 'active' : ''}" data-f="${k}">${v}</button>`)}</div><div id="rows"></div>`);
    const draw = () => {
      const list = rows.filter((r) => !f || r.review_status === f);
      put($('#rows', box), list.length ? html`<div class="list">${list.map((r) => html`<div class="card pad"><div class="row between wrap gap"><div><b>${d.title(r)}</b><br><span class="muted small">${d.sub(r)}</span></div>
        <div>${reviewBadge(r.review_status)} <span class="badge ${r[d.pubField] ? 'ok' : ''}">${r[d.pubField] ? 'প্রকাশিত' : 'লুকানো'}</span></div></div>
        ${r.review_note ? html`<p class="small muted mt">মন্তব্য: ${r.review_note}</p>` : ''}
        <div class="row gap wrap mt"><button class="btn primary sm" data-act="approved" data-id="${r.id}">${icon('check', 15)} অনুমোদন</button><button class="btn soft sm" data-act="changes_requested" data-id="${r.id}">পরিবর্তন চান</button>
          <button class="btn danger sm" data-act="rejected" data-id="${r.id}">প্রত্যাখ্যান</button><button class="btn ghost sm" data-pub="${r[d.pubField] ? 0 : 1}" data-id="${r.id}">${r[d.pubField] ? 'লুকান (Hide)' : 'প্রকাশ / পুনরুদ্ধার'}</button></div></div>`)}</div>` : html`<div class="card">${empty('কিছু নেই।', 'shield')}</div>`);
    };
    box.addEventListener('click', async (e) => {
      const tab = e.target.closest('[data-f]'); if (tab) { f = tab.dataset.f; $$('[data-f]', box).forEach((x) => x.classList.toggle('active', x === tab)); return draw(); }
      const a = e.target.closest('[data-act]'), p = e.target.closest('[data-pub]');
      if (a) {
        let note = null;
        if (a.dataset.act !== 'approved') { note = await promptNote(a.dataset.act === 'rejected' ? 'প্রত্যাখ্যানের কারণ' : 'কী পরিবর্তন প্রয়োজন?', { required: true }); if (note == null) return; }
        const { error } = await sb.rpc('review_content', { p_table: d.table, p_id: a.dataset.id, p_status: a.dataset.act, p_note: note }); if (error) return toast(errMsg(error), 'err');
        toast('রিভিউ সংরক্ষিত হয়েছে।'); await load(); draw();
      } else if (p) {
        const { error } = await sb.rpc('set_published', { p_table: d.table, p_id: p.dataset.id, p_on: p.dataset.pub === '1' }); if (error) return toast(errMsg(error), 'err'); await load(); draw();
      }
    });
    draw();
  } })));
});

// ------------------------------------------------------------------ moderation & reports
const REPORT_KIND = { incorrect_content: 'ভুল কনটেন্ট', spam: 'স্প্যাম', inappropriate: 'অনুপযুক্ত কনটেন্ট', comment: 'কমেন্ট', student: 'শিক্ষার্থী রিপোর্ট', suspicious_account: 'সন্দেহজনক অ্যাকাউন্ট', error: 'এরর রিপোর্ট', other: 'অন্যান্য' };
reg('moderation', async ({ root }) => {
  tabbed(root, 'মডারেশন ও রিপোর্ট', [
    { key: 'reports', label: 'রিপোর্টসমূহ', render: async (box) => {
      let rows = [], st = 'open', kd = '';
      const load = async () => { rows = must(await sb.from('content_reports').select('*, reporter:profiles!content_reports_reporter_id_fkey(full_name,username)').order('created_at', { ascending: false }).limit(300)); };
      await load();
      put(box, html`<div class="toolbar"><select id="st" style="width:auto"><option value="open">খোলা</option><option value="escalated">অ্যাডমিনে পাঠানো</option><option value="resolved">নিষ্পন্ন</option><option value="dismissed">বাতিল</option><option value="">সব</option></select>
        <select id="kd" style="width:auto"><option value="">সব ধরন</option>${Object.entries(REPORT_KIND).map(([k, v]) => html`<option value="${k}">${v}</option>`)}</select><button class="btn primary" id="new">${icon('plus', 18)} নতুন রিপোর্ট</button></div><div id="rows"></div>`);
      const draw = () => {
        const list = rows.filter((r) => (!st || r.status === st) && (!kd || r.kind === kd));
        put($('#rows', box), list.length ? html`<div class="list">${list.map((r) => html`<div class="card pad"><div class="row between wrap"><div><span class="badge">${REPORT_KIND[r.kind]}</span> <b>${r.target_label || r.target_type || ''}</b></div>${statusBadge(r.status, { open: 'খোলা', escalated: 'এস্কেলেটেড', resolved: 'নিষ্পন্ন', dismissed: 'বাতিল' })}</div>
          <p class="muted small">রিপোর্টার: ${r.reporter?.full_name || 'অজানা'} · ${fmtDT(r.created_at)}</p><p style="white-space:pre-line">${r.reason}</p>${r.note ? html`<p class="alert info">মন্তব্য: ${r.note}</p>` : ''}
          ${r.status === 'open' || r.status === 'escalated' ? html`<div class="row gap wrap"><button class="btn primary sm" data-a="resolved" data-id="${r.id}">নিষ্পন্ন</button><button class="btn ghost sm" data-a="dismissed" data-id="${r.id}">বাতিল</button>
            ${r.status === 'open' ? html`<button class="btn soft sm" data-a="escalated" data-id="${r.id}">অ্যাডমিনে পাঠান</button>` : ''}
            ${['courses', 'exams', 'books', 'lessons'].includes(r.target_type) && r.target_id ? html`<button class="btn soft sm" data-hide="${r.id}">কনটেন্ট লুকান</button>` : ''}
            ${r.target_type === 'user' && r.target_id ? html`<button class="btn soft sm" data-warn="${r.id}">সতর্কতা পাঠান</button>` : ''}</div>` : ''}</div>`)}</div>` : html`<div class="card">${empty('কোনো রিপোর্ট নেই।', 'shield')}</div>`);
      };
      $('#st', box).addEventListener('change', (e) => { st = e.target.value; draw(); }); $('#kd', box).addEventListener('change', (e) => { kd = e.target.value; draw(); });
      $('#new', box).addEventListener('click', () => openModal(html`<h3>নতুন রিপোর্ট</h3><form id="nf"><div class="field"><label>ধরন</label><select name="kind">${Object.entries(REPORT_KIND).map(([k, v]) => html`<option value="${k}">${v}</option>`)}</select></div>
        <div class="field"><label>বিষয় / লক্ষ্য</label><input name="target_label" maxlength="120"></div><div class="field"><label>বিবরণ</label><textarea name="reason" required></textarea></div>
        <div class="row end gap"><button type="button" class="btn ghost" data-close>বাতিল</button><button class="btn primary" type="submit">সংরক্ষণ</button></div></form>`, { onMount: (m, close) => {
        $('#nf', m).addEventListener('submit', async (e) => { e.preventDefault(); const v = formObj(e.target);
          const { error } = await sb.from('content_reports').insert({ kind: v.kind, target_label: v.target_label || null, reason: v.reason.trim() }); if (error) return toast(errMsg(error), 'err');
          await modLog('report_create', 'report', null, v.kind); close(); await load(); draw(); }); } }));
      box.addEventListener('click', async (e) => {
        const a = e.target.closest('[data-a]'), h = e.target.closest('[data-hide]'), w = e.target.closest('[data-warn]');
        if (a) {
          const note = await promptNote('মন্তব্য (ঐচ্ছিক)', { ok: 'সংরক্ষণ' }); if (note == null) return;
          const { error } = await sb.from('content_reports').update({ status: a.dataset.a, handled_by: uid(), note: note || null }).eq('id', a.dataset.id); if (error) return toast(errMsg(error), 'err');
          await modLog('report_' + a.dataset.a, 'report', a.dataset.id, note); await load(); draw();
        } else if (h) {
          const r = rows.find((x) => x.id === h.dataset.hide);
          const { error } = await sb.rpc('set_published', { p_table: r.target_type, p_id: r.target_id, p_on: false }); if (error) return toast(errMsg(error), 'err'); toast('কনটেন্ট লুকানো হয়েছে।');
        } else if (w) {
          const r = rows.find((x) => x.id === w.dataset.warn); const note = await promptNote('সতর্কবার্তা', { required: true, ok: 'পাঠান' }); if (!note) return;
          const { error } = await sb.rpc('warn_user', { p_user: r.target_id, p_note: note }); if (error) return toast(errMsg(error), 'err'); toast('সতর্কতা পাঠানো হয়েছে।');
        }
      });
      draw();
    } },
    { key: 'comments', label: 'রিভিউ / কমেন্ট মডারেশন', render: async (box) => {
      let rows = must(await sb.from('course_reviews').select('*, student:profiles(full_name,username), course:courses(title)').order('created_at', { ascending: false }).limit(300));
      const draw = () => put(box, rows.length ? html`<div class="list">${rows.map((r) => html`<div class="card pad"><div class="row between wrap"><b>${r.student?.full_name} → ${r.course?.title}</b><span>${'★'.repeat(r.rating)}${'☆'.repeat(5 - r.rating)}</span></div>
        <p style="white-space:pre-line">${r.comment || '—'}</p><p class="small muted">${fmtDT(r.created_at)} ${r.hidden ? html`<span class="badge err">লুকানো</span>` : ''}</p>
        <div class="row gap"><button class="btn soft sm" data-hide="${r.id}">${r.hidden ? 'পুনরুদ্ধার' : 'লুকান'}</button><button class="btn danger sm" data-del="${r.id}">মুছুন</button></div></div>`)}</div>` : html`<div class="card">${empty('কোনো রিভিউ নেই।', 'chat')}</div>`);
      box.onclick = async (e) => {
        const h = e.target.closest('[data-hide]'), d = e.target.closest('[data-del]');
        if (h) { const r = rows.find((x) => x.id === h.dataset.hide); const { error } = await sb.from('course_reviews').update({ hidden: !r.hidden }).eq('id', r.id); if (error) return toast(errMsg(error), 'err'); r.hidden = !r.hidden; await modLog(r.hidden ? 'comment_hide' : 'comment_restore', 'review', r.id); draw(); }
        if (d && (await confirmBox('রিভিউ মুছে ফেলবেন?'))) { const { error } = await sb.from('course_reviews').delete().eq('id', d.dataset.del); if (error) return toast(errMsg(error), 'err'); await modLog('comment_delete', 'review', d.dataset.del); rows = rows.filter((x) => x.id !== d.dataset.del); draw(); }
      };
      draw();
    } },
    { key: 'warnings', label: 'সতর্কতা ইতিহাস', render: async (box) => {
      const rows = must(await sb.from('moderation_actions').select('*, actor:profiles(full_name)').eq('action', 'warning').order('created_at', { ascending: false }).limit(200));
      put(box, rows.length ? html`<div class="table-wrap"><table><thead><tr><th>তারিখ</th><th>মডারেটর</th><th>বার্তা</th></tr></thead><tbody>${rows.map((r) => html`<tr><td>${fmtDT(r.created_at)}</td><td>${r.actor?.full_name || ''}</td><td>${r.note}</td></tr>`)}</tbody></table></div>` : html`<div class="card">${empty('কোনো সতর্কতা পাঠানো হয়নি।', 'shield')}</div>`);
    } },
  ]);
});

// ------------------------------------------------------------------ subscriptions (read-only overview)
reg('subscriptions', async ({ root }) => {
  const [en, tr] = await Promise.all([
    sb.from('enrollments').select('created_at, installments_total, installments_paid, student:profiles(full_name,mobile), course:courses(title)').order('created_at', { ascending: false }).limit(500),
    sb.from('free_trials').select('*, student:profiles!free_trials_user_id_fkey(full_name,mobile), course:courses(title)').order('created_at', { ascending: false }).limit(500)]);
  must(en); must(tr);
  const all = [...en.data.map((e) => ({ t: 'পেইড / ভর্তি', name: e.student?.full_name, mob: e.student?.mobile, course: e.course?.title, start: e.created_at, exp: null, st: e.installments_total && e.installments_paid < e.installments_total ? 'কিস্তি চলছে' : 'চালু' })),
    ...tr.data.map((t) => ({ t: 'ফ্রি ট্রায়াল', name: t.student?.full_name, mob: t.student?.mobile, course: t.course?.title, start: t.starts_at, exp: t.expires_at, st: t.status === 'revoked' ? 'বাতিল' : new Date(t.expires_at) <= new Date() ? 'মেয়াদ শেষ' : 'চালু' }))];
  let f = '';
  put(root, html`<div class="toolbar"><h2>সাবস্ক্রিপশন তালিকা</h2><select id="f" style="width:auto"><option value="">সব অবস্থা</option>${['চালু', 'কিস্তি চলছে', 'মেয়াদ শেষ', 'বাতিল'].map((x) => html`<option>${x}</option>`)}</select>
    <button class="btn soft" id="exp">${icon('download', 18)}</button></div><div id="tbl"></div>`);
  const draw = () => { const l = all.filter((x) => !f || x.st === f); put($('#tbl', root), l.length ? html`<div class="table-wrap"><table><thead><tr><th>শিক্ষার্থী</th><th>কোর্স</th><th>ধরন</th><th>শুরু</th><th>মেয়াদ</th><th>অবস্থা</th></tr></thead><tbody>
    ${l.map((x) => html`<tr><td><b>${x.name}</b><br><span class="muted small">${x.mob || ''}</span></td><td>${x.course}</td><td>${x.t}</td><td>${fmtDate(x.start)}</td><td>${x.exp ? fmtDate(x.exp) : 'সীমাহীন'}</td><td><span class="badge ${x.st === 'চালু' ? 'ok' : x.st === 'বাতিল' ? 'err' : 'warn'}">${x.st}</span></td></tr>`)}</tbody></table></div>` : html`<div class="card">${empty('কিছু নেই।', 'receipt')}</div>`); return l; };
  $('#f', root).addEventListener('change', (e) => { f = e.target.value; draw(); });
  $('#exp', root).addEventListener('click', () => { const l = all.filter((x) => !f || x.st === f); downloadCSV('subscriptions.csv', ['শিক্ষার্থী', 'মোবাইল', 'কোর্স', 'ধরন', 'শুরু', 'মেয়াদ', 'অবস্থা'], l.map((x) => [x.name, x.mob, x.course, x.t, x.start, x.exp, x.st])); });
  draw();
});

// ------------------------------------------------------------------ store operations (stock + order status, no prices/payments)
const OPS = { paid: 'পেমেন্ট নিশ্চিত', processing: 'প্রস্তুত হচ্ছে', shipped: 'পাঠানো হয়েছে', delivered: 'পৌঁছেছে' };
reg('storeops', async ({ root }) => {
  tabbed(root, 'স্টক ও অর্ডার অবস্থা', [
    { key: 'stock', label: 'স্টক', render: async (box) => {
      const rows = must(await sb.from('products').select('id,title,kind,stock,is_physical,is_published').neq('kind', 'course').order('title'));
      put(box, rows.length ? html`<p class="muted small">স্টক ফাঁকা রাখলে সীমাহীন ধরা হয়। মূল্য পরিবর্তন শুধু অ্যাডমিন করতে পারেন।</p><div class="table-wrap"><table><thead><tr><th>পণ্য</th><th>ধরন</th><th>স্টক</th><th></th></tr></thead><tbody>
        ${rows.map((p) => html`<tr><td><b>${p.title}</b> ${p.is_published ? '' : html`<span class="badge">খসড়া</span>`}</td><td>${p.is_physical ? 'ছাপানো বই / ভৌত পণ্য' : 'ডিজিটাল'}</td><td><input type="number" min="0" value="${p.stock ?? ''}" data-s="${p.id}" style="width:110px" placeholder="সীমাহীন"></td><td><button class="btn primary sm" data-save="${p.id}">সংরক্ষণ</button></td></tr>`)}</tbody></table></div>` : html`<div class="card">${empty('কোনো পণ্য নেই।', 'store')}</div>`);
      box.onclick = async (e) => { const b = e.target.closest('[data-save]'); if (!b) return; const v = $(`[data-s="${b.dataset.save}"]`, box).value;
        const { error } = await sb.rpc('set_stock', { p_product: b.dataset.save, p_stock: v === '' ? null : Number(v) }); if (error) return toast(errMsg(error), 'err'); toast('স্টক হালনাগাদ হয়েছে।'); };
    } },
    { key: 'orders', label: 'অর্ডার অবস্থা', render: async (box) => {
      const [o, it] = await Promise.all([sb.from('orders_ops').select('*').order('created_at', { ascending: false }).limit(200), sb.from('order_items_ops').select('*')]);
      must(o); must(it);
      const ids = [...new Set(o.data.map((x) => x.user_id))];
      const names = ids.length ? Object.fromEntries(must(await sb.from('profiles').select('id,full_name,mobile').in('id', ids)).map((p) => [p.id, p])) : {};
      put(box, o.data.length ? html`<p class="muted small">পেমেন্ট ও মূল্যের তথ্য এখানে দেখা যায় না। কুরিয়ার/ট্র্যাকিং নম্বর লিখে তারপর অবস্থা বাছুন।</p><div class="table-wrap"><table><thead><tr><th>অর্ডার</th><th>শিক্ষার্থী</th><th>পণ্য</th><th>ঠিকানা</th><th>অবস্থা</th><th>পরিবর্তন</th></tr></thead><tbody>
        ${o.data.map((x) => html`<tr><td><code>${x.id.slice(0, 8).toUpperCase()}</code><br><span class="muted small">${fmtDT(x.created_at)}</span></td><td>${names[x.user_id]?.full_name}<br><span class="muted small">${names[x.user_id]?.mobile || ''}</span></td>
          <td>${it.data.filter((i) => i.order_id === x.id).map((i) => html`<div>${i.product_title} × ${bn(i.qty)}</div>`)}</td><td class="small">${x.ship_name ? html`<b>${x.ship_name}</b> · ${x.ship_phone || ''}<br>` : ''}${[x.ship_upazila, x.ship_district, x.ship_division].filter(Boolean).join(', ')}${x.ship_district ? html`<br>` : ''}${x.shipping_address || '—'}${x.courier || x.tracking_no ? html`<br>🚚 ${x.courier || ''} ${x.tracking_no || ''}` : ''}</td>
          <td>${x.status === 'pending' ? html`<span class="badge warn">পেমেন্ট যাচাই বাকি</span>` : x.status === 'cancelled' ? html`<span class="badge err">বাতিল</span>` : html`<span class="badge ok">${OPS[x.status]}</span>`}</td>
          <td>${['paid', 'processing', 'shipped'].includes(x.status) ? html`<select data-o="${x.id}"><option value="">—</option>${['processing', 'shipped', 'delivered'].map((s) => html`<option value="${s}">${OPS[s]}</option>`)}</select>${x.shipping_address ? html`<br><input data-c="${x.id}" placeholder="কুরিয়ার" maxlength="60" value="${x.courier || ''}" style="margin-top:.3rem"><input data-t="${x.id}" placeholder="ট্র্যাকিং নম্বর" maxlength="80" value="${x.tracking_no || ''}" style="margin-top:.3rem">` : ''}` : ''}</td></tr>`)}</tbody></table></div>` : html`<div class="card">${empty('কোনো অর্ডার নেই।', 'receipt')}</div>`);
      box.onchange = async (e) => { const s = e.target.closest('[data-o]'); if (!s || !s.value) return; const id = s.dataset.o; const { error } = await sb.rpc('set_order_status', { p_order: id, p_status: s.value, p_courier: $(`[data-c="${id}"]`, box)?.value || null, p_tracking: $(`[data-t="${id}"]`, box)?.value || null }); if (error) return toast(errMsg(error), 'err'); toast('অবস্থা হালনাগাদ হয়েছে।'); };
    } },
  ]);
});

// ------------------------------------------------------------------ menus / FAQ / feedback
reg('menus', crudPage({
  title: 'মেনু ম্যানেজমেন্ট', table: 'menu_items', order: { col: 'position', asc: true }, publishField: 'visible', search: (r) => `${r.label} ${r.path}`,
  intro: 'ওয়েবসাইট মেনু ওয়েলকাম পেজের হেডারে এবং শিক্ষার্থী মেনু হোম পেজের "দ্রুত লিঙ্ক"-এ দেখায়। নিচের ছয়টি প্রধান নেভিগেশন বাটন স্থির থাকে।',
  columns: [{ label: 'মেনু', render: (r) => r.menu === 'website' ? 'ওয়েবসাইট' : 'শিক্ষার্থী', sort: (r) => r.menu }, { label: 'লেবেল', render: (r) => html`<b>${r.label}</b>` }, { label: 'লিঙ্ক', render: (r) => r.path },
    { label: 'ক্রম', render: (r) => bn(r.position), sort: (r) => r.position }, { label: 'দৃশ্যমান', render: (r) => yesNo(r.visible) }],
  fields: [{ name: 'menu', label: 'মেনু', type: 'select', options: [{ v: 'website', l: 'ওয়েবসাইট মেনু' }, { v: 'student', l: 'শিক্ষার্থী নেভিগেশন (দ্রুত লিঙ্ক)' }], required: true },
    { name: 'label', label: 'লেবেল', required: true, maxlength: 40 }, { name: 'path', label: 'লিঙ্ক', required: true, hint: 'যেমন: /courses বা https://…', toForm: (v) => v, },
    { name: 'position', label: 'ক্রম', type: 'number', step: 1, default: 0 }, { name: 'visible', label: 'দৃশ্যমান', type: 'checkbox', default: true }],
  validate: (p) => { if (!/^(\/|https?:\/\/)/.test(p.path)) throw new Error('লিঙ্ক / বা https:// দিয়ে শুরু হতে হবে।'); },
}));

reg('misc', async ({ root }) => {
  const faq = crudPage({ title: 'FAQ ও হেল্প আর্টিকেল', table: 'faqs', order: { col: 'position', asc: true }, search: (r) => r.question,
    columns: [{ label: 'ধরন', render: (r) => r.kind === 'faq' ? 'FAQ' : 'হেল্প' }, { label: 'প্রশ্ন / শিরোনাম', render: (r) => html`<b>${r.question}</b>` }, { label: 'ক্রম', render: (r) => bn(r.position) }, { label: 'অবস্থা', render: (r) => pub(r.is_published) }],
    fields: [{ name: 'kind', label: 'ধরন', type: 'select', options: [{ v: 'faq', l: 'FAQ' }, { v: 'help', l: 'হেল্প আর্টিকেল' }], default: 'faq', required: true }, { name: 'question', label: 'প্রশ্ন / শিরোনাম', required: true },
      { name: 'answer', label: 'উত্তর / বিস্তারিত', type: 'textarea', required: true }, { name: 'position', label: 'ক্রম', type: 'number', step: 1, default: 0 }, { name: 'is_published', label: 'প্রকাশ করুন', type: 'checkbox', default: true }] });
  tabbed(root, 'FAQ, ফিডব্যাক ও হেল্প', [
    { key: 'faq', label: 'FAQ / হেল্প', render: (box) => faq({ root: box }) },
    { key: 'fb', label: 'ফিডব্যাক', render: async (box) => {
      const rows = must(await sb.from('feedbacks').select('*, student:profiles(full_name,username)').order('created_at', { ascending: false }).limit(300));
      put(box, rows.length ? html`<div class="list">${rows.map((r) => html`<div class="card pad"><div class="row between"><b>${r.student?.full_name || 'অজানা'}</b><span>${r.rating ? '★'.repeat(r.rating) : ''}</span></div><p style="white-space:pre-line">${r.message}</p><p class="small muted">${fmtDT(r.created_at)}</p></div>`)}</div>` : html`<div class="card">${empty('কোনো ফিডব্যাক নেই।', 'chat')}</div>`);
    } },
    { key: 'err', label: 'এরর রিপোর্ট', render: async (box) => {
      const rows = must(await sb.from('content_reports').select('*, reporter:profiles!content_reports_reporter_id_fkey(full_name)').eq('kind', 'error').order('created_at', { ascending: false }).limit(200));
      put(box, rows.length ? html`<div class="list">${rows.map((r) => html`<div class="card pad"><b>${r.target_label || 'এরর'}</b> ${statusBadge(r.status, { open: 'খোলা', resolved: 'নিষ্পন্ন', dismissed: 'বাতিল', escalated: 'এস্কেলেটেড' })}<p>${r.reason}</p><p class="small muted">${r.reporter?.full_name || ''} · ${fmtDT(r.created_at)}</p></div>`)}</div>` : html`<div class="card">${empty('কোনো এরর রিপোর্ট নেই।', 'shield')}</div>`);
    } },
    { key: 'notice', label: 'অ্যাপ নোটিশ', render: async (box) => { put(box, html`<div class="card pad"><p>অ্যাপ নোটিশ "ঘোষণা" সেকশন থেকে পরিচালিত হয়।</p><a class="btn primary" href="#/admin/announcements">ঘোষণায় যান</a></div>`); } },
  ]);
});

// ------------------------------------------------------------------ marketing
reg('marketing', async ({ root }) => {
  const admin = isAdminUp();
  const promo = crudPage({ title: 'প্রোমো কোড', table: 'promo_codes', publishField: 'active', canCreate: admin, canEdit: () => admin, canDelete: admin, search: (r) => r.code,
    intro: admin ? 'প্রোমো কোড চেকআউটে মোট মূল্যের ওপর ছাড় দেয়।' : 'প্রোমো কোডের আর্থিক কনফিগারেশন শুধু অ্যাডমিন পরিবর্তন করতে পারেন (আপনি শুধু দেখতে পারবেন)।',
    columns: [{ label: 'কোড', render: (r) => html`<b>${r.code}</b>` }, { label: 'ছাড়', render: (r) => bn(r.percent) + '%' }, { label: 'ব্যবহার', render: (r) => `${bn(r.used_count)}${r.max_uses ? '/' + bn(r.max_uses) : ''}` }, { label: 'মেয়াদ', render: (r) => r.expires_at ? fmtDate(r.expires_at) : 'সীমাহীন' }, { label: 'সক্রিয়', render: (r) => yesNo(r.active) }],
    fields: [{ name: 'code', label: 'কোড (ইংরেজি বড় হাতের)', required: true, maxlength: 20, fromForm: (v) => String(v).toUpperCase().replace(/[^A-Z0-9_-]/g, '') }, { name: 'percent', label: 'ছাড় (%)', type: 'number', min: 1, step: 1, required: true },
      { name: 'max_uses', label: 'সর্বোচ্চ ব্যবহার', type: 'number', min: 1, step: 1 }, { name: 'expires_at', label: 'মেয়াদ শেষ', type: 'datetime' }, { name: 'active', label: 'সক্রিয়', type: 'checkbox', default: true }] });
  const banners = crudPage({ title: 'ব্যানার', table: 'banners', publishField: 'is_active', order: { col: 'position', asc: true }, search: (r) => r.title,
    columns: [{ label: 'ছবি', render: (r) => imgCell(r.image_url) }, { label: 'শিরোনাম', render: (r) => html`<b>${r.title}</b>` }, { label: 'রিভিউ', render: (r) => reviewBadge(r.review_status) }, { label: 'সক্রিয়', render: (r) => yesNo(r.is_active) }],
    extra: (r) => html`<button class="btn primary sm" data-rv="${r.id}" data-s="approved">অনুমোদন</button> <button class="btn ghost sm" data-rv="${r.id}" data-s="rejected">প্রত্যাখ্যান</button> `,
    afterDraw: (box, rows, reload) => { box.onclick = async (e) => { const b = e.target.closest('[data-rv]'); if (!b) return; const { error } = await sb.rpc('review_content', { p_table: 'banners', p_id: b.dataset.rv, p_status: b.dataset.s, p_note: null }); if (error) return toast(errMsg(error), 'err'); toast('সংরক্ষিত।'); reload(); }; },
    fields: [{ name: 'title', label: 'শিরোনাম', required: true }, { name: 'image_url', label: 'ব্যানার ছবি', type: 'image', folder: 'banners', required: true }, { name: 'link', label: 'লিঙ্ক', hint: '/courses অথবা https://…' }, { name: 'position', label: 'ক্রম', type: 'number', step: 1, default: 0 }, { name: 'is_active', label: 'সক্রিয় (অনুমোদনের পর দেখাবে)', type: 'checkbox' }] });
  const campaigns = crudPage({ title: 'নোটিফিকেশন ক্যাম্পেইন', table: 'campaigns', publishField: null, search: (r) => r.title,
    columns: [{ label: 'শিরোনাম', render: (r) => html`<b>${r.title}</b><br><span class="muted small">${r.audience === 'all' ? 'সব শিক্ষার্থী' : classLabel(r.class_level)}</span>` }, { label: 'রিভিউ', render: (r) => reviewBadge(r.review_status) }, { label: 'পাঠানো', render: (r) => r.sent_at ? html`${fmtDT(r.sent_at)}<br><span class="muted small">${bn(r.sent_count)} জন</span>` : '—' }],
    extra: (r) => r.sent_at ? '' : html`<button class="btn soft sm" data-rv="${r.id}" data-s="approved">অনুমোদন</button> <button class="btn ghost sm" data-rv="${r.id}" data-s="rejected">প্রত্যাখ্যান</button> ${r.review_status === 'approved' ? html`<button class="btn primary sm" data-send="${r.id}">${icon('arrow', 14)} পাঠান</button> ` : ''}`,
    afterDraw: (box, rows, reload) => { box.onclick = async (e) => {
      const rv = e.target.closest('[data-rv]'), sd = e.target.closest('[data-send]');
      if (rv) { const { error } = await sb.rpc('review_content', { p_table: 'campaigns', p_id: rv.dataset.rv, p_status: rv.dataset.s, p_note: null }); if (error) return toast(errMsg(error), 'err'); reload(); }
      if (sd) { if (!(await confirmBox('এই বার্তা এখনই সব নির্ধারিত শিক্ষার্থীকে পাঠাবেন? (পাঠানোর পর ফেরানো যাবে না)', { danger: false, yes: 'পাঠান' }))) return;
        const { data, error } = await sb.rpc('send_campaign', { p_campaign: sd.dataset.send }); if (error) return toast(errMsg(error), 'err'); toast(`${bn(data)} জনকে পাঠানো হয়েছে।`); reload(); } }; },
    fields: [{ name: 'title', label: 'শিরোনাম', required: true, maxlength: 120 }, { name: 'body', label: 'বার্তা', type: 'textarea', required: true }, { name: 'audience', label: 'প্রাপক', type: 'select', options: [{ v: 'all', l: 'সব শিক্ষার্থী' }, { v: 'class', l: 'নির্দিষ্ট শ্রেণি' }], default: 'all', required: true },
      { name: 'class_level', label: 'শ্রেণি (নির্দিষ্ট শ্রেণির জন্য)', type: 'select', options: classOpts, int: true }],
    validate: (p) => { if (p.audience === 'class' && !p.class_level) throw new Error('শ্রেণি নির্বাচন করুন।'); if (p.audience === 'all') p.class_level = null; } });
  tabbed(root, 'মার্কেটিং ম্যানেজমেন্ট', [
    { key: 'promo', label: 'প্রোমো কোড', render: (b) => promo({ root: b }) }, { key: 'banner', label: 'ব্যানার', render: (b) => banners({ root: b }) },
    { key: 'camp', label: 'নোটিফিকেশন ক্যাম্পেইন', render: (b) => campaigns({ root: b }) },
    { key: 'ref', label: 'রেফারেল ট্র্যাকিং', render: async (box) => {
      const rows = must(await sb.from('referrals').select('created_at, referrer:profiles!referrals_referrer_id_fkey(full_name,username), referred:profiles!referrals_referred_id_fkey(full_name,username)').order('created_at', { ascending: false }).limit(500));
      const by = {}; rows.forEach((r) => { const k = r.referrer?.full_name || '—'; by[k] = (by[k] || 0) + 1; });
      put(box, rows.length ? html`<div class="grid g-stats mb"><div class="card stat"><b>${num(rows.length)}</b><span>মোট রেফারেল</span></div><div class="card stat"><b>${num(Object.keys(by).length)}</b><span>রেফারার</span></div></div>
        <div class="table-wrap"><table><thead><tr><th>রেফারার</th><th>নতুন শিক্ষার্থী</th><th>তারিখ</th></tr></thead><tbody>${rows.map((r) => html`<tr><td>${r.referrer?.full_name} (@${r.referrer?.username})</td><td>${r.referred?.full_name}</td><td>${fmtDate(r.created_at)}</td></tr>`)}</tbody></table></div>` : html`<div class="card">${empty('এখনো কোনো রেফারেল নেই। শিক্ষার্থীরা প্রোফাইল থেকে তাদের রেফারেল লিঙ্ক শেয়ার করতে পারে।', 'users')}</div>`);
    } },
  ]);
});

// ------------------------------------------------------------------ video management
reg('videos', async (ctx) => {
  const courses = await courseOptions();
  return crudPage({
    title: 'ভিডিও ম্যানেজমেন্ট', table: 'lessons', select: '*, course:courses(title)', publishField: 'is_published', search: (r) => `${r.title} ${r.course?.title}`, modify: (q) => q.in('kind', ['video', 'live']),
    columns: [{ label: 'ভিডিও', render: (r) => html`<b>${r.title}</b><br><span class="muted small">${r.section || ''}</span>`, sort: (r) => r.title }, { label: 'কোর্স', render: (r) => r.course?.title || '—', sort: (r) => r.course?.title }, { label: 'ধরন', render: (r) => r.kind === 'live' ? 'লাইভ' : 'রেকর্ডেড' },
      { label: 'লিঙ্ক', render: (r) => safeUrl(r.video_url) ? html`<a href="${safeUrl(r.video_url)}" target="_blank" rel="noopener">${icon('video', 16)} খুলুন</a>` : '—' }, { label: 'রিভিউ', render: (r) => reviewBadge(r.review_status) }, { label: 'অবস্থা', render: (r) => pub(r.is_published) }],
    fields: [{ name: 'course_id', label: 'কোর্স', type: 'select', options: courses.map((c) => ({ v: c.id, l: c.title })), required: true }, { name: 'title', label: 'ভিডিওর শিরোনাম', required: true }, { name: 'section', label: 'ক্যাটাগরি / অধ্যায়', hint: 'যেমন: অধ্যায় ১ – সেট' },
      { name: 'kind', label: 'ধরন', type: 'select', options: [{ v: 'video', l: 'রেকর্ডেড ভিডিও' }, { v: 'live', l: 'লাইভ ক্লাস' }], default: 'video', required: true }, { name: 'video_url', label: 'ভিডিও লিঙ্ক', type: 'url', required: true, hint: 'ইউটিউব / জুম / সরাসরি mp4 লিঙ্ক' },
      { name: 'live_at', label: 'লাইভের সময়', type: 'datetime' }, { name: 'position', label: 'ক্রম', type: 'number', step: 1, default: 1 }, { name: 'is_preview', label: 'ফ্রি প্রিভিউ', type: 'checkbox' }, { name: 'is_published', label: 'প্রকাশ করুন', type: 'checkbox', default: true }],
  })(ctx);
});
