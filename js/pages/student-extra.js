// Student-side additions: notifications, message box, AI tutor, doubt solving (image/class/subject), feedback, FAQ, referral.
import { html, put, icon, $, $$, errMsg, toast, must, bn, fmtDT, fmtDate, classLabel, empty, formObj, btnBusy, safeUrl } from '../lib.js';
import { sb, state, uid, logActivity, signedUrl, uploadFile } from '../db.js';
import { navigate } from '../router.js';
import { backLink, statusBadge } from '../components.js';

const sub = (title, back = '/profile') => html`${backLink(back)}<h2 class="mb">${title}</h2>`;

// ---------------------------------------------------------------- unread badge (header + profile)
let chan = null;
export async function unreadCounts() {
  const [n, m] = await Promise.all([
    sb.from('notifications').select('id', { count: 'exact', head: true }).eq('user_id', uid()).is('read_at', null),
    sb.from('inbox_messages').select('id', { count: 'exact', head: true })]);
  const reads = await sb.from('inbox_reads').select('message_id', { count: 'exact', head: true }).eq('user_id', uid());
  return { notif: n.count || 0, inbox: Math.max(0, (m.count || 0) - (reads.count || 0)) };
}
/** Keeps any element with [data-bell-badge] in sync. Safe to call on every route render. */
export async function refreshBadge() {
  if (!uid()) return;
  try {
    const c = await unreadCounts(); const total = c.notif + c.inbox;
    $$('[data-bell-badge]').forEach((el) => { el.textContent = total > 9 ? '৯+' : bn(total); el.hidden = total === 0; });
  } catch { /* offline: ignore */ }
  if (!chan && sb.channel) {
    try { chan = sb.channel('notif-' + uid()).on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'notifications', filter: `user_id=eq.${uid()}` }, (p) => { toast(p.new?.title || 'নতুন নোটিফিকেশন'); refreshBadge(); }).subscribe(); } catch { chan = null; }
  }
}
export function stopRealtime() { try { if (chan) sb.removeChannel(chan); } catch { /* ignore */ } chan = null; }

// ---------------------------------------------------------------- notifications
export async function notifications({ root }) {
  const rows = must(await sb.from('notifications').select('*').eq('user_id', uid()).order('created_at', { ascending: false }).limit(100));
  const unread = rows.filter((r) => !r.read_at).length;
  put(root, html`${sub('নোটিফিকেশন', '/home')}<div class="row gap mb"><a class="btn soft sm" href="#/inbox">${icon('mail', 16)} মেসেজ বক্স</a>${unread ? html`<button class="btn ghost sm" id="all">সব পড়া হয়েছে</button>` : ''}</div>
    ${rows.length ? html`<div class="list">${rows.map((n) => html`<${n.link ? 'a' : 'div'} class="li" ${n.link ? html`href="#${n.link}"` : ''} data-n="${n.id}" style="${n.read_at ? '' : 'border-left:4px solid #5633A5'}"><div class="ico-box">${icon('bell', 20)}</div>
      <div class="grow"><h4>${n.title}</h4>${n.body ? html`<p class="muted small">${n.body}</p>` : ''}<span class="small muted">${fmtDT(n.created_at)}</span></div></${n.link ? 'a' : 'div'}>`)}</div>` : html`<div class="card">${empty('কোনো নোটিফিকেশন নেই।', 'bell')}</div>`}`);
  $('#all', root)?.addEventListener('click', async () => { const { error } = await sb.from('notifications').update({ read_at: new Date().toISOString() }).eq('user_id', uid()).is('read_at', null); if (error) return toast(errMsg(error), 'err'); navigate('/notifications?keep=1'); refreshBadge(); });
  $('.list', root)?.addEventListener('click', async (e) => { const n = e.target.closest('[data-n]'); if (!n) return; const r = rows.find((x) => x.id === n.dataset.n); if (r && !r.read_at) { await sb.from('notifications').update({ read_at: new Date().toISOString() }).eq('id', r.id); refreshBadge(); } });
}

// ---------------------------------------------------------------- one-way message box
export async function inbox({ root }) {
  const [msgs, reads] = await Promise.all([sb.from('inbox_messages').select('*').order('created_at', { ascending: false }).limit(100), sb.from('inbox_reads').select('message_id').eq('user_id', uid())]);
  must(msgs); must(reads);
  const seen = new Set(reads.data.map((r) => r.message_id));
  put(root, html`${sub('মেসেজ বক্স', '/notifications')}<p class="muted small">এই বার্তাগুলো শিক্ষক/স্টাফ পাঠিয়েছেন। এখানে উত্তর দেওয়া যায় না — প্রশ্ন থাকলে <a href="#/profile/support">সাপোর্টে</a> লিখুন।</p>
    ${msgs.data.length ? html`<div class="list">${msgs.data.map((m) => html`<details class="card pad" data-m="${m.id}" ${seen.has(m.id) ? '' : 'open'}><summary style="cursor:pointer"><b>${m.title}</b> ${seen.has(m.id) ? '' : html`<span class="badge warn">নতুন</span>`}<br><span class="muted small">${fmtDT(m.created_at)}</span></summary>
      <p style="white-space:pre-line;margin-top:.6rem">${m.body}</p></details>`)}</div>` : html`<div class="card">${empty('কোনো বার্তা নেই।', 'mail')}</div>`}`);
  const unseen = msgs.data.filter((m) => !seen.has(m.id));
  if (unseen.length) { await sb.from('inbox_reads').upsert(unseen.map((m) => ({ user_id: uid(), message_id: m.id }))); refreshBadge(); }
}

// ---------------------------------------------------------------- AI tutor (server-side key via Edge Function)
export async function aiTutor({ root }) {
  const hist = must(await sb.from('ai_messages').select('*').eq('user_id', uid()).order('created_at', { ascending: true }).limit(60));
  put(root, html`${sub('এআই টিউটর')}<div class="card pad" id="chat" style="min-height:240px;max-height:55vh;overflow:auto"></div>
    <form id="f" class="row gap mt" style="align-items:flex-end"><textarea name="m" rows="2" required maxlength="1500" placeholder="যেমন: বীজগণিতের (a+b)² সূত্রটি বুঝিয়ে দাও…" style="flex:1"></textarea><button class="btn primary" type="submit">${icon('arrow', 18)}</button></form>
    <p class="muted small mt">এআই ভুল করতে পারে — গুরুত্বপূর্ণ বিষয় শিক্ষকের সাথে যাচাই করুন। আপনার প্রশ্ন সংরক্ষিত থাকে। <a href="#/profile/doubt">শিক্ষককে প্রশ্ন করুন</a></p>`);
  const box = $('#chat', root); let items = hist.slice();
  const draw = () => { put(box, items.length ? items.map((m) => html`<div style="margin:8px 0;display:flex;justify-content:${m.role === 'user' ? 'flex-end' : 'flex-start'}"><div style="max-width:88%;padding:10px 14px;border-radius:14px;white-space:pre-wrap;background:${m.role === 'user' ? '#5633A5' : '#F7F6FB'};color:${m.role === 'user' ? '#fff' : 'inherit'}">${m.content}</div></div>`) : html`<p class="muted center">আপনার পড়ার যেকোনো প্রশ্ন করুন।</p>`); box.scrollTop = box.scrollHeight; };
  draw();
  $('#f', root).addEventListener('submit', async (e) => {
    e.preventDefault(); const ta = e.target.m, text = ta.value.trim(); if (!text) return; const btn = $('button', e.target); btnBusy(btn, true, '');
    items.push({ role: 'user', content: text }); items.push({ role: 'assistant', content: '…' }); draw(); ta.value = '';
    try {
      const { data, error } = await sb.functions.invoke('ai-tutor', { body: { message: text, class_level: state.profile?.class_level || null } });
      if (error || data?.error) throw new Error(data?.error || 'AI_UNAVAILABLE');
      items[items.length - 1] = { role: 'assistant', content: data.reply }; logActivity('ai_tutor');
    } catch (err) {
      items.pop(); items.pop(); ta.value = text;
      toast(/AI_UNAVAILABLE|FunctionsFetch|Failed to send|not found|404/i.test(String(err.message)) ? 'এআই টিউটর এখন চালু নেই। কিছুক্ষণ পরে চেষ্টা করুন বা ডাউট সলভিংয়ে শিক্ষককে প্রশ্ন করুন।' : errMsg(err), 'err');
    }
    btnBusy(btn, false); draw();
  });
}

// ---------------------------------------------------------------- doubt solving (class, subject, image)
const STAT = { open: 'অপেক্ষমাণ', answered: 'উত্তর দেওয়া হয়েছে', closed: 'বন্ধ' };
export async function doubt({ root }) {
  const [subs, rows] = await Promise.all([sb.from('subjects').select('id,name,class_level').order('name'), sb.from('support_requests').select('*').eq('user_id', uid()).eq('kind', 'doubt').order('created_at', { ascending: false })]);
  must(subs); must(rows);
  const cl = state.profile?.class_level;
  const imgs = {}; await Promise.all(rows.data.filter((r) => r.image_path).map(async (r) => { try { imgs[r.id] = await signedUrl2(r.image_path); } catch { /* ignore */ } }));
  put(root, html`${sub('ডাউট সলভিং')}<form id="f" class="card pad" novalidate><h3>নতুন প্রশ্ন করুন</h3><p class="muted small">আটকে গেলে প্রশ্নটি লিখুন বা ছবি তুলে দিন। শিক্ষক / মডারেটর উত্তর দেবেন।</p>
    <div class="form-grid"><div class="field"><label>শ্রেণি</label><select name="class_level">${[6, 7, 8, 9, 10].map((c) => html`<option value="${c}" ${cl === c ? 'selected' : ''}>${classLabel(c)}</option>`)}</select></div>
      <div class="field"><label>বিষয়</label><select name="subject_id"><option value="">— নির্বাচন করুন —</option>${subs.data.map((s) => html`<option value="${s.id}" data-c="${s.class_level}">${s.name} (${classLabel(s.class_level)})</option>`)}</select></div></div>
    <div class="field"><label>অধ্যায় / শিরোনাম</label><input name="subject" required maxlength="120"></div>
    <div class="field"><label>আপনার প্রশ্ন</label><textarea name="message" required maxlength="3000"></textarea></div>
    <div class="field"><label>ছবি (ঐচ্ছিক, সর্বোচ্চ ৪ MB)</label><input name="img" type="file" accept="image/*" capture="environment"></div>
    <button class="btn primary" type="submit">পাঠান</button></form>
    <div class="section"><h3>আগের প্রশ্নসমূহ</h3>${rows.data.length ? html`<div class="list">${rows.data.map((r) => html`<div class="card pad"><div class="row between"><b>${r.subject}</b>${statusBadge(r.status, STAT)}</div>
      <p class="muted small">${fmtDT(r.created_at)}${r.class_level ? ' · ' + classLabel(r.class_level) : ''}</p><p style="white-space:pre-line">${r.message}</p>${imgs[r.id] ? html`<img src="${imgs[r.id]}" alt="প্রশ্নের ছবি" style="max-width:100%;border-radius:10px">` : ''}
      ${r.reply ? html`<div class="alert ok" style="white-space:pre-line"><b>উত্তর:</b> ${r.reply}</div>` : ''}</div>`)}</div>` : html`<div class="card">${empty('এখনো কিছু পাঠাননি।', 'chat')}</div>`}</div>`);
  $('#f', root).addEventListener('submit', async (e) => {
    e.preventDefault(); const fd = new FormData(e.target), v = Object.fromEntries([...fd.entries()].filter(([, x]) => typeof x === 'string')), btn = $('button[type=submit]', e.target);
    if (!v.subject.trim() || !v.message.trim()) return toast('শিরোনাম ও প্রশ্ন লিখুন।', 'err');
    const file = fd.get('img'); if (file && file.size > 4 * 1024 * 1024) return toast('ছবি ৪ MB-এর কম হতে হবে।', 'err');
    btnBusy(btn, true, ' পাঠানো হচ্ছে…');
    try {
      let image_path = null;
      if (file && file.size) { image_path = `${uid()}/${Date.now()}-${file.name.toLowerCase().replace(/[^a-z0-9._-]+/g, '-')}`; const up = await sb.storage.from('doubt-images').upload(image_path, file, { contentType: file.type }); if (up.error) throw up.error; }
      must(await sb.from('support_requests').insert({ user_id: uid(), kind: 'doubt', subject: v.subject.trim(), message: v.message.trim(), class_level: Number(v.class_level) || null, subject_id: v.subject_id || null, image_path }));
      logActivity('ask_doubt'); toast('আপনার প্রশ্ন পাঠানো হয়েছে।'); navigate('/profile/doubt?keep=1');
    } catch (err) { btnBusy(btn, false); toast(errMsg(err), 'err'); }
  });
}
async function signedUrl2(path) { const { data, error } = await sb.storage.from('doubt-images').createSignedUrl(path, 3600); if (error) throw error; return data.signedUrl; }

// ---------------------------------------------------------------- feedback & FAQ / help
export function feedback({ root }) {
  put(root, html`${sub('মতামত পাঠান')}<form id="f" class="card pad"><div class="field"><label>রেটিং</label><select name="rating">${[5, 4, 3, 2, 1].map((n) => html`<option value="${n}">${'★'.repeat(n)}</option>`)}</select></div>
    <div class="field"><label>আপনার মতামত</label><textarea name="message" required maxlength="2000"></textarea></div><button class="btn primary" type="submit">পাঠান</button></form>`);
  $('#f', root).addEventListener('submit', async (e) => { e.preventDefault(); const v = formObj(e.target), btn = $('button', e.target); if (!v.message.trim()) return toast('মতামত লিখুন।', 'err'); btnBusy(btn, true, '');
    const { error } = await sb.from('feedbacks').insert({ message: v.message.trim(), rating: Number(v.rating) }); btnBusy(btn, false); if (error) return toast(errMsg(error), 'err'); toast('ধন্যবাদ! মতামত পাঠানো হয়েছে।'); e.target.reset(); });
}
export async function faq({ root }) {
  const rows = must(await sb.from('faqs').select('*').eq('is_published', true).order('position'));
  put(root, html`${sub('FAQ ও হেল্প')}${rows.length ? html`<div class="list">${rows.map((f) => html`<details class="card pad"><summary style="cursor:pointer"><b>${f.question}</b></summary><p style="white-space:pre-line;margin-top:.6rem">${f.answer}</p></details>`)}</div>` : html`<div class="card">${empty('এখনো কোনো প্রশ্নোত্তর যোগ হয়নি।', 'help')}</div>`}
    <p class="center mt"><a class="btn soft" href="#/profile/support">সাপোর্টে লিখুন</a></p>`);
}

// ---------------------------------------------------------------- referral card (for profile page)
export function referralCard() {
  const code = state.profile?.referral_code; if (!code) return '';
  const link = `${location.origin}${location.pathname}#/register?ref=${code}`;
  return html`<div class="card pad section"><h3>বন্ধুদের আমন্ত্রণ জানান</h3><p class="muted small">আপনার রেফারেল কোড: <b>${code}</b></p><div class="row gap"><input readonly value="${link}" style="flex:1" id="rl"><button class="btn soft sm" id="rc">কপি</button></div></div>`;
}
export function wireReferral(root) {
  $('#rc', root)?.addEventListener('click', async () => { const v = $('#rl', root).value; try { await navigator.clipboard.writeText(v); toast('লিঙ্ক কপি হয়েছে।'); } catch { $('#rl', root).select(); toast('লিঙ্কটি নির্বাচিত — কপি করুন।'); } });
}

// ---------------------------------------------------------------- mobile verification (needs an SMS provider in Supabase Auth)
export function mobileCard() {
  const p = state.profile; if (!p?.mobile) return '';
  return p.mobile_verified
    ? html`<div class="card pad section"><span class="badge ok">✓ মোবাইল নম্বর যাচাইকৃত</span> <span class="muted small">${bn(p.mobile)}</span></div>`
    : html`<div class="card pad section" id="mv"><h3>মোবাইল নম্বর যাচাই করুন</h3><p class="muted small">${bn(p.mobile)} নম্বরে একটি OTP কোড পাঠানো হবে।</p><button class="btn soft sm" id="mv-send">কোড পাঠান</button><div id="mv-box"></div></div>`;
}
export function wireMobile(root) {
  const send = $('#mv-send', root); if (!send) return;
  const phone = '+88' + String(state.profile.mobile).replace(/^\+?88/, '');
  send.addEventListener('click', async () => {
    btnBusy(send, true, ' পাঠানো হচ্ছে…');
    const { error } = await sb.auth.updateUser({ phone }); btnBusy(send, false);
    if (error) return toast(/provider|sms|phone/i.test(error.message) ? 'এই মুহূর্তে SMS পরিষেবা চালু নেই।' : errMsg(error), 'err');
    put($('#mv-box', root), html`<form id="mvf" class="row gap mt"><input name="t" inputmode="numeric" maxlength="8" placeholder="OTP কোড" autocomplete="one-time-code" style="flex:1"><button class="btn primary sm" type="submit">যাচাই</button></form>`);
    $('#mvf', root).addEventListener('submit', async (e) => {
      e.preventDefault(); const t = String(e.target.t.value).replace(/[০-৯]/g, (d) => '০১২৩৪৫৬৭৮৯'.indexOf(d)).trim(); if (!t) return;
      const r = await sb.auth.verifyOtp({ phone, token: t, type: 'phone_change' });
      if (r.error) return toast('কোডটি সঠিক নয় বা মেয়াদ শেষ।', 'err');
      toast('মোবাইল নম্বর যাচাই হয়েছে।'); const { loadProfile } = await import('../db.js'); await loadProfile(); navigate('/profile?keep=1');
    });
  });
}
