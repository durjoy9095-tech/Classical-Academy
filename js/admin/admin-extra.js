// Admin / Super Admin additions: reports, activity, audit, roles, branding, health, welcome editor, helpdesk.
import { html, put, icon, $, $$, errMsg, toast, must, bn, num, fmtDT, fmtDate, classLabel, groupLabel, ROLES, CLASS_LABELS, GROUPS, empty, openModal, btnBusy, formObj, safeUrl, confirmBox } from '../lib.js';
import { sb, uid, getSetting, uploadFile } from '../db.js';
import { statusBadge } from '../components.js';
import { downloadCSV } from '../pages/admin-core.js';
import { reg } from './registry.js';
import { PERMS, EDIT_ROLES, toggleable, grantable } from '../perms.js';
import { ADMIN_NAV } from '../router.js';
import { tabbed, promptNote, modLog } from './helpers.js';

const save = async (key, value) => must(await sb.from('site_settings').upsert({ key, value, updated_at: new Date().toISOString() }));
const countBy = (arr, f) => arr.reduce((m, x) => { const k = f(x); m[k] = (m[k] || 0) + 1; return m; }, {});

// ------------------------------------------------------------------ reports & demographics
reg('reports', async ({ root }) => {
  const [p, e, a, lp, c, o] = await Promise.all([
    sb.from('profiles').select('id,class_level,group_name,created_at,status').eq('role', 'student').limit(5000),
    sb.from('enrollments').select('user_id,course_id,created_at,course:courses(title)').limit(10000),
    sb.from('exam_attempts').select('user_id,status,total_score').limit(10000),
    sb.from('lesson_progress').select('user_id').limit(20000),
    sb.from('courses').select('id,title').limit(1000), sb.from('orders').select('status,total,created_at').limit(5000)]);
  [p, e, a, lp, c].forEach(must);
  const st = p.data, admin = !o.error;
  const days = (n) => st.filter((s) => Date.now() - new Date(s.created_at) < n * 864e5).length;
  const byClass = countBy(st, (s) => s.class_level ? classLabel(s.class_level) : 'অনির্ধারিত');
  const byGroup = countBy(st.filter((s) => s.group_name), (s) => groupLabel(s.group_name));
  const byCourse = countBy(e.data, (x) => x.course?.title || '—');
  const active = new Set([...e.data.map((x) => x.user_id), ...a.data.map((x) => x.user_id), ...lp.data.map((x) => x.user_id)]).size;
  const bars = (m) => { const mx = Math.max(1, ...Object.values(m)); return Object.keys(m).length ? Object.entries(m).sort((x, y) => y[1] - x[1]).map(([k, v]) => html`<div class="row gap" style="align-items:center;margin:6px 0"><span style="width:170px" class="small">${k}</span><div style="flex:1;background:var(--soft,#F7F6FB);border-radius:6px"><div style="width:${Math.round(v / mx * 100)}%;background:#5633A5;height:14px;border-radius:6px"></div></div><b>${num(v)}</b></div>`) : html`<p class="muted">তথ্য নেই।</p>`; };
  put(root, html`<div class="toolbar"><h2>রিপোর্ট ও ডেমোগ্রাফিক্স</h2><button class="btn soft" id="exp">${icon('download', 18)} CSV</button></div>
    <div class="grid g-stats mb"><div class="card stat"><b>${num(st.length)}</b><span>মোট শিক্ষার্থী</span></div><div class="card stat"><b>${num(days(7))}</b><span>গত ৭ দিনে নিবন্ধন</span></div><div class="card stat"><b>${num(days(30))}</b><span>গত ৩০ দিনে নিবন্ধন</span></div>
      <div class="card stat"><b>${num(e.data.length)}</b><span>মোট ভর্তি</span></div><div class="card stat"><b>${num(active)}</b><span>সক্রিয় শিক্ষার্থী</span></div><div class="card stat"><b>${num(a.data.filter((x) => x.status !== 'in_progress').length)}</b><span>জমা দেওয়া পরীক্ষা</span></div>
      <div class="card stat"><b>${num(lp.data.length)}</b><span>সম্পন্ন পাঠ</span></div>${admin ? html`<div class="card stat"><b>${num(o.data.filter((x) => ['paid', 'processing', 'shipped', 'delivered'].includes(x.status)).length)}</b><span>নিশ্চিত অর্ডার</span></div>` : ''}</div>
    <div class="grid g-2"><div class="card pad"><h3>শ্রেণিভিত্তিক শিক্ষার্থী</h3>${bars(byClass)}</div><div class="card pad"><h3>বিভাগভিত্তিক (৯ম–১০ম)</h3>${bars(byGroup)}</div></div>
    <div class="card pad mt"><h3>কোর্সভিত্তিক ভর্তি</h3>${bars(byCourse)}</div>`);
  $('#exp', root).addEventListener('click', () => downloadCSV('report.csv', ['বিভাগ', 'নাম', 'সংখ্যা'], [...Object.entries(byClass).map(([k, v]) => ['শ্রেণি', k, v]), ...Object.entries(byGroup).map(([k, v]) => ['গ্রুপ', k, v]), ...Object.entries(byCourse).map(([k, v]) => ['কোর্স ভর্তি', k, v])]));
});

// ------------------------------------------------------------------ student activity log
reg('activity', async ({ root }) => {
  let rows = must(await sb.from('activity_log').select('*, student:profiles(full_name,username)').order('created_at', { ascending: false }).limit(500)), q = '';
  put(root, html`<div class="toolbar"><h2>শিক্ষার্থীর কার্যক্রম</h2><div class="search">${icon('search', 18)}<input id="q" placeholder="নাম / কাজ…"></div><button class="btn soft" id="exp">${icon('download', 18)}</button></div><div id="tbl"></div>`);
  const view = () => rows.filter((r) => !q || `${r.student?.full_name} ${r.student?.username} ${r.action}`.toLowerCase().includes(q));
  const draw = () => { const l = view(); put($('#tbl', root), l.length ? html`<div class="table-wrap"><table><thead><tr><th>সময়</th><th>শিক্ষার্থী</th><th>কাজ</th><th>বিস্তারিত</th></tr></thead><tbody>${l.map((r) => html`<tr><td>${fmtDT(r.created_at)}</td><td>${r.student?.full_name || '—'}</td><td><code>${r.action}</code></td><td class="small">${JSON.stringify(r.meta || {}).slice(0, 120)}</td></tr>`)}</tbody></table></div>` : html`<div class="card">${empty('কোনো কার্যক্রম নেই।', 'clock')}</div>`); };
  $('#q', root).addEventListener('input', (e) => { q = e.target.value.trim().toLowerCase(); draw(); });
  $('#exp', root).addEventListener('click', () => downloadCSV('activity.csv', ['সময়', 'শিক্ষার্থী', 'কাজ', 'বিস্তারিত'], view().map((r) => [r.created_at, r.student?.full_name, r.action, JSON.stringify(r.meta || {})])));
  draw();
});

// ------------------------------------------------------------------ audit log (staff actions + data changes)
reg('audit', async ({ root }) => {
  tabbed(root, 'অডিট লগ', [
    { key: 'sys', label: 'সিস্টেম পরিবর্তন', render: async (box) => {
      const rows = must(await sb.from('audit_log').select('*').order('created_at', { ascending: false }).limit(300));
      const ids = [...new Set(rows.map((r) => r.actor_id).filter(Boolean))];
      const names = ids.length ? Object.fromEntries(must(await sb.from('profiles').select('id,full_name,role').in('id', ids)).map((x) => [x.id, x])) : {};
      put(box, rows.length ? html`<div class="table-wrap"><table><thead><tr><th>সময়</th><th>কে</th><th>কাজ</th><th>টেবিল</th><th>পুরনো → নতুন</th></tr></thead><tbody>${rows.map((r) => html`<tr><td>${fmtDT(r.created_at)}</td><td>${names[r.actor_id]?.full_name || '—'}<br><span class="muted small">${ROLES[names[r.actor_id]?.role] || ''}</span></td><td>${r.action}</td><td>${r.table_name || ''}</td>
        <td class="small"><code>${JSON.stringify(r.old_data || {}).slice(0, 80)}</code> → <code>${JSON.stringify(r.new_data || {}).slice(0, 80)}</code></td></tr>`)}</tbody></table></div>` : html`<div class="card">${empty('কোনো অডিট রেকর্ড নেই।', 'shield')}</div>`);
    } },
    { key: 'mod', label: 'স্টাফ কার্যক্রম', render: async (box) => {
      const rows = must(await sb.from('moderation_actions').select('*, actor:profiles(full_name,role)').order('created_at', { ascending: false }).limit(300));
      put(box, rows.length ? html`<div class="table-wrap"><table><thead><tr><th>সময়</th><th>স্টাফ</th><th>কাজ</th><th>লক্ষ্য</th><th>মন্তব্য</th></tr></thead><tbody>${rows.map((r) => html`<tr><td>${fmtDT(r.created_at)}</td><td>${r.actor?.full_name || '—'}<br><span class="muted small">${ROLES[r.actor?.role] || ''}</span></td><td><code>${r.action}</code></td><td>${r.target_type || ''}</td><td class="small">${r.note || ''}</td></tr>`)}</tbody></table></div>` : html`<div class="card">${empty('কোনো রেকর্ড নেই।', 'shield')}</div>`);
    } },
  ]);
});

// ------------------------------------------------------------------ roles & permissions (Super Admin can switch)
// Locked cells (no switch) are rules enforced only by the database. Switches can turn OFF what a role normally has.
const FIXED = { role_change: [1, 0, 0, 0, 0], user_suspend: [1, 1, 0, 0, 0], system: [1, 0, 0, 0, 0] };
reg('roles', async ({ root }) => {
  const cnt = must(await sb.from('profiles').select('role').limit(20000));
  const by = countBy(cnt, (x) => x.role);
  const rp = await sb.from('role_permissions').select('perm,role,allowed');
  const installed = !rp.error;
  const saved = {}; (rp.data || []).forEach((r) => { saved[r.role + ':' + r.perm] = r.allowed; });
  const nav = ADMIN_NAV;
  // does a switch for this role actually reach a page the role can open?
  const reaches = (perm, r) => perm.pages.some((pg) => { const n = nav.find((x) => x.to === '/admin/' + pg); return n && n.roles.includes(r); });
  const mark = (v) => v ? html`<span class="badge ok">✓</span>` : html`<span class="muted">—</span>`;
  const cell = (perm, r, i) => {
    const on = perm.def[i] === 1;
    if (installed && grantable(perm, r) && saved[r + ':' + perm.k] !== undefined) {
      const g = saved[r + ':' + perm.k] === true;
      return html`<td><label class="switch" title="${g ? 'বাড়তি অনুমতি চালু — বন্ধ করতে চাপুন' : 'এই ভূমিকার নেই — চালু করে অনুমতি দিন'}"><input type="checkbox" data-p="${perm.k}" data-r="${r}" ${g ? 'checked' : ''}><i></i></label></td>`;
    }
    if (!installed || !on || !toggleable(perm, r) || !reaches(perm, r)) return html`<td>${mark(on)}${on ? html` <span class="muted small" title="ডেটাবেস নিয়মে নির্ধারিত — এখান থেকে বন্ধ করা যায় না">🔒</span>` : ''}</td>`;
    const v = saved[r + ':' + perm.k] !== false;
    return html`<td><label class="switch" title="${v ? 'চালু — বন্ধ করতে চাপুন' : 'বন্ধ — চালু করতে চাপুন'}"><input type="checkbox" data-p="${perm.k}" data-r="${r}" ${v ? 'checked' : ''}><i></i></label></td>`;
  };
  const rows = PERMS.map((perm) => {
    const fx = FIXED[perm.k];
    return html`<tr><td>${perm.label}</td><td>${mark(1)}</td>
      ${EDIT_ROLES.map((r, i) => fx ? html`<td>${mark(fx[i + 1])}${fx[i + 1] ? html` <span class="muted small">🔒</span>` : ''}</td>` : cell(perm, r, i))}<td>${mark(0)}</td></tr>`;
  });
  put(root, html`<h2 class="page-title">ভূমিকা ও অনুমতি</h2>
    <div class="grid g-stats mb">${['super_admin', 'admin', 'moderator', 'teacher', 'student'].map((r) => html`<div class="card stat"><b>${num(by[r] || 0)}</b><span>${ROLES[r]}</span></div>`)}</div>
    ${installed ? '' : html`<div class="alert err mb">অনুমতি পরিবর্তনের সুবিধা এখনো চালু হয়নি। Supabase SQL Editor-এ <b>migration_004_permissions.sql</b> চালান, তারপর পেজ রিফ্রেশ করুন।</div>`}
    <div class="row between wrap mb"><span class="muted small">সুইচ চালু = ঐ ভূমিকা সংশ্লিষ্ট পেজ খুলতে পারবে। বন্ধ করলে মেনুতে আর দেখা যাবে না এবং লিংকে ঢুকলেও আটকে যাবে।</span>
      ${installed ? html`<button class="btn soft sm" id="reset" type="button">সব ডিফল্টে ফিরুন</button>` : ''}</div>
    <div class="table-wrap"><table><thead><tr><th>অনুমতি</th><th>সুপার অ্যাডমিন</th><th>অ্যাডমিন</th><th>মডারেটর</th><th>শিক্ষক</th><th>শিক্ষার্থী</th></tr></thead><tbody>${rows}</tbody></table></div>
    <div class="alert info mt"><b>সুইচ ও লক:</b> যেসব ঘরে সুইচ আছে সেখানে চালু/বন্ধ করা যায়। যে ঘর ফাঁকা (—) ছিল সেখানে সুইচ চালু করলে ঐ ভূমিকাকে <b>বাড়তি অনুমতি</b> দেওয়া হয় (ডেটাবেসেও কার্যকর হয়)। <b>🔒 লক করা ঘর</b> ডেটাবেসের নিরাপত্তা নিয়মে নির্ধারিত। ভূমিকা পরিবর্তন, ব্যবহারকারী সাসপেন্ড, ব্র্যান্ডিং/সিস্টেম আর অন্যের কোর্স সম্পাদনা নিরাপত্তার জন্য কাউকে দেওয়া যায় না। সুপার অ্যাডমিন সবসময় সবকিছু পান। প্রতিটি পরিবর্তন অডিট লগে জমা হয়।</div>`);
  $$('input[data-p]', root).forEach((cb) => cb.addEventListener('change', async () => {
    cb.disabled = true;
    const { error } = await sb.rpc('set_role_permission', { p_perm: cb.dataset.p, p_role: cb.dataset.r, p_allowed: cb.checked });
    cb.disabled = false;
    if (error) { cb.checked = !cb.checked; return toast(errMsg(error), 'err'); }
    toast(cb.checked ? 'চালু করা হয়েছে।' : 'বন্ধ করা হয়েছে।');
  }));
  $('#reset', root)?.addEventListener('click', async () => {
    if (!(await confirmBox('সব অনুমতি ডিফল্টে ফিরিয়ে দেবেন?'))) return;
    const { error } = await sb.rpc('reset_role_permissions');
    if (error) return toast(errMsg(error), 'err');
    toast('ডিফল্টে ফেরানো হয়েছে।'); location.reload();
  });
});

// ------------------------------------------------------------------ branding
reg('branding', async ({ root }) => {
  const b = await getSetting('branding');
  put(root, html`<h2 class="page-title">ব্র্যান্ডিং</h2><form id="f" class="card pad"><div class="form-grid">
    <div class="field"><label>সাইটের নাম</label><input name="site_name" value="${b.site_name || 'Classical Academy'}" maxlength="60" required></div>
    <div class="field"><label>ট্যাগলাইন</label><input name="tagline" value="${b.tagline || ''}" maxlength="120" placeholder="যেমন: শিখি, জানি, এগিয়ে যাই"></div>
    <div class="field"><label>ট্যাগলাইন কোথায় দেখাবে</label>
      <label class="check"><input type="checkbox" name="tag_home" ${b.tag_home !== false ? 'checked' : ''}> হোম পেজের ওপরে</label>
      <label class="check"><input type="checkbox" name="tag_auth" ${b.tag_auth !== false ? 'checked' : ''}> লগইন / রেজিস্ট্রেশন পেজে</label>
      <label class="check"><input type="checkbox" name="tag_footer" ${b.tag_footer !== false ? 'checked' : ''}> ফুটারে</label>
      <label class="check"><input type="checkbox" name="tag_title" ${b.tag_title !== false ? 'checked' : ''}> ব্রাউজার ট্যাবের নামে</label></div>
    <div class="field"><label>প্রধান রং</label><input name="primary" type="color" value="${b.primary || '#5633A5'}"></div>
    <div class="field"><label>গাঢ় রং</label><input name="dark" type="color" value="${b.dark || '#291858'}"></div>
    <div class="field"><label>লোগো (ছবি)</label><input name="logo_file" type="file" accept="image/*">${safeUrl(b.logo_url) ? html`<img src="${safeUrl(b.logo_url)}" alt="" style="height:48px;margin-top:8px">` : ''}</div>
    <div class="field"><label>ফেভিকন</label><input name="fav_file" type="file" accept="image/*"></div></div>
    <button class="btn primary" type="submit">সংরক্ষণ</button></form><p class="muted mt">পরিবর্তন পরবর্তী পেজ লোডে সবার জন্য প্রযোজ্য হবে।</p>`);
  $('#f', root).addEventListener('submit', async (e) => {
    e.preventDefault(); const btn = $('button[type=submit]', e.target); btnBusy(btn, true, ' সংরক্ষণ হচ্ছে…');
    try {
      const fd = new FormData(e.target); const v = Object.fromEntries([...fd.entries()].filter(([, x]) => typeof x === 'string'));
      const next = { ...b, site_name: v.site_name.trim(), tagline: v.tagline.trim(), tag_home: fd.has('tag_home'), tag_auth: fd.has('tag_auth'), tag_footer: fd.has('tag_footer'), tag_title: fd.has('tag_title'), primary: v.primary, dark: v.dark };
      const lf = fd.get('logo_file'), ff = fd.get('fav_file');
      if (lf && lf.size) next.logo_url = await uploadFile('public-media', lf, 'branding');
      if (ff && ff.size) next.favicon_url = await uploadFile('public-media', ff, 'branding');
      await save('branding', next); toast('ব্র্যান্ডিং সংরক্ষিত হয়েছে।');
    } catch (err) { toast(errMsg(err), 'err'); } btnBusy(btn, false);
  });
});

// ------------------------------------------------------------------ system health
reg('health', async ({ root }) => {
  const tables = ['profiles', 'courses', 'lessons', 'exams', 'enrollments', 'orders', 'support_requests', 'notifications', 'audit_log', 'content_reports'];
  put(root, html`<h2 class="page-title">সিস্টেম হেলথ</h2><div id="out" class="card pad">যাচাই চলছে…</div>`);
  const t0 = performance.now();
  const res = await Promise.all(tables.map(async (t) => { const s = performance.now(); const r = await sb.from(t).select('id', { count: 'exact', head: true }); return { t, n: r.count, ok: !r.error, ms: Math.round(performance.now() - s), err: r.error?.message }; }));
  const sess = await sb.auth.getSession(); const st = await sb.storage.listBuckets?.().catch(() => null);
  put($('#out', root), html`<p>ডেটাবেস প্রতিক্রিয়া: <b>${bn(Math.round(performance.now() - t0))} ms</b> · সেশন: ${sess.data?.session ? html`<span class="badge ok">সক্রিয়</span>` : html`<span class="badge err">নেই</span>`} · ব্রাউজার: ${navigator.onLine ? 'অনলাইন' : 'অফলাইন'}</p>
    <div class="table-wrap"><table><thead><tr><th>টেবিল</th><th>রেকর্ড</th><th>অবস্থা</th><th>সময়</th></tr></thead><tbody>${res.map((r) => html`<tr><td><code>${r.t}</code></td><td>${r.ok ? num(r.n ?? 0) : '—'}</td><td>${r.ok ? html`<span class="badge ok">ঠিক আছে</span>` : html`<span class="badge err" title="${r.err}">সমস্যা</span>`}</td><td>${bn(r.ms)} ms</td></tr>`)}</tbody></table></div>
    <p class="muted small mt">সমস্যা দেখালে নিশ্চিত করুন schema.sql ও migration_002_platform.sql চালানো হয়েছে এবং আপনার ভূমিকার অনুমতি আছে।</p>`);
});

// ------------------------------------------------------------------ welcome page editor (draft / preview / publish)
reg('welcome', async ({ root }) => {
  const live = await getSetting('welcome'); const dr = await getSetting('welcome_draft');
  let w = Object.keys(dr).length ? dr : live; const hasDraft = Object.keys(dr).length > 0;
  const SIDES = { left: 'বাম থেকে', right: 'ডান থেকে', top: 'উপর থেকে', bottom: 'নিচ থেকে' };
  let teachers = (w.hero_teachers || []).map((x) => ({ ...x }));
  put(root, html`<h2 class="page-title">ওয়েলকাম পেজ এডিটর</h2>${hasDraft ? html`<div class="alert info">খসড়া সংরক্ষিত আছে — "প্রকাশ" না করা পর্যন্ত দর্শক পুরনো সংস্করণ দেখবে।</div>` : ''}
    <form id="f" class="card pad"><div class="form-grid">
      <div class="field" style="grid-column:1/-1"><label>প্রধান শিরোনাম</label><input name="hero_title" value="${w.hero_title || ''}" maxlength="120"></div>
      <div class="field" style="grid-column:1/-1"><label>উপশিরোনাম</label><input name="hero_subtitle" value="${w.hero_subtitle || ''}" maxlength="240"></div>
      <div class="field" style="grid-column:1/-1"><label>পরিচিতি</label><textarea name="intro" rows="3">${w.intro || ''}</textarea></div>
      <div class="field"><label>প্রধান বাটনের লেখা</label><input name="cta_text" value="${w.cta_text || ''}" maxlength="40" placeholder="বিনামূল্যে শুরু করুন"></div>
      <div class="field"><label>ইউটিউব চ্যানেল লিঙ্ক</label><input name="youtube_channel_url" type="url" value="${w.youtube_channel_url || ''}"></div>
      <div class="field" style="grid-column:1/-1"><label>ইউটিউব ভিডিও লিঙ্ক (প্রতি লাইনে একটি)</label><textarea name="video_urls" rows="3">${(w.video_urls || []).join('\n')}</textarea></div>
      <div class="field"><label>যোগাযোগের ফোন</label><input name="contact_phone" value="${w.contact_phone || ''}"></div>
      <div class="field"><label>যোগাযোগের ইমেইল</label><input name="contact_email" type="email" value="${w.contact_email || ''}"></div>
      <div class="field"><label>ঠিকানা</label><input name="contact_address" value="${w.contact_address || ''}"></div>
      <div class="field"><label>সাপোর্টের সময়</label><input name="support_hours" value="${w.support_hours || ''}"></div></div>
      <h3 class="mt">হিরো সেকশনে শিক্ষকদের ছবি (অ্যানিমেশনসহ)</h3><p class="muted small">প্রতিটি ছবি নির্বাচিত দিক থেকে স্লাইড করে ঢুকবে। সর্বোচ্চ ৪টি।</p><div id="tl"></div>
      <button type="button" class="btn soft" id="addt">${icon('plus', 16)} শিক্ষক যোগ করুন</button>
      <div class="row gap wrap mt"><button class="btn ghost" type="submit" data-act="draft">খসড়া সংরক্ষণ</button><button class="btn soft" type="button" id="prev">${icon('eye', 16)} প্রিভিউ</button><button class="btn primary" type="button" id="pub">প্রকাশ করুন</button>${hasDraft ? html`<button class="btn danger" type="button" id="disc">খসড়া বাতিল</button>` : ''}</div></form>`);
  const drawT = () => put($('#tl', root), teachers.map((t, i) => html`<div class="card pad" style="margin:8px 0"><div class="form-grid"><div class="field"><label>নাম</label><input data-k="name" data-i="${i}" value="${t.name || ''}" maxlength="60"></div>
    <div class="field"><label>পদবি / বিষয়</label><input data-k="title" data-i="${i}" value="${t.title || ''}" maxlength="80"></div>
    <div class="field"><label>অ্যানিমেশন দিক</label><select data-k="side" data-i="${i}">${Object.entries(SIDES).map(([k, v]) => html`<option value="${k}" ${t.side === k ? 'selected' : ''}>${v}</option>`)}</select></div>
    <div class="field"><label>ছবি</label><input type="file" accept="image/*" data-up="${i}">${safeUrl(t.image_url) ? html`<img src="${safeUrl(t.image_url)}" alt="" style="height:56px;margin-top:6px;border-radius:8px">` : ''}</div></div><button type="button" class="btn danger sm" data-rm="${i}">সরান</button></div>`));
  drawT();
  $('#tl', root).addEventListener('input', (e) => { const i = e.target.dataset.i; if (i != null && e.target.dataset.k) teachers[i][e.target.dataset.k] = e.target.value; });
  $('#tl', root).addEventListener('change', async (e) => {
    if (e.target.dataset.up == null || !e.target.files[0]) return; const i = Number(e.target.dataset.up);
    try { teachers[i].image_url = await uploadFile('public-media', e.target.files[0], 'welcome'); drawT(); toast('ছবি আপলোড হয়েছে।'); } catch (er) { toast(errMsg(er), 'err'); } });
  $('#tl', root).addEventListener('click', (e) => { const r = e.target.closest('[data-rm]'); if (r) { teachers.splice(Number(r.dataset.rm), 1); drawT(); } });
  $('#addt', root).addEventListener('click', () => { if (teachers.length >= 4) return toast('সর্বোচ্চ ৪ জন।', 'err'); teachers.push({ name: '', title: '', side: ['left', 'right', 'top', 'bottom'][teachers.length % 4], image_url: '' }); drawT(); });
  const collect = () => { const v = formObj($('#f', root)); return { ...w, ...v, video_urls: v.video_urls.split('\n').map((s) => s.trim()).filter(Boolean), hero_teachers: teachers.filter((t) => t.name || t.image_url) }; };
  const busy = async (fn) => { try { await fn(); } catch (er) { toast(errMsg(er), 'err'); } };
  $('#f', root).addEventListener('submit', (e) => { e.preventDefault(); busy(async () => { await save('welcome_draft', collect()); toast('খসড়া সংরক্ষিত।'); }); });
  $('#prev', root).addEventListener('click', () => busy(async () => { await save('welcome_draft', collect()); window.open('#/?preview=1', '_blank'); }));
  $('#pub', root).addEventListener('click', () => busy(async () => { if (!(await confirmBox('এটি এখনই ওয়েলকাম পেজে প্রকাশ করবেন?', { danger: false, yes: 'প্রকাশ' }))) return; const d = collect(); await save('welcome', d); await save('welcome_draft', {}); toast('প্রকাশিত হয়েছে।'); }));
  $('#disc', root)?.addEventListener('click', () => busy(async () => { await save('welcome_draft', {}); toast('খসড়া বাতিল।'); location.reload(); }));
});

// ------------------------------------------------------------------ helpdesk (priority, assignment, escalation)
const PRI = { low: 'কম', normal: 'সাধারণ', high: 'জরুরি' };
reg('support', async ({ root }) => {
  const staff = must(await sb.from('profiles').select('id,full_name,role').in('role', ['moderator', 'admin', 'super_admin', 'teacher']).limit(200));
  let kind = '', st = 'open', pr = '', mine = false, rows = [];
  const load = async () => { rows = must(await sb.from('support_requests').select('*, student:profiles!support_requests_user_id_fkey(full_name,username,class_level)').order('created_at', { ascending: false }).limit(300)); };
  await load();
  put(root, html`<div class="toolbar"><h2>হেল্পডেস্ক</h2><select id="k" style="width:auto"><option value="">সব ধরন</option><option value="support">সাপোর্ট</option><option value="doubt">ডাউট</option></select>
    <select id="s" style="width:auto"><option value="open">অপেক্ষমাণ</option><option value="answered">উত্তর দেওয়া</option><option value="closed">বন্ধ</option><option value="">সব</option></select>
    <select id="p" style="width:auto"><option value="">সব অগ্রাধিকার</option>${Object.entries(PRI).map(([k, v]) => html`<option value="${k}">${v}</option>`)}</select><label class="row gap small"><input type="checkbox" id="m"> আমার টিকেট</label></div><div id="tbl"></div>`);
  const upd = async (id, patch) => { const { error } = await sb.from('support_requests').update({ ...patch, updated_at: new Date().toISOString() }).eq('id', id); if (error) return toast(errMsg(error), 'err'); await modLog('ticket_update', 'support', id, Object.keys(patch).join(',')); await load(); draw(); };
  const draw = () => {
    const l = rows.filter((r) => (!kind || r.kind === kind) && (!st || r.status === st) && (!pr || r.priority === pr) && (!mine || r.assigned_to === uid()));
    put($('#tbl', root), l.length ? html`<div class="list">${l.map((r) => html`<div class="card pad"><div class="row between wrap"><div><b>${r.subject}</b> <span class="badge">${r.kind === 'doubt' ? 'ডাউট' : 'সাপোর্ট'}</span> <span class="badge ${r.priority === 'high' ? 'err' : r.priority === 'low' ? '' : 'warn'}">${PRI[r.priority] || 'সাধারণ'}</span> ${r.escalated ? html`<span class="badge err">এস্কেলেটেড</span>` : ''}</div>${statusBadge(r.status, { open: 'অপেক্ষমাণ', answered: 'উত্তর দেওয়া', closed: 'বন্ধ' })}</div>
      <p class="muted small">${r.student?.full_name} (@${r.student?.username}) · ${r.student?.class_level ? classLabel(r.student.class_level) : ''} · ${fmtDT(r.created_at)}</p><p style="white-space:pre-line">${r.message}</p>
      ${r.reply ? html`<div class="alert ok" style="white-space:pre-line"><b>উত্তর:</b> ${r.reply}</div>` : ''}
      <div class="row gap wrap" style="align-items:center"><button class="btn primary sm" data-reply="${r.id}">${r.reply ? 'উত্তর সম্পাদনা' : 'উত্তর দিন'}</button>
        <select data-pr="${r.id}" style="width:auto">${Object.entries(PRI).map(([k, v]) => html`<option value="${k}" ${(r.priority || 'normal') === k ? 'selected' : ''}>${v}</option>`)}</select>
        <select data-as="${r.id}" style="width:auto"><option value="">অ্যাসাইন নেই</option>${staff.map((s) => html`<option value="${s.id}" ${r.assigned_to === s.id ? 'selected' : ''}>${s.full_name} (${ROLES[s.role]})</option>`)}</select>
        ${!r.escalated ? html`<button class="btn soft sm" data-esc="${r.id}">এস্কেলেট</button>` : ''}${r.status !== 'closed' ? html`<button class="btn ghost sm" data-close-t="${r.id}">বন্ধ করুন</button>` : ''}</div></div>`)}</div>` : html`<div class="card">${empty('কোনো টিকেট নেই।', 'chat')}</div>`);
  };
  const on = (id, ev, fn) => $(id, root).addEventListener(ev, fn);
  on('#k', 'change', (e) => { kind = e.target.value; draw(); }); on('#s', 'change', (e) => { st = e.target.value; draw(); }); on('#p', 'change', (e) => { pr = e.target.value; draw(); }); on('#m', 'change', (e) => { mine = e.target.checked; draw(); });
  $('#tbl', root).addEventListener('change', (e) => { const p = e.target.closest('[data-pr]'), a = e.target.closest('[data-as]'); if (p) upd(p.dataset.pr, { priority: p.value }); if (a) upd(a.dataset.as, { assigned_to: a.value || null }); });
  $('#tbl', root).addEventListener('click', async (e) => {
    const rp = e.target.closest('[data-reply]'), es = e.target.closest('[data-esc]'), cl = e.target.closest('[data-close-t]');
    if (es) upd(es.dataset.esc, { escalated: true, priority: 'high' }); if (cl) upd(cl.dataset.closeT, { status: 'closed' });
    if (rp) { const r = rows.find((x) => x.id === rp.dataset.reply);
      openModal(html`<h3>উত্তর দিন</h3><p class="muted" style="white-space:pre-line">${r.message}</p><form id="rf"><div class="field"><textarea name="reply" required maxlength="4000">${r.reply || ''}</textarea></div><div class="row end gap"><button type="button" class="btn ghost" data-close>বাতিল</button><button class="btn primary" type="submit">পাঠান</button></div></form>`, { onMount: (m, close) => {
        $('#rf', m).addEventListener('submit', async (ev) => { ev.preventDefault(); const reply = ev.target.reply.value.trim(); if (!reply) return; close(); await upd(r.id, { reply, status: 'answered', replied_by: uid() }); toast('উত্তর পাঠানো হয়েছে।'); }); } }); }
  });
  draw();
});
