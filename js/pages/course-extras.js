// Course detail extras: ratings & reviews, report-content button. Mounted by student.js into #cx.
import { html, put, icon, $, errMsg, toast, must, bn, fmtDate, formObj, btnBusy, openModal, empty } from '../lib.js';
import { sb, uid, logActivity } from '../db.js';

export async function courseExtras(box, c, enrolled) {
  if (!box) return;
  let rows = [];
  try { rows = must(await sb.from('course_reviews').select('*, student:profiles(full_name)').eq('course_id', c.id).eq('hidden', false).order('created_at', { ascending: false }).limit(50)); } catch { rows = []; }
  const mine = rows.find((r) => r.user_id === uid());
  const avg = rows.length ? (rows.reduce((s, r) => s + r.rating, 0) / rows.length) : 0;
  put(box, html`<div class="card pad mt"><div class="row between wrap"><h3 style="margin:0">রেটিং ও রিভিউ ${rows.length ? html`<span class="muted small">— ${bn(avg.toFixed(1))} ★ (${bn(rows.length)} জন)</span>` : ''}</h3>
    <button class="btn ghost sm" id="rep">${icon('help', 15)} ভুল / সমস্যা রিপোর্ট</button></div>
    ${enrolled ? html`<form id="rf" class="mt"><div class="row gap wrap"><select name="rating" style="width:auto">${[5, 4, 3, 2, 1].map((n) => html`<option value="${n}" ${mine?.rating === n ? 'selected' : ''}>${'★'.repeat(n)}</option>`)}</select>
      <input name="comment" placeholder="আপনার মতামত লিখুন…" maxlength="500" value="${mine?.comment || ''}" style="flex:1;min-width:180px"><button class="btn primary sm" type="submit">${mine ? 'হালনাগাদ' : 'জমা দিন'}</button></div></form>` : html`<p class="muted small mt">রিভিউ দিতে কোর্সে ভর্তি হতে হবে।</p>`}
    ${rows.length ? html`<div class="list mt">${rows.map((r) => html`<div class="li"><div class="grow"><b>${r.student?.full_name || 'শিক্ষার্থী'}</b> <span>${'★'.repeat(r.rating)}</span>${r.comment ? html`<p style="white-space:pre-line;margin:.2rem 0">${r.comment}</p>` : ''}<span class="small muted">${fmtDate(r.created_at)}</span></div></div>`)}</div>` : ''}</div>`);
  $('#rf', box)?.addEventListener('submit', async (e) => {
    e.preventDefault(); const v = formObj(e.target), btn = $('button', e.target); btnBusy(btn, true, '');
    const { error } = await sb.from('course_reviews').upsert({ user_id: uid(), course_id: c.id, rating: Number(v.rating), comment: v.comment.trim() || null }, { onConflict: 'user_id,course_id' });
    btnBusy(btn, false); if (error) return toast(errMsg(error), 'err'); logActivity('review', { course: c.title }); toast('ধন্যবাদ! আপনার রিভিউ সংরক্ষিত হয়েছে।'); courseExtras(box, c, enrolled);
  });
  $('#rep', box).addEventListener('click', () => openModal(html`<h3>রিপোর্ট পাঠান</h3><form id="rr"><div class="field"><label>ধরন</label><select name="kind"><option value="incorrect_content">ভুল কনটেন্ট</option><option value="inappropriate">অনুপযুক্ত কনটেন্ট</option><option value="error">কারিগরি সমস্যা</option><option value="other">অন্যান্য</option></select></div>
    <div class="field"><label>বিস্তারিত</label><textarea name="reason" required maxlength="1000"></textarea></div><div class="row end gap"><button type="button" class="btn ghost" data-close>বাতিল</button><button class="btn primary" type="submit">পাঠান</button></div></form>`, { onMount: (m, close) => {
    $('#rr', m).addEventListener('submit', async (e) => { e.preventDefault(); const v = formObj(e.target);
      const { error } = await sb.from('content_reports').insert({ kind: v.kind, target_type: 'courses', target_id: c.id, target_label: c.title, reason: v.reason.trim() });
      if (error) return toast(errMsg(error), 'err'); toast('রিপোর্ট পাঠানো হয়েছে। ধন্যবাদ।'); close(); }); } }));
}
