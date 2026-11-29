// Shared helpers for staff panels.
import { html, put, icon, $, $$, errMsg, toast, must, debounce, openModal, classLabel, groupLabel, bn } from '../lib.js';
import { sb, uid } from '../db.js';
import { avatar } from '../components.js';

const enDigits = (s) => String(s).replace(/[০-৯]/g, (d) => '০১২৩৪৫৬৭৮৯'.indexOf(d));

/** Audit-friendly log row (RLS: staff, actor must be self). Never throws. */
export async function modLog(action, target_type, target_id, note) {
  await sb.from('moderation_actions').insert({ actor_id: uid(), action, target_type, target_id: target_id || null, note: note || null }).then(() => {}, () => {});
}

/** Search students by mobile / name / username / email. */
export async function findStudents(term) {
  const t = enDigits(term).trim().replace(/[%,()]/g, '');
  if (t.length < 3) return [];
  const { data, error } = await sb.from('profiles').select('*').eq('role', 'student')
    .or(`mobile.ilike.%${t}%,full_name.ilike.%${t}%,username.ilike.%${t}%,email.ilike.%${t}%`).limit(8);
  if (error) throw error;
  return data || [];
}

/** Renders a search box + result list. onPick(profile) is called when a student is chosen. */
export function studentPicker(box, onPick, label = 'শিক্ষার্থী খুঁজুন (মোবাইল / নাম / ইউজারনেম)') {
  put(box, html`<div class="field"><label>${label}</label><div class="row gap"><input data-sp placeholder="কমপক্ষে ৩ অক্ষর…" inputmode="search"><button type="button" class="btn soft" data-spb>${icon('search', 18)} খুঁজুন</button></div></div>
    <div data-sr class="list"></div><div data-sc hidden></div>`);
  const input = $('[data-sp]', box), res = $('[data-sr]', box);
  const run = async () => {
    try {
      const rows = await findStudents(input.value);
      put(res, rows.length ? rows.map((p) => html`<button type="button" class="li" data-pick="${p.id}" style="cursor:pointer;text-align:left;font:inherit">${avatar(p.avatar_url, p.full_name, 'sm')}
        <div class="grow"><h4>${p.full_name}</h4><p class="muted small">@${p.username || ''} · ${p.mobile || 'মোবাইল নেই'} · ${p.class_level ? classLabel(p.class_level) : ''}${p.group_name ? ' · ' + groupLabel(p.group_name) : ''}</p></div></button>`)
        : html`<p class="muted">${input.value.trim().length < 3 ? 'কমপক্ষে ৩ অক্ষর লিখুন।' : 'কোনো শিক্ষার্থী পাওয়া যায়নি।'}</p>`);
      $$('[data-pick]', res).forEach((b) => b.addEventListener('click', () => {
        const p = rows.find((x) => x.id === b.dataset.pick); res.innerHTML = '';
        const c = $('[data-sc]', box); c.hidden = false;
        put(c, html`<div class="li">${avatar(p.avatar_url, p.full_name, 'sm')}<div class="grow"><h4>${p.full_name}</h4><p class="muted small">@${p.username || ''} · ${p.mobile || ''}</p></div>
          <button type="button" class="btn ghost sm" data-clr>বদলান</button></div>`);
        $('[data-clr]', c).addEventListener('click', () => { c.hidden = true; onPick(null); });
        onPick(p);
      }));
    } catch (e) { toast(errMsg(e), 'err'); }
  };
  $('[data-spb]', box).addEventListener('click', run);
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); run(); } });
}

export const courseOptions = async (publishedOnly = false) => {
  let q = sb.from('courses').select('id,title,class_level,price').order('title'); if (publishedOnly) q = q.eq('is_published', true);
  return must(await q);
};

/** Small prompt modal that returns text (or null if cancelled). */
export function promptNote(title, { required = false, placeholder = 'মন্তব্য লিখুন…', ok = 'নিশ্চিত' } = {}) {
  return new Promise((resolve) => {
    let done = false;
    const close = openModal(html`<h3>${title}</h3><div class="field"><textarea id="pn" placeholder="${placeholder}" maxlength="500"></textarea></div>
      <div class="row end gap"><button class="btn ghost" data-no>বাতিল</button><button class="btn primary" data-ok>${ok}</button></div>`, { onMount: (m, c) => {
      $('[data-ok]', m).addEventListener('click', () => { const v = $('#pn', m).value.trim(); if (required && !v) return toast('মন্তব্য লিখুন।', 'err'); done = true; c(); resolve(v); });
      $('[data-no]', m).addEventListener('click', () => { c(); resolve(null); });
    } });
    void close;
  });
}

/** Tab switcher: tabs = [{key,label,render(container)}]. */
export function tabbed(root, title, tabs, start) {
  let cur = start || tabs[0].key;
  put(root, html`<h2 class="page-title">${title}</h2><div class="tabs">${tabs.map((t) => html`<button class="tab" data-t="${t.key}">${t.label}</button>`)}</div><div data-body></div>`);
  const body = $('[data-body]', root);
  const show = async (k) => {
    cur = k; $$('[data-t]', root).forEach((b) => b.classList.toggle('active', b.dataset.t === k));
    put(body, html`<div class="skel-wrap"><div class="skel"></div></div>`);
    try { await tabs.find((t) => t.key === k).render(body); } catch (e) { put(body, html`<div class="alert err">${errMsg(e)}</div>`); }
  };
  $$('[data-t]', root).forEach((b) => b.addEventListener('click', () => show(b.dataset.t)));
  show(cur);
}

export const statusMap = { approved: 'অনুমোদিত', pending: 'রিভিউ বাকি', rejected: 'প্রত্যাখ্যাত', changes_requested: 'পরিবর্তন চাওয়া হয়েছে' };
export const reviewBadge = (s) => html`<span class="badge ${s === 'approved' ? 'ok' : s === 'rejected' ? 'err' : 'warn'}">${statusMap[s] || s}</span>`;
