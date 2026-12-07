// Live class room: free Jitsi video call embedded in the site.
// Students: waiting room → join when the teacher starts → attendance is recorded while the page stays open.
// Teacher/admin: start / end, join as host, send reminder, attendance sheet, recording link.
import { html, put, icon, $, $$, errMsg, toast, must, fmtDT, bn, safeUrl, btnBusy, confirmBox, openModal } from '../lib.js';
import { sb, role } from '../db.js';
import { backLink } from '../components.js';
import * as cfg from '../config.js';

const DOMAIN = cfg.LIVE_DOMAIN || 'meet.jit.si';           // change in js/config.js to use your own Jitsi / JaaS later
const HOST_ROLES = ['super_admin', 'admin', 'teacher'];
const STATE = { scheduled: ['নির্ধারিত', ''], live: ['● লাইভ', 'err'], ended: ['শেষ হয়েছে', 'free'] };

export const roomUrl = (room, name, host) => {
  const p = [`userInfo.displayName=${encodeURIComponent(JSON.stringify(name))}`, 'config.prejoinPageEnabled=false', 'config.disableDeepLinking=true',
    `config.startWithAudioMuted=${!host}`, 'config.startWithVideoMuted=true', 'interfaceConfig.SHOW_JITSI_WATERMARK=false', 'interfaceConfig.SHOW_PROMOTIONAL_CLOSE_PAGE=false'];
  return `https://${DOMAIN}/${encodeURIComponent(room)}#${p.join('&')}`;
};

export async function liveRoom({ root, params, stale }) {
  const id = params.id;
  let l = must(await sb.from('lessons').select('*, course:courses(id,title)').eq('id', id).eq('kind', 'live').maybeSingle());
  if (!l) return put(root, html`${backLink('/courses')}<div class="card pad center"><p class="muted">লাইভ ক্লাস পাওয়া যায়নি বা আপনার অনুমতি নেই।</p></div>`);
  const host = HOST_ROLES.includes(role());
  let joined = null, pingT = null, pollT = null;
  const stop = () => { clearInterval(pingT); clearInterval(pollT); pingT = pollT = null; };

  const draw = () => {
    const [stLabel, stCls] = STATE[l.live_state] || STATE.scheduled;
    const rec = safeUrl(l.recording_url), ext = safeUrl(l.video_url);
    put(root, html`
      ${backLink(host ? `/admin/lessons/${l.course_id}` : `/course/${l.course_id}`, 'কোর্সে ফিরুন')}
      <div class="card pad">
        <div class="row between wrap gap"><div><h2 style="margin:0">${l.title}</h2><p class="muted small" style="margin:.2rem 0 0">${l.course?.title || ''} · ${l.live_at ? fmtDT(l.live_at) : 'সময় শীঘ্রই জানানো হবে'}</p></div>
          <span class="badge ${stCls}">${stLabel}</span></div>
        ${joined ? html`<div class="mt"><iframe id="jf" class="player" style="width:100%;aspect-ratio:16/10;min-height:360px;border:0;border-radius:var(--r)" title="${l.title}"
            allow="camera; microphone; display-capture; fullscreen; autoplay" src="${roomUrl(joined.room, joined.name, joined.host)}"></iframe>
          <div class="row between wrap gap mt"><span class="small muted">চ্যাট ও হাত তোলার বোতাম ভিডিওর নিচের টুলবারে আছে। ${joined.host ? '' : 'প্রশ্ন করতে চ্যাট ব্যবহার করুন।'}</span>
            <span class="row gap"><a class="btn soft sm" id="newtab" target="_blank" rel="noopener" href="${roomUrl(joined.room, joined.name, joined.host)}">নতুন ট্যাবে খুলুন</a><button class="btn ghost sm" id="leave">ক্লাস থেকে বের হন</button></span></div></div>`
        : html`<div class="center mt"><div class="ico-box" style="margin:0 auto .6rem;width:56px;height:56px">${icon('live', 28)}</div>
          ${l.live_state === 'live' ? html`<p>ক্লাস চলছে। যোগ দিতে নিচের বোতামে চাপ দিন।</p><button class="btn primary" id="join">${icon('live', 18)} ক্লাসে যোগ দিন</button>`
            : l.live_state === 'ended' ? html`<p class="muted">ক্লাস শেষ হয়েছে।</p>${rec ? html`<a class="btn primary" target="_blank" rel="noopener" href="${rec}">${icon('video', 18)} রেকর্ডিং দেখুন</a>` : html`<p class="small muted">রেকর্ডিং যোগ হলে এখানে দেখা যাবে।</p>`}`
            : html`<p class="muted">${host ? 'প্রস্তুত হলে “ক্লাস শুরু করুন” চাপ দিন — শিক্ষার্থীরা নোটিফিকেশন পাবে।' : 'শিক্ষক ক্লাস শুরু করলে এখানে যোগ দেওয়ার বোতাম আসবে। পেজটি খোলা রাখুন।'}</p>
              ${host ? html`<button class="btn primary" id="start">● ক্লাস শুরু করুন</button>` : ''}`}
          ${ext && !host ? html`<p class="small mt"><a target="_blank" rel="noopener" href="${ext}">অন্য লিঙ্ক (শিক্ষকের দেওয়া)</a></p>` : ''}</div>`}
        ${host ? html`<hr><div class="row gap wrap">
          ${l.live_state === 'live' ? html`${joined ? '' : html`<button class="btn primary sm" id="join">নিজে যোগ দিন</button>`}<button class="btn danger sm" id="end">ক্লাস শেষ করুন</button>` : ''}
          ${l.live_state === 'ended' ? html`<button class="btn soft sm" id="restart">আবার চালু করুন</button>` : ''}
          <button class="btn soft sm" id="remind">⏰ রিমাইন্ডার পাঠান</button><button class="btn soft sm" id="att">${icon('check', 16)} হাজিরা দেখুন</button></div>
          <form id="recf" class="row gap wrap mt"><input class="input grow" id="rec" type="url" placeholder="রেকর্ডিং লিঙ্ক (ইউটিউব / ড্রাইভ)" value="${l.recording_url || ''}"><button class="btn primary sm">রেকর্ডিং লিঙ্ক সংরক্ষণ</button></form>` : ''}
      </div>`);
    wire();
  };

  const refresh = async () => {
    const { data } = await sb.from('lessons').select('*, course:courses(id,title)').eq('id', id).maybeSingle();
    if (data) { const was = l.live_state; l = data; if (was !== l.live_state && !(joined && l.live_state === 'live')) { if (l.live_state !== 'live') leave(); draw(); } }
  };
  const startPing = () => {
    clearInterval(pingT);
    if (joined?.host) return;
    pingT = setInterval(async () => {
      if (stale() || !$('#jf')) return stop();
      if (document.hidden) return;
      const { data } = await sb.rpc('live_ping', { p_lesson: id });
      if (data === false) { toast('ক্লাস শেষ হয়েছে।'); await refresh(); }
    }, 30000);
  };
  const leave = () => { joined = null; clearInterval(pingT); };
  const join = async (btn) => {
    btnBusy(btn, true, ' অপেক্ষা করুন…');
    try { joined = must(await sb.rpc('live_join', { p_lesson: id })); draw(); startPing(); } catch (err) { toast(errMsg(err), 'err'); btnBusy(btn, false); }
  };
  const setState = async (st, btn, msg) => {
    btnBusy(btn, true, ' অপেক্ষা করুন…');
    try { must(await sb.rpc('live_set_state', { p_lesson: id, p_state: st })); await refresh(); l.live_state = st; if (st === 'ended') leave(); toast(msg); draw(); } catch (err) { toast(errMsg(err), 'err'); btnBusy(btn, false); }
  };

  function wire() {
    $$('#join', root).forEach((b) => b.addEventListener('click', () => join(b)));
    $('#leave', root)?.addEventListener('click', () => { leave(); draw(); });
    $('#start', root)?.addEventListener('click', (e) => setState('live', e.currentTarget, 'ক্লাস শুরু হয়েছে, শিক্ষার্থীদের জানানো হয়েছে।'));
    $('#restart', root)?.addEventListener('click', (e) => setState('live', e.currentTarget, 'ক্লাস আবার চালু হয়েছে।'));
    $('#end', root)?.addEventListener('click', async (e) => { const b = e.currentTarget; if (await confirmBox('ক্লাস শেষ করবেন? সবার জন্য হাজিরা রেকর্ড বন্ধ হবে।', { yes: 'হ্যাঁ, শেষ করুন' })) setState('ended', b, 'ক্লাস শেষ হয়েছে।'); });
    $('#remind', root)?.addEventListener('click', async (e) => {
      if (!(await confirmBox('ভর্তি হওয়া সব শিক্ষার্থীকে রিমাইন্ডার নোটিফিকেশন পাঠাবেন?', { yes: 'পাঠান', danger: false }))) return;
      btnBusy(e.currentTarget, true, ' পাঠানো হচ্ছে…');
      try { const n = must(await sb.rpc('live_remind_now', { p_lesson: id })); toast(`${bn(n)} জনকে রিমাইন্ডার পাঠানো হয়েছে।`); } catch (err) { toast(errMsg(err), 'err'); }
      btnBusy(e.currentTarget, false);
    });
    $('#att', root)?.addEventListener('click', attendance);
    $('#recf', root)?.addEventListener('submit', async (e) => {
      e.preventDefault(); const v = $('#rec', root).value.trim();
      if (v && !safeUrl(v)) return toast('সঠিক লিঙ্ক দিন (https://…)।', 'err');
      const { error } = await sb.from('lessons').update({ recording_url: v || null }).eq('id', id);
      if (error) return toast(errMsg(error), 'err'); l.recording_url = v || null; toast('রেকর্ডিং লিঙ্ক সংরক্ষিত হয়েছে।');
    });
  }

  async function attendance() {
    try {
      const rows = must(await sb.rpc('live_attendance_list', { p_lesson: id }));
      const present = rows.filter((r) => r.present).length;
      openModal(html`<h3>হাজিরা — ${bn(present)}/${bn(rows.length)} জন উপস্থিত</h3>
        <div class="table-wrap" style="max-height:60vh;overflow:auto"><table class="table"><thead><tr><th>নাম</th><th>অবস্থা</th><th>সময়</th></tr></thead><tbody>
        ${rows.map((r) => html`<tr><td>${r.full_name}</td><td><span class="badge ${r.present ? 'free' : 'err'}">${r.present ? 'উপস্থিত' : 'অনুপস্থিত'}</span></td><td>${r.present ? `${bn(r.minutes)} মিনিট` : '—'}</td></tr>`)}</tbody></table></div>
        <div class="row end gap mt"><button class="btn soft" id="csv">CSV ডাউনলোড</button><button class="btn ghost" data-close>বন্ধ করুন</button></div>`, {
        wide: true, onMount: (m) => $('#csv', m).addEventListener('click', () => {
          const q = (s) => `"${String(s ?? '').replace(/"/g, '""')}"`;
          const csv = '﻿' + [['নাম', 'মোবাইল', 'অবস্থা', 'মিনিট'], ...rows.map((r) => [r.full_name, r.mobile, r.present ? 'উপস্থিত' : 'অনুপস্থিত', r.minutes])].map((x) => x.map(q).join(',')).join('\n');
          const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([csv], { type: 'text/csv' })), download: 'attendance.csv' }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
        }),
      });
    } catch (err) { toast(errMsg(err), 'err'); }
  }

  draw();
  pollT = setInterval(() => { if (stale()) return stop(); if (!document.hidden) refresh(); }, 15000);
}
