// Live class room: YouTube Live video (left) + live chat (right). Starts by itself at the scheduled time.
// Teacher: gets a notification at class time → opens this page → pastes the YouTube live link → students' video starts.
import { html, put, icon, $, $$, errMsg, toast, must, fmtDT, bn, safeUrl, ytEmbed, btnBusy, confirmBox, openModal } from '../lib.js';
import { sb, uid, uploadFile, state } from '../db.js';
import { openReader, readFromStorage } from '../reader.js';
import { backLink } from '../components.js';
import { mountPlayer } from '../liveplayer.js';
import { BUDDIES, BUDDY_KEYS, buddySvg, buddyAvatar, levelOf, levelProgress } from '../buddy.js';

const clock = (ms) => { const s = Math.max(0, Math.floor(ms / 1000)), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60;
  const p = (n) => String(n).padStart(2, '0'); return bn(h ? `${p(h)}:${p(m)}:${p(x)}` : `${p(m)}:${p(x)}`); };
const hhmm = (d) => new Date(d).toLocaleTimeString('bn-BD', { hour: '2-digit', minute: '2-digit' });

export async function liveRoom({ root, params, stale }) {
  const id = params.id;
  let me;
  try { me = must(await sb.rpc('live_enter', { p_lesson: id })); }
  catch (err) { return put(root, html`${backLink('/courses')}<div class="card pad center"><p class="muted">${errMsg(err)}</p></div>`); }
  const getLesson = async () => must(await sb.from('lessons').select('*, course:courses(id,title,teacher_id)').eq('id', id).eq('kind', 'live').maybeSingle());
  let l = await getLesson();
  if (!l) return put(root, html`${backLink('/courses')}<div class="card pad center"><p class="muted">লাইভ ক্লাস পাওয়া যায়নি।</p></div>`);
  const host = !!me.host;
  const timers = []; let ch = null, rtOk = false, online = 0, msgs = [], reported = false, synced = false, tickN = 0;
  const cleanup = () => { player?.destroy(); player = null; timers.forEach(clearInterval); timers.length = 0; try { if (ch) sb.removeChannel(ch); } catch { /* ignore */ } ch = null; };
  const every = (fn, ms) => timers.push(setInterval(() => { if (stale() || !$('#vbox')) return cleanup(); fn(); }, ms));
  const effState = () => (l.live_state === 'scheduled' && l.live_at && new Date(l.live_at) <= Date.now() ? 'live' : l.live_state);
  const keyOf = () => [effState(), l.video_url, l.recording_url, l.file_path].join('|');
  let shown = '', player = null;
  const me2 = state.profile || {};
  const markText = `${me2.full_name || ''} · ${me2.email || me2.mobile || me2.username || ''}`.replace(/^ · | · $/g, '').trim() || 'Classical Academy';

  put(root, html`
    ${backLink(host ? `/admin/lessons/${l.course_id}` : `/course/${l.course_id}`, 'কোর্সে ফিরুন')}
    <div id="banner"></div>
    <div class="row between wrap gap mb"><div><h2 style="margin:0">${l.title}</h2><p class="muted small" style="margin:.2rem 0 0">${l.course?.title || ''} · ${l.live_at ? fmtDT(l.live_at) : 'সময় শীঘ্রই জানানো হবে'}</p></div></div>
    <div class="lv-grid">
      <div class="lv-main"><div id="vbox"></div><div id="vtools"></div><div id="tcard"></div><div id="slide"></div><div id="host"></div></div>
      <aside class="card lv-chat"><div class="lv-chat-head"><div><b>লাইভ চ্যাট</b> <span class="lv-chip" id="chip"></span><div class="small muted" id="cstat"></div></div></div>
        <div id="buddy"></div><div id="pinbar"></div>
        <div class="lv-msgs" id="msgs"></div>
        <div id="sug" class="lv-sug" hidden></div><div id="rbar"></div>
        <form class="lv-send" id="cf"><input class="input" id="ci" maxlength="500" autocomplete="off" placeholder="আপনার প্রশ্ন বা মেসেজ লিখুন…"><button class="btn primary sm">পাঠান</button></form>
      </aside>
    </div>`);

  // ---------------------------------------------------------------- video + banner + host panel
  function drawVideo() {
    const st = effState(), stream = ytEmbed(l.video_url), rec = ytEmbed(l.recording_url), recUrl = safeUrl(l.recording_url), streamUrl = safeUrl(l.video_url);
    let inner;
    let playSrc = null, playLive = false;
    if (st === 'ended') inner = rec ? (playSrc = rec, '')
      : html`<div class="lv-ph">${icon('video', 40)}<b>ক্লাস শেষ হয়েছে</b>${recUrl ? html`<a class="btn primary sm" target="_blank" rel="noopener" href="${recUrl}">রেকর্ডিং দেখুন</a>` : html`<span class="small">রেকর্ডিং যোগ হলে এখানে দেখা যাবে।</span>`}</div>`;
    else if (st === 'live') inner = stream ? (playSrc = stream, playLive = true, '')
      : html`<div class="lv-ph">${icon('live', 40)}<b>${host ? 'আপনার ক্লাসের সময় হয়েছে' : 'শিক্ষক শীঘ্রই লাইভ শুরু করবেন'}</b><span class="small">${host ? 'নিচে ইউটিউব লাইভের লিংক বসান।' : 'পেজটি খোলা রাখুন — শুরু হলেই এখানে ভিডিও চালু হবে।'}</span>${streamUrl && !stream ? html`<a class="btn soft sm" target="_blank" rel="noopener" href="${streamUrl}">লিংক খুলুন</a>` : ''}</div>`;
    else inner = html`<div class="lv-ph">${icon('live', 40)}<b>ক্লাস শুরু হলে এখানে ভিডিও চালু হবে</b><span class="small">শুরু হতে বাকি: <b id="cd">${l.live_at ? clock(new Date(l.live_at) - Date.now()) : '—'}</b></span></div>`;
    player?.destroy(); player = null;
    put($('#vbox'), html`<div class="lv-video" id="lvv">${inner}</div>`);
    if (playSrc) player = mountPlayer($('#lvv'), { src: playSrc, title: l.title, mark: markText, live: playLive, iframeId: playLive ? 'yt' : 'rec' });
    put($('#banner'), st === 'ended' ? html`<div class="lv-banner">${icon('check', 18)} এই লাইভ ক্লাস শেষ হয়েছে</div>` : '');
    put($('#vtools'), !host && st === 'live' ? html`<div class="row end mt"><button class="btn soft sm lv-rep" id="rep" ${reported ? 'disabled' : ''}>⚠ ভিডিও চালাতে সমস্যা? রিপোর্ট করুন</button></div>` : '');
    $('#rep')?.addEventListener('click', async (e) => {
      e.currentTarget.disabled = true; reported = true;
      const { error } = await sb.from('content_reports').insert({ kind: 'error', target_type: 'lesson', target_id: id, target_label: l.title, reason: 'লাইভ ক্লাসের ভিডিও চালাতে সমস্যা' });
      error ? toast(errMsg(error), 'err') : toast('রিপোর্ট পাঠানো হয়েছে, দেখা হচ্ছে।');
    });
    drawChatState();
  }
  // the class teacher (the lesson's own teacher, else the course's teacher)
  async function drawTeacher() {
    const tid = l.live_teacher || l.course?.teacher_id; const box = $('#tcard'); if (!box) return;
    if (!tid) return put(box, '');
    const { data: t } = await sb.from('teachers').select('full_name,avatar_url,subject,qualification,experience').eq('id', tid).maybeSingle();
    if (!t) return put(box, '');
    const line = [t.qualification, t.experience].filter(Boolean).join(' · ');
    put(box, html`<div class="card pad mt lv-teacher">${t.avatar_url ? html`<img class="lv-tav" src="${t.avatar_url}" alt="${t.full_name}" loading="lazy">` : html`<span class="lv-tav ph">${(t.full_name || '?').slice(0, 1)}</span>`}
      <div><div class="small muted lv-kicker">শিক্ষক</div><b class="lv-tname">${t.full_name}</b>${t.subject ? html`<div class="small">${t.subject}</div>` : ''}${line ? html`<div class="small muted">${line}</div>` : ''}</div></div>`);
  }
  // class slide: the teacher uploads a PDF here; everyone in the class can read it next to the video (in-app reader — watermarked, no download)
  function drawSlide() {
    const has = !!l.file_path;
    put($('#slide'), html`${has || host ? html`<div class="card pad mt"><div class="row between wrap gap"><div><b>📑 ক্লাস স্লাইড</b><div class="small muted">${has ? 'ক্লাসের পাশাপাশি স্লাইড দেখুন — যেকোনো সময় আবার খুলতে পারবেন।' : 'এখনো স্লাইড দেওয়া হয়নি।'}</div></div>
        ${has ? html`<button class="btn primary sm" id="slideopen">স্লাইড দেখুন</button>` : ''}</div>
      ${host ? html`<form id="slidef" class="row gap wrap mt"><input class="input grow" id="slidefile" type="file" accept=".pdf,application/pdf"><button class="btn soft sm" id="slideup">${has ? 'স্লাইড বদলান' : 'স্লাইড আপলোড করুন'}</button>${has ? html`<button type="button" class="btn ghost sm" id="slidedel">সরিয়ে দিন</button>` : ''}</form>
        <p class="small muted" style="margin:.4rem 0 0">শুধু পিডিএফ। পাওয়ারপয়েন্ট হলে "Save as / Export → PDF" করে দিন। সর্বোচ্চ ৫০ MB।</p>` : ''}</div>` : ''}`);
    $('#slideopen')?.addEventListener('click', () => openReader({ title: `${l.title} — ক্লাস স্লাইড`, load: readFromStorage(l.file_path) }));
    $('#slidef')?.addEventListener('submit', async (e) => {
      e.preventDefault(); const f = $('#slidefile').files[0]; if (!f) return toast('আগে পিডিএফ ফাইলটি বাছুন।', 'err');
      if (!/\.pdf$/i.test(f.name)) return toast('শুধু পিডিএফ ফাইল দেওয়া যাবে।', 'err');
      const b = $('#slideup'); btnBusy(b, true, ' আপলোড হচ্ছে…');
      try { const path = await uploadFile('private-files', f, 'lessons'); must(await sb.rpc('live_set_slide', { p_lesson: id, p_path: path })); await refresh(true); toast('স্লাইড যোগ হয়েছে। শিক্ষার্থীরা এখনই দেখতে পাবে।'); }
      catch (err) { toast(errMsg(err), 'err'); btnBusy(b, false); }
    });
    $('#slidedel')?.addEventListener('click', async () => {
      if (!(await confirmBox('ক্লাসের স্লাইড সরিয়ে দেবেন?', { yes: 'সরান' }))) return;
      try { must(await sb.rpc('live_set_slide', { p_lesson: id, p_path: null })); await refresh(true); toast('স্লাইড সরানো হয়েছে।'); } catch (err) { toast(errMsg(err), 'err'); }
    });
  }
  function drawHost() {
    if (!host) return;
    const st = effState();
    put($('#host'), html`<div class="card pad mt"><h4 style="margin-top:0">শিক্ষকের প্যানেল</h4>
      <form id="sf" class="row gap wrap"><input class="input grow" id="stream" type="url" placeholder="ইউটিউব লাইভের লিংক (https://youtube.com/live/…)" value="${l.video_url || ''}"><button class="btn primary sm">${l.video_url ? 'লিংক বদলান' : '● লাইভ শুরু করুন'}</button></form>
      <p class="small muted">ইউটিউব অ্যাপ/স্টুডিওতে লাইভ তৈরি করুন (Unlisted রাখতে পারেন), তারপর লিংকটি এখানে বসান। শিক্ষার্থীদের ভিডিও চালু হবে ও নোটিফিকেশন যাবে।</p>
      <div class="row gap wrap mt">
        ${st === 'live' ? html`<button class="btn danger sm" id="end">ক্লাস শেষ করুন</button>` : st === 'ended' ? html`<button class="btn soft sm" id="restart">আবার চালু করুন</button>` : html`<button class="btn soft sm" id="startnow">এখনই ক্লাস শুরু করুন</button>`}
        <button class="btn soft sm" id="remind">⏰ রিমাইন্ডার পাঠান</button><button class="btn soft sm" id="att">${icon('check', 16)} হাজিরা দেখুন</button></div>
      <form id="recf" class="row gap wrap mt"><input class="input grow" id="rec" type="url" placeholder="রেকর্ডিং লিংক (ক্লাস শেষে লাইভের লিংকই নিজে থেকে বসে যায়)" value="${l.recording_url || ''}"><button class="btn soft sm">রেকর্ডিং সংরক্ষণ</button></form></div>`);
    $('#sf').addEventListener('submit', async (e) => { e.preventDefault(); const b = $('button', e.currentTarget);
      btnBusy(b, true, ' অপেক্ষা করুন…');
      try { must(await sb.rpc('live_set_stream', { p_lesson: id, p_url: $('#stream').value })); await refresh(true); toast($('#stream').value.trim() ? 'লাইভ চালু হয়েছে, শিক্ষার্থীদের জানানো হয়েছে।' : 'লিংক সরানো হয়েছে।'); } catch (err) { toast(errMsg(err), 'err'); btnBusy(b, false); } });
    const setState = (st2, msg) => async (e) => { const b = e.currentTarget; btnBusy(b, true, ' অপেক্ষা করুন…');
      try { must(await sb.rpc('live_set_state', { p_lesson: id, p_state: st2 })); await refresh(true); toast(msg); } catch (err) { toast(errMsg(err), 'err'); btnBusy(b, false); } };
    $('#end')?.addEventListener('click', async (e) => { const b = e.currentTarget; if (await confirmBox('ক্লাস শেষ করবেন? লাইভ লিংকটি রেকর্ডিং হিসেবে থেকে যাবে।', { yes: 'হ্যাঁ, শেষ করুন' })) setState('ended', 'ক্লাস শেষ হয়েছে।')({ currentTarget: b }); });
    $('#restart')?.addEventListener('click', setState('live', 'ক্লাস আবার চালু হয়েছে।'));
    $('#startnow')?.addEventListener('click', setState('live', 'ক্লাস শুরু হয়েছে।'));
    $('#remind')?.addEventListener('click', async (e) => {
      if (!(await confirmBox('ভর্তি হওয়া সব শিক্ষার্থীকে রিমাইন্ডার নোটিফিকেশন পাঠাবেন?', { yes: 'পাঠান', danger: false }))) return;
      const b = e.currentTarget; btnBusy(b, true, ' পাঠানো হচ্ছে…');
      try { const n = must(await sb.rpc('live_remind_now', { p_lesson: id })); toast(`${bn(n)} জনকে রিমাইন্ডার পাঠানো হয়েছে।`); } catch (err) { toast(errMsg(err), 'err'); }
      btnBusy(b, false); });
    $('#att')?.addEventListener('click', attendance);
    $('#recf').addEventListener('submit', async (e) => { e.preventDefault();
      try { must(await sb.rpc('live_set_recording', { p_lesson: id, p_url: $('#rec').value })); await refresh(true); toast('রেকর্ডিং লিংক সংরক্ষিত হয়েছে।'); } catch (err) { toast(errMsg(err), 'err'); } });
  }
  async function attendance() {
    try {
      const rows = must(await sb.rpc('live_attendance_list', { p_lesson: id })); const present = rows.filter((r) => r.present).length;
      openModal(html`<h3>হাজিরা — ${bn(present)}/${bn(rows.length)} জন উপস্থিত</h3>
        <div class="table-wrap" style="max-height:60vh;overflow:auto"><table class="table"><thead><tr><th>নাম</th><th>অবস্থা</th><th>সময়</th></tr></thead><tbody>
        ${rows.map((r) => html`<tr><td>${r.full_name}</td><td><span class="badge ${r.present ? 'free' : 'err'}">${r.present ? 'উপস্থিত' : 'অনুপস্থিত'}</span></td><td>${r.present ? `${bn(r.minutes)} মিনিট` : '—'}</td></tr>`)}</tbody></table></div>
        <div class="row end gap mt"><button class="btn soft" id="csv">CSV ডাউনলোড</button><button class="btn ghost" data-close>বন্ধ করুন</button></div>`, {
        wide: true, onMount: (m) => $('#csv', m).addEventListener('click', () => {
          const q = (s) => `"${String(s ?? '').replace(/"/g, '""')}"`;
          const csv = '﻿' + [['নাম', 'মোবাইল', 'অবস্থা', 'মিনিট'], ...rows.map((r) => [r.full_name, r.mobile, r.present ? 'উপস্থিত' : 'অনুপস্থিত', r.minutes])].map((x) => x.map(q).join(',')).join('\n');
          const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([csv], { type: 'text/csv' })), download: 'attendance.csv' }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
        }) });
    } catch (err) { toast(errMsg(err), 'err'); }
  }

  // ---------------------------------------------------------------- chat
  const canChat = () => host || effState() === 'live';
  function drawChatState() {
    const ci = $('#ci'); if (ci) { ci.disabled = !canChat(); ci.placeholder = canChat() ? 'আপনার প্রশ্ন বা মেসেজ লিখুন…' : 'ক্লাস চলার সময় চ্যাট করা যাবে'; }
    const chip = $('#chip'); if (chip) { chip.textContent = rtOk ? 'সংযুক্ত' : 'সংযোগ হচ্ছে…'; chip.className = 'lv-chip' + (rtOk ? ' on' : ''); }
    const cs = $('#cstat'); if (cs) cs.textContent = `${bn(msgs.length)} বার্তা${online ? ` · ${bn(online)} জন অনলাইন` : ''}`;
  }
  const myName = (me.name || state.profile?.full_name || '').trim();
  let replyTo = null;
  const colorOf = (uid_) => { let h = 0; for (const ch2 of String(uid_ || '')) h = (h * 31 + ch2.charCodeAt(0)) >>> 0; return 'c' + (h % 6); };
  const initial = (n) => (String(n || '?').trim()[0] || '?');
  const nameList = () => [...new Set(msgs.map((m) => m.author).filter(Boolean))].sort((x, y) => y.length - x.length);
  const firstOf = (n) => String(n || '').trim().split(/\s+/)[0];
  const isMe = (n) => !!myName && (n === myName || n === firstOf(myName));
  const mentionNames = () => [...new Set([...nameList(), ...nameList().map(firstOf), myName, firstOf(myName)].filter(Boolean))].sort((x, y) => y.length - x.length);
  // "@নাম" in a message is highlighted; it glows when it names me
  function bodyHtml(text) {
    const names = mentionNames(); const out = []; let rest = String(text);
    while (rest) {
      let hit = null;
      for (let i = rest.indexOf('@'); i !== -1 && !hit; i = rest.indexOf('@', i + 1)) {
        const n = names.find((x) => rest.startsWith(x, i + 1)); if (n) hit = { i, n };
      }
      if (!hit) { out.push(rest); break; }
      if (hit.i) out.push(rest.slice(0, hit.i));
      out.push(html`<span class="lv-men ${isMe(hit.n) ? 'me' : ''}">@${hit.n}</span>`);
      rest = rest.slice(hit.i + 1 + hit.n.length);
    }
    return out;
  }
  function drawPin() {
    const el = $('#pinbar'); if (!el) return;
    const m = msgs.filter((x) => x.pinned).pop();
    put(el, m ? html`<div class="lv-pin"><span class="lv-pin-t">📌 শিক্ষকের পিন করা মেসেজ</span><p>${m.body}</p>${host ? html`<button class="lv-del" data-unpin="${m.id}" title="পিন সরান" aria-label="পিন সরান">×</button>` : ''}</div>` : '');
    $$('[data-unpin]', el).forEach((b) => b.addEventListener('click', async () => { const { error } = await sb.rpc('live_chat_pin', { p_msg: b.dataset.unpin, p_on: false }); if (error) return toast(errMsg(error), 'err'); await fetchMsgs(); }));
  }
  function drawReplyBar() {
    const el = $('#rbar'); if (!el) return;
    put(el, replyTo ? html`<div class="lv-rbar"><div><b>${replyTo.author}</b> কে রিপ্লাই<br><span class="muted small">${String(replyTo.body).slice(0, 80)}</span></div><button type="button" class="lv-del" id="rcancel" aria-label="বাতিল">×</button></div>` : '');
    $('#rcancel')?.addEventListener('click', () => { replyTo = null; drawReplyBar(); });
  }
  function drawMsgs() {
    const box = $('#msgs'); if (!box) return;
    const near = box.scrollHeight - box.scrollTop - box.clientHeight < 80;
    put(box, msgs.length ? html`${msgs.map((m) => html`<div class="lv-msg ${m.is_staff ? 'staff' : ''} ${m.user_id === uid() ? 'mine' : ''} ${m.user_id !== uid() && bodyHtml(m.body).some((x) => String(x).includes('lv-men me')) ? 'tome' : ''}">
        <div class="lv-av ${colorOf(m.user_id)}">${m.buddy && BUDDIES[m.buddy] ? buddyAvatar(m.buddy, 34) : initial(m.author)}</div>
        <div class="lv-bub ${colorOf(m.user_id)}">
          <div class="lv-mh"><b>${m.author}</b>${m.is_staff ? html`<span class="lv-tag">শিক্ষক</span>` : ''}<span class="muted small">${hhmm(m.created_at)}</span>
            <span class="lv-acts"><button class="lv-act" data-reply="${m.id}" title="রিপ্লাই" aria-label="রিপ্লাই">↩</button>${host ? html`<button class="lv-act" data-pin="${m.id}" title="${m.pinned ? 'পিন সরান' : 'পিন করুন'}" aria-label="পিন">📌</button><button class="lv-del" data-del="${m.id}" aria-label="মুছুন" title="মুছুন">×</button>` : ''}</span></div>
          ${m.reply_author ? html`<div class="lv-quote"><b>${m.reply_author}</b> ${m.reply_body}</div>` : ''}
          <p>${bodyHtml(m.body)}</p></div></div>`)}`
      : html`<p class="muted center small" style="margin-top:2rem">এখনো কোনো মেসেজ নেই।</p>`);
    if (near) box.scrollTop = box.scrollHeight;
    $$('[data-del]', box).forEach((b) => b.addEventListener('click', async () => { const { error } = await sb.rpc('live_chat_delete', { p_msg: b.dataset.del }); if (error) return toast(errMsg(error), 'err'); await fetchMsgs(); }));
    $$('[data-reply]', box).forEach((b) => b.addEventListener('click', () => { const m = msgs.find((x) => x.id === b.dataset.reply); if (!m) return; replyTo = { id: m.id, author: m.author, body: m.body }; drawReplyBar(); $('#ci')?.focus(); }));
    $$('[data-pin]', box).forEach((b) => b.addEventListener('click', async () => { const m = msgs.find((x) => x.id === b.dataset.pin); const { error } = await sb.rpc('live_chat_pin', { p_msg: b.dataset.pin, p_on: !m?.pinned }); if (error) return toast(errMsg(error), 'err'); await fetchMsgs(); }));
    drawPin(); drawChatState();
  }
  async function fetchMsgs() {
    const { data } = await sb.from('live_chat').select('*').eq('lesson_id', id).order('created_at', { ascending: false }).limit(200);
    if (data) { msgs = data.slice().reverse(); drawMsgs(); }
  }
  // "@" suggestions: names of people who spoke recently
  function drawSug() {
    const ci = $('#ci'), el = $('#sug'); if (!ci || !el) return;
    const m = /(?:^|\s)@([^\s@]*)$/.exec(ci.value.slice(0, ci.selectionStart ?? ci.value.length));
    const me3 = myName;
    const list = m ? nameList().filter((n) => n !== me3 && n.toLowerCase().startsWith(m[1].toLowerCase())).slice(0, 5) : [];
    el.hidden = !list.length;
    put(el, list.map((n) => html`<button type="button" class="lv-sug-i" data-sug="${n}">@${n}</button>`));
    $$('[data-sug]', el).forEach((b) => b.addEventListener('mousedown', (e) => { e.preventDefault();
      const pos = ci.selectionStart ?? ci.value.length; const before = ci.value.slice(0, pos).replace(/@[^\s@]*$/, '@' + b.dataset.sug + ' ');
      ci.value = before + ci.value.slice(pos); el.hidden = true; ci.focus(); }));
  }
  $('#ci').addEventListener('input', drawSug);
  $('#ci').addEventListener('blur', () => { const el = $('#sug'); if (el) setTimeout(() => { el.hidden = true; }, 150); });
  $('#cf').addEventListener('submit', async (e) => {
    e.preventDefault(); const ci = $('#ci'), v = ci.value.trim(); if (!v) return;
    const args = { p_lesson: id, p_body: v }; if (replyTo) args.p_reply = replyTo.id;
    const { error } = await sb.rpc('live_chat_send', args);
    if (error) return toast(errMsg(error), 'err');
    ci.value = ''; replyTo = null; drawReplyBar(); $('#sug').hidden = true; await fetchMsgs();
  });
  // ---------------------------------------------------------------- class buddy (ক্লাস-সাথী)
  let bd = null, offerHidden = false;
  const secOf = (k) => bd?.owned?.find((x) => x.key === k)?.seconds || 0;
  async function loadBuddy() {
    if (host) return;
    const { data, error } = await sb.rpc('buddy_state'); if (error || !data) return;   // before migration 021 the card simply stays away
    bd = data; drawBuddy();
  }
  function drawBuddy() {
    const el = $('#buddy'); if (!el || !bd) return;
    if (bd.offer && !offerHidden) {
      const b = BUDDIES[bd.offer]; if (!b) return;
      put(el, html`<div class="bd-card offer"><div class="bd-pic">${buddyAvatar(bd.offer, 64)}</div><div class="bd-txt"><b>নতুন ক্লাস-সাথী!</b><div class="small muted">স্তর ${bn(1)} · ${b.mood}</div><div class="bd-name">${b.name}</div><div class="small">“${b.quote}”</div>
        <div class="row gap mt-s"><button class="btn primary sm" id="bdget">সংগ্রহ →</button><button class="btn ghost sm" id="bdhide">লুকাও</button></div></div></div>`);
      $('#bdget').addEventListener('click', async (e) => { const btn = e.currentTarget; btnBusy(btn, true);
        const { data, error } = await sb.rpc('buddy_collect', { p_key: bd.offer }); btnBusy(btn, false);
        if (error) return toast(errMsg(error), 'err'); bd = data; toast(`${b.name} এখন তোমার ক্লাস-সাথী! 🎉`); drawBuddy(); });
      $('#bdhide').addEventListener('click', () => { offerHidden = true; drawBuddy(); });
    } else if (bd.picked && BUDDIES[bd.picked]) {
      const k = bd.picked, b = BUDDIES[k], sec = secOf(k), lv = levelOf(sec);
      put(el, html`<div class="bd-card mini"><div class="bd-pic">${buddyAvatar(k, 44)}</div><div class="bd-txt"><div><b>${b.name}</b> <span class="small muted">স্তর ${bn(lv)}${lv >= 10 ? ' (সর্বোচ্চ)' : ''}</span></div>
        <div class="bd-bar" title="পরের স্তরের পথে"><i style="width:${Math.round(levelProgress(sec) * 100)}%"></i></div></div><button class="btn soft sm" id="bdall">সংগ্রহ</button></div>`);
      $('#bdall').addEventListener('click', showAll);
    } else put(el, '');
  }
  function showAll() {
    const own = new Set((bd?.owned || []).map((x) => x.key));
    openModal(html`<h3 style="margin-top:0">আমার ক্লাস-সাথী</h3><p class="muted small">লাইভ ক্লাসে যোগ দিলে প্রতিদিন একজন করে নতুন সাথী পাওয়া যায়। যাকে বেছে নেবে, ক্লাসে থাকলে সে-ই বড় হবে (প্রতি ৩০ মিনিটে এক স্তর)।</p>
      <div class="bd-grid">${BUDDY_KEYS.map((k) => { const b = BUDDIES[k], has = own.has(k); return html`<button class="bd-cell ${has ? '' : 'lock'} ${bd.picked === k ? 'on' : ''}" data-pk="${k}" ${has ? '' : 'disabled'}>${has ? buddyAvatar(k, 60) : html`<span class="bd-q">?</span>`}<b>${has ? b.name : 'লুকানো'}</b><span class="small muted">${has ? `স্তর ${bn(levelOf(secOf(k)))}` : 'এখনো পাওনি'}</span></button>`; })}</div>
      <div class="row end mt"><button class="btn ghost sm" data-close>বন্ধ করুন</button></div>`, {
      onMount: (box, close) => $$('[data-pk]', box).forEach((b) => b.addEventListener('click', async () => { const { error } = await sb.rpc('buddy_pick', { p_key: b.dataset.pk }); if (error) return toast(errMsg(error), 'err');
        bd.picked = b.dataset.pk; drawBuddy(); close(); })) });
  }
  try {
    if (sb.channel) {
      ch = sb.channel('lv-' + id, { config: { presence: { key: uid() } } });
      ch.on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'live_chat', filter: `lesson_id=eq.${id}` }, (p) => { if (p.new && !msgs.some((m) => m.id === p.new.id)) { msgs = [...msgs, p.new]; drawMsgs(); } })
        .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'live_chat', filter: `lesson_id=eq.${id}` }, (p) => { if (p.new?.id) { msgs = msgs.map((m) => (m.id === p.new.id ? { ...m, ...p.new } : m.pinned && p.new.pinned ? { ...m, pinned: false } : m)); drawMsgs(); } })
        .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'live_chat' }, (p) => { if (p.old?.id) { msgs = msgs.filter((m) => m.id !== p.old.id); drawMsgs(); } })
        .on('presence', { event: 'sync' }, () => { online = Object.keys(ch.presenceState?.() || {}).length; drawChatState(); })
        .subscribe((s) => { rtOk = s === 'SUBSCRIBED'; if (rtOk) ch.track?.({ t: Date.now() }); drawChatState(); });
    }
  } catch { /* polling below keeps the chat working */ }

  // ---------------------------------------------------------------- state refresh
  async function refresh(force) {
    const next = await getLesson(); if (!next) return;
    l = next; const k = keyOf();
    if (force || k !== shown) { shown = k; drawVideo(); drawSlide(); drawHost(); }
  }
  drawVideo(); drawTeacher(); drawSlide(); drawHost(); shown = keyOf(); await fetchMsgs(); loadBuddy();
  every(async () => {                                       // 1-second tick: countdown, then start the class on time
    const cd = $('#cd'); if (cd && l.live_at) {
      const left = new Date(l.live_at) - Date.now(); cd.textContent = clock(left);
      if (left <= 0 && !synced) { synced = true; try { await sb.rpc('live_sync'); } catch { /* ignore */ } await refresh(true); }
    }
  }, 1000);
  every(() => { refresh(false); }, 8000);
  every(() => { tickN += 1; if (!rtOk || tickN % 4 === 0) fetchMsgs(); }, 5000);
  every(async () => { if (!host && effState() === 'live' && l.video_url && !document.hidden) { const { data } = await sb.rpc('live_ping', { p_lesson: id }); if (data === false) refresh(true); } }, 30000);
  every(() => { if (!host && !document.hidden) loadBuddy(); }, 90000);
}
