// Teacher panel additions: batches, question bank, my activity.
import { html, put, icon, $, $$, errMsg, toast, must, bn, num, fmtDT, fmtDate, classLabel, CLASS_LABELS, empty, confirmBox, openModal, formObj, safeUrl, btnBusy } from '../lib.js';
import { sb, uid, uploadFile } from '../db.js';
import { crudPage } from '../pages/admin-core.js';
import { reg } from '../admin/registry.js';
import { courseOptions, tabbed } from '../admin/helpers.js';

const classOpts = Object.entries(CLASS_LABELS).map(([v, l]) => ({ v, l }));

reg('batches', async (ctx) => {
  const courses = await courseOptions();
  return crudPage({
    title: 'ব্যাচ ব্যবস্থাপনা', table: 'batches', select: '*, course:courses(title)', order: { col: 'created_at', asc: false }, publishField: null,
    search: (r) => `${r.name} ${r.course?.title}`,
    columns: [{ label: 'ব্যাচ', render: (r) => html`<b>${r.name}</b>`, sort: (r) => r.name }, { label: 'কোর্স', render: (r) => r.course?.title || '—' }, { label: 'শুরু', render: (r) => r.starts_on ? fmtDate(r.starts_on) : '—' }],
    fields: [{ name: 'course_id', label: 'কোর্স', type: 'select', options: courses.map((c) => ({ v: c.id, l: c.title })), required: true },
      { name: 'name', label: 'ব্যাচের নাম', required: true, maxlength: 60 }, { name: 'starts_on', label: 'শুরুর তারিখ', type: 'text', hint: 'YYYY-MM-DD (ঐচ্ছিক)' }],
    validate: (p) => { if (p.starts_on && !/^\d{4}-\d{2}-\d{2}$/.test(p.starts_on)) throw new Error('তারিখ YYYY-MM-DD ফরম্যাটে দিন।'); if (!p.starts_on) p.starts_on = null; },
  })(ctx);
});

reg('qbank', async ({ root }) => {
  const [subjects, exams] = await Promise.all([sb.from('subjects').select('id,name,class_level').order('name'), sb.from('exams').select('id,title,class_level').order('created_at', { ascending: false })]);
  must(subjects); must(exams);
  let rows = [], f = { cls: '', sub: '', q: '' };
  const load = async () => { rows = must(await sb.from('question_bank').select('*').order('created_at', { ascending: false }).limit(500)); };
  await load();
  const form = (row) => openModal(html`<h3>${row ? 'প্রশ্ন সম্পাদনা' : 'নতুন প্রশ্ন'}</h3><form id="qf">
    <div class="form-grid"><div class="field"><label>শ্রেণি</label><select name="class_level">${classOpts.map((c) => html`<option value="${c.v}" ${row?.class_level == c.v ? 'selected' : ''}>${c.l}</option>`)}</select></div>
      <div class="field"><label>বিষয়</label><select name="subject_id"><option value="">—</option>${subjects.data.map((s) => html`<option value="${s.id}" ${row?.subject_id === s.id ? 'selected' : ''}>${s.name} (${classLabel(s.class_level)})</option>`)}</select></div>
      <div class="field"><label>ধরন</label><select name="kind" id="kd"><option value="mcq" ${row?.kind !== 'written' ? 'selected' : ''}>বহুনির্বাচনি</option><option value="written" ${row?.kind === 'written' ? 'selected' : ''}>সৃজনশীল / লিখিত</option></select></div>
      <div class="field"><label>নম্বর</label><input name="marks" type="number" min="0.5" step="0.5" value="${row?.marks ?? 1}"></div></div>
    <div class="field"><label>প্রশ্ন</label><textarea name="body" required>${row?.body || ''}</textarea></div>
    <div class="field"><label>উদ্দীপকের ছবি (ঐচ্ছিক)</label><input name="img_file" type="file" accept="image/*">${safeUrl(row?.image_url) ? html`<img src="${safeUrl(row.image_url)}" alt="" style="height:64px;margin-top:6px;border-radius:8px"><label class="check" style="display:flex;gap:6px;align-items:center;margin-top:4px"><input type="checkbox" name="rm_img" style="width:auto"> ছবিটি সরিয়ে দিন</label>` : ''}</div>
    <div class="field" id="ma"><label>আদর্শ উত্তর / নম্বর বিভাজন (এআই মূল্যায়নের জন্য, শিক্ষার্থীরা দেখবে না)</label><textarea name="model_answer" rows="3" placeholder="যেমন: ক) ২ নম্বর — …; খ) ২ নম্বর — …">${row?.model_answer || ''}</textarea></div>
    <div id="mc">${[0, 1, 2, 3].map((i) => html`<div class="field"><label><input type="radio" name="correct" value="${i}" ${row?.correct_index === i || (!row && i === 0) ? 'checked' : ''}> অপশন ${['ক', 'খ', 'গ', 'ঘ'][i]} (সঠিক হলে চিহ্নিত করুন)</label><input name="opt${i}" value="${row?.options?.[i] || ''}"></div>`)}</div>
    <div class="row end gap"><button type="button" class="btn ghost" data-close>বাতিল</button><button class="btn primary" type="submit">সংরক্ষণ</button></div></form>`, { onMount: (m, close) => {
    const tg = () => { $('#mc', m).hidden = $('#kd', m).value !== 'mcq'; $('#ma', m).hidden = $('#kd', m).value === 'mcq'; }; $('#kd', m).addEventListener('change', tg); tg();
    $('#qf', m).addEventListener('submit', async (e) => {
      e.preventDefault(); const v = formObj(e.target); const mcq = v.kind === 'mcq';
      const opts = [v.opt0, v.opt1, v.opt2, v.opt3].map((x) => (x || '').trim());
      if (mcq && opts.some((o) => !o)) return toast('চারটি অপশনই পূরণ করুন।', 'err');
      const p = { class_level: Number(v.class_level), subject_id: v.subject_id || null, kind: v.kind, body: v.body.trim(), marks: Number(v.marks) || 1, options: mcq ? opts : null, correct_index: mcq ? Number(v.correct) : null, model_answer: mcq ? null : ((v.model_answer || '').trim() || null) };
      const btn = $('button[type=submit]', e.target); btnBusy(btn, true, ' সংরক্ষণ হচ্ছে…');
      try {
        const file = e.target.elements.img_file?.files[0];
        if (file) p.image_url = await uploadFile('public-media', file, 'questions');
        else if (e.target.elements.rm_img?.checked) p.image_url = null;
      } catch (err) { btnBusy(btn, false); return toast(errMsg(err), 'err'); }
      const { error } = row ? await sb.from('question_bank').update(p).eq('id', row.id) : await sb.from('question_bank').insert(p);
      btnBusy(btn, false);
      if (error) return toast(errMsg(error), 'err'); toast('সংরক্ষিত।'); close(); await load(); draw();
    }); } });
  put(root, html`<div class="toolbar"><h2>প্রশ্নব্যাংক</h2><select id="fc" style="width:auto"><option value="">সব শ্রেণি</option>${classOpts.map((c) => html`<option value="${c.v}">${c.l}</option>`)}</select>
    <select id="fs" style="width:auto"><option value="">সব বিষয়</option>${subjects.data.map((s) => html`<option value="${s.id}">${s.name}</option>`)}</select>
    <div class="search">${icon('search', 18)}<input id="q" placeholder="প্রশ্ন খুঁজুন…"></div><button class="btn primary" id="new">${icon('plus', 18)} নতুন প্রশ্ন</button></div>
    <div id="tbl"></div>`);
  const draw = () => {
    const l = rows.filter((r) => (!f.cls || r.class_level == f.cls) && (!f.sub || r.subject_id === f.sub) && (!f.q || r.body.toLowerCase().includes(f.q)));
    put($('#tbl', root), l.length ? html`<div class="list">${l.map((r) => html`<div class="card pad"><div class="row between wrap"><span class="badge">${classLabel(r.class_level)} · ${r.kind === 'mcq' ? 'MCQ' : 'লিখিত'} · ${bn(r.marks)} নম্বর</span>
      <div class="row gap"><button class="btn soft sm" data-use="${r.id}">পরীক্ষায় যোগ</button><button class="btn ghost sm" data-ed="${r.id}">সম্পাদনা</button><button class="btn danger sm" data-del="${r.id}">মুছুন</button></div></div>
      <p style="white-space:pre-line"><b>${r.body}</b></p>${safeUrl(r.image_url) ? html`<img src="${safeUrl(r.image_url)}" alt="উদ্দীপক" style="max-height:120px;border-radius:8px">` : ''}${r.kind === 'mcq' ? html`<ol type="ক" class="small">${(r.options || []).map((o, i) => html`<li ${i === r.correct_index ? 'style="color:var(--ok,#1a7f37);font-weight:600"' : ''}>${o}</li>`)}</ol>` : ''}</div>`)}</div>` : html`<div class="card">${empty('প্রশ্নব্যাংক খালি। "নতুন প্রশ্ন" দিয়ে শুরু করুন।', 'help')}</div>`);
  };
  $('#new', root).addEventListener('click', () => form(null));
  $('#fc', root).addEventListener('change', (e) => { f.cls = e.target.value; draw(); }); $('#fs', root).addEventListener('change', (e) => { f.sub = e.target.value; draw(); });
  $('#q', root).addEventListener('input', (e) => { f.q = e.target.value.trim().toLowerCase(); draw(); });
  $('#tbl', root).addEventListener('click', async (e) => {
    const ed = e.target.closest('[data-ed]'), del = e.target.closest('[data-del]'), use = e.target.closest('[data-use]');
    if (ed) return form(rows.find((x) => x.id === ed.dataset.ed));
    if (del && (await confirmBox('প্রশ্নটি মুছে ফেলবেন?'))) { const { error } = await sb.from('question_bank').delete().eq('id', del.dataset.del); if (error) return toast(errMsg(error), 'err'); await load(); draw(); }
    if (use) {
      const q = rows.find((x) => x.id === use.dataset.use);
      openModal(html`<h3>পরীক্ষায় যোগ করুন</h3><div class="field"><label>পরীক্ষা</label><select id="ex">${exams.data.map((x) => html`<option value="${x.id}">${x.title} (${classLabel(x.class_level)})</option>`)}</select></div>
        <div class="row end gap"><button class="btn ghost" data-close>বাতিল</button><button class="btn primary" id="ok">যোগ করুন</button></div>`, { onMount: (m, close) => {
        $('#ok', m).addEventListener('click', async () => {
          const exam = $('#ex', m)?.value; if (!exam) return toast('কোনো পরীক্ষা নেই।', 'err');
          const { count } = await sb.from('questions').select('id', { count: 'exact', head: true }).eq('exam_id', exam);
          const { error } = await sb.from('questions').insert({ exam_id: exam, kind: q.kind, body: q.body, options: q.options, correct_index: q.correct_index, marks: q.marks, model_answer: q.model_answer || null, image_url: q.image_url || null, position: (count || 0) + 1 });
          if (error) return toast(errMsg(error), 'err'); toast('পরীক্ষায় যোগ হয়েছে।'); close(); }); } });
    }
  });
  draw();
});

reg('myactivity', async ({ root }) => {
  const [c, e, l] = await Promise.all([sb.from('courses').select('id,title,is_published,review_status').order('created_at', { ascending: false }), sb.from('exams').select('id,title,is_published,review_status').order('created_at', { ascending: false }), sb.from('lessons').select('id,title,kind,review_status,created_at,course:courses(title)').order('created_at', { ascending: false }).limit(30)]);
  must(c); must(e); must(l);
  const rb = (s) => ({ approved: ['অনুমোদিত', 'ok'], rejected: ['প্রত্যাখ্যাত', 'err'], changes_requested: ['পরিবর্তন চাওয়া', 'warn'] }[s] || ['রিভিউ বাকি', '']);
  const badge = (s) => { const [t, k] = rb(s); return html`<span class="badge ${k}">${t}</span>`; };
  put(root, html`<h2 class="page-title">আমার কার্যক্রম</h2><div class="grid g-stats mb"><div class="card stat"><b>${num(c.data.length)}</b><span>কোর্স</span></div><div class="card stat"><b>${num(e.data.length)}</b><span>পরীক্ষা</span></div><div class="card stat"><b>${num(l.data.length)}</b><span>সাম্প্রতিক পাঠ</span></div></div>
    <div class="section"><h3>রিভিউ অবস্থা</h3><div class="table-wrap"><table><thead><tr><th>ধরন</th><th>শিরোনাম</th><th>রিভিউ</th><th>অবস্থা</th></tr></thead><tbody>
    ${c.data.map((x) => html`<tr><td>কোর্স</td><td>${x.title}</td><td>${badge(x.review_status)}</td><td>${x.is_published ? 'প্রকাশিত' : 'খসড়া'}</td></tr>`)}
    ${e.data.map((x) => html`<tr><td>পরীক্ষা</td><td>${x.title}</td><td>${badge(x.review_status)}</td><td>${x.is_published ? 'প্রকাশিত' : 'খসড়া'}</td></tr>`)}
    ${l.data.map((x) => html`<tr><td>${x.kind}</td><td>${x.title} <span class="muted small">(${x.course?.title || ''})</span></td><td>${badge(x.review_status)}</td><td>${fmtDate(x.created_at)}</td></tr>`)}</tbody></table></div></div>`);
});
