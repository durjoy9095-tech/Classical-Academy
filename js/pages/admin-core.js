// Generic admin CRUD engine (table + search + modal form + uploads).
import { safeUrl, html, put, icon, $, $$, errMsg, toast, must, openModal, confirmBox, debounce, btnBusy, toLocalInput, fromLocalInput, empty, raw, bn, num } from '../lib.js';
import { sb, uploadFile } from '../db.js';

const fieldHtml = (f, val, options) => {
  const id = 'f_' + f.name, v = f.toForm ? f.toForm(val) : val, req = f.required ? 'required' : '';
  const label = html`<label for="${id}">${f.label}${f.required ? ' *' : ''}</label>`;
  const hint = f.hint ? html`<div class="hint">${f.hint}</div>` : '';
  switch (f.type) {
    case 'textarea': return html`<div class="field" style="grid-column:1/-1">${label}<textarea id="${id}" name="${f.name}" rows="4" ${req}>${v ?? ''}</textarea>${hint}</div>`;
    case 'lines': return html`<div class="field" style="grid-column:1/-1">${label}<textarea id="${id}" name="${f.name}" rows="5">${Array.isArray(v) ? v.join('\n') : ''}</textarea>${hint}</div>`;
    case 'number': return html`<div class="field">${label}<input id="${id}" name="${f.name}" type="number" step="${f.step || 'any'}" ${f.min != null ? html`min="${f.min}"` : ''} value="${v ?? f.default ?? ''}" ${req}>${hint}</div>`;
    case 'select': return html`<div class="field">${label}<select id="${id}" name="${f.name}" ${req}><option value="">${f.placeholder || '— নির্বাচন করুন —'}</option>
      ${options.map((o) => html`<option value="${o.v}" ${String(v ?? f.default ?? '') === String(o.v) ? 'selected' : ''}>${o.l}</option>`)}</select>${hint}</div>`;
    case 'checkbox': return html`<div class="field"><label class="check"><input type="checkbox" name="${f.name}" ${(v ?? f.default) ? 'checked' : ''}> ${f.label}</label>${hint}</div>`;
    case 'datetime': return html`<div class="field">${label}<input id="${id}" name="${f.name}" type="datetime-local" value="${toLocalInput(v)}" ${req}>${hint}</div>`;
    case 'image': return html`<div class="field">${label}<input id="${id}" name="${f.name}" type="file" accept="image/*">${v ? html`<div class="hint">বর্তমান ছবি আছে — নতুন বাছলে বদলে যাবে।</div>` : hint}</div>`;
    case 'file': return html`<div class="field">${label}<input id="${id}" name="${f.name}" type="file" accept="${f.accept || '.pdf,.doc,.docx,.ppt,.pptx,.zip,image/*'}">${v ? html`<div class="hint">বর্তমান ফাইল আছে — নতুন বাছলে বদলে যাবে।</div>` : hint}</div>`;
    default: return html`<div class="field">${label}<input id="${id}" name="${f.name}" type="${f.type === 'url' ? 'url' : f.type === 'date' ? 'date' : 'text'}" value="${v ?? ''}" ${req} ${f.maxlength ? html`maxlength="${f.maxlength}"` : ''}>${hint}</div>`;
  }
};

async function collect(form, fields, row) {
  const out = {}, fd = new FormData(form), local = {};
  for (const f of fields) {
    if (f.hidden) continue;
    if ((f.showWhen || f.showIf) && form.elements[f.name]?.closest('.field')?.hidden) continue;   // a field the form is currently hiding is neither validated nor saved
    if (f.local) { local[f.name] = f.type === 'checkbox' ? form.elements[f.name].checked : (fd.get(f.name) === '' || fd.get(f.name) == null ? null : Number(fd.get(f.name))); continue; }   // form-only helper, never saved as a column
    let v;
    if (f.type === 'checkbox') v = form.elements[f.name].checked;
    else if (f.type === 'number') { const s = fd.get(f.name); v = s === '' || s == null ? null : Number(s); }
    else if (f.type === 'datetime') v = fromLocalInput(fd.get(f.name));
    else if (f.type === 'lines') v = String(fd.get(f.name) || '').split('\n').map((s) => s.trim()).filter(Boolean);
    else if (f.type === 'image' || f.type === 'file') {
      const file = form.elements[f.name].files[0];
      if (!file && f.required && !row?.[f.name]) throw new Error(`${f.label} আবশ্যক।`);
      v = undefined; if (file) { out.__uploads ||= []; out.__uploads.push([f, file]); }
    } else { v = String(fd.get(f.name) ?? '').trim(); if (f.type === 'select' && f.int && v) v = Number(v); if (v === '') v = null; }
    if (v !== undefined) {
      if (f.fromForm) v = f.fromForm(v);
      if (f.required && (v == null || v === '' || (Array.isArray(v) && !v.length))) throw new Error(`${f.label} আবশ্যক।`);
      out[f.name] = v;
    }
  }
  out.__local = local;
  return out;
}

/** Open the add/edit modal. cfg: {title, table, fields, defaults, beforeSave, validate} */
export async function openForm(cfg, row, done) {
  const opts = {};
  await Promise.all(cfg.fields.filter((f) => f.type === 'select').map(async (f) => { opts[f.name] = f.options || (f.load ? await f.load() : []); }));
  const fields = cfg.fields.filter((f) => !f.hidden);
  openModal(html`<h3>${row ? 'সম্পাদনা' : 'নতুন যোগ করুন'} — ${cfg.title}</h3>
    <form id="mf" novalidate><div class="form-grid">${fields.map((f) => fieldHtml(f, row ? row[f.name] : undefined, opts[f.name]))}</div>
    <div class="row end gap mt"><button type="button" class="btn ghost" data-close>বাতিল</button><button class="btn primary" type="submit">সংরক্ষণ করুন</button></div></form>`, {
    wide: cfg.wide,
    onMount: (m, close) => {
      const form = $('#mf', m);
      // conditional fields: { showWhen: { field: 'kind', equals: 'mcq' } } shows the field only while the controlling input has that value
      cfg.fields.filter((f) => f.showWhen).forEach((f) => {
        const ctl = form.elements[f.showWhen.field], el = form.elements[f.name], wrap = el && el.closest('.field'); if (!ctl || !wrap) return;
        const sync = () => { wrap.hidden = ctl.value !== String(f.showWhen.equals); };
        ctl.addEventListener('change', sync); sync();
      });
      // conditional fields, general form: { showIf: (v, row) => boolean } — v = current values of the form's selects/checkboxes; re-evaluated on every change
      const cond = cfg.fields.filter((f) => f.showIf);
      if (cond.length) {
        const vals = () => Object.fromEntries(cfg.fields.filter((x) => (x.type === 'select' || x.type === 'checkbox') && form.elements[x.name]).map((x) => [x.name, x.type === 'checkbox' ? form.elements[x.name].checked : form.elements[x.name].value]));
        const syncAll = () => { const v = vals(); cond.forEach((f) => { const wrap = form.elements[f.name]?.closest('.field'); if (wrap) wrap.hidden = !f.showIf(v, row); }); };
        form.addEventListener('change', syncAll); syncAll();
      }
      form.addEventListener('submit', async (e) => {
        e.preventDefault(); const btn = $('button[type=submit]', form); btnBusy(btn, true, ' সংরক্ষণ হচ্ছে…');
        try {
          const data = await collect(form, cfg.fields, row);
          const uploads = data.__uploads || []; delete data.__uploads; const local = data.__local || {}; delete data.__local;
          for (const [f, file0] of uploads) { const file = f.prepare ? await f.prepare(file0, local) : file0; data[f.name] = await uploadFile(f.type === 'image' ? (f.bucket || 'public-media') : (f.bucket || 'private-files'), file, f.folder || ''); }
          const payload = { ...(row ? {} : (cfg.defaults?.() || {})), ...data };
          cfg.validate?.(payload, row);
          const body = cfg.beforeSave ? await cfg.beforeSave(payload, row, local) : payload;
          if (row) must(await sb.from(cfg.table).update(body).eq(cfg.pk || 'id', row[cfg.pk || 'id']));
          else must(await sb.from(cfg.table).insert(body));
          toast('সংরক্ষিত হয়েছে।'); close(); done();
        } catch (err) { btnBusy(btn, false); toast(errMsg(err), 'err'); }
      });
    },
  });
}

/** CSV download helper (UTF-8 BOM so Excel shows Bengali correctly). */
export function downloadCSV(name, header, rows) {
  const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const url = URL.createObjectURL(new Blob(['\ufeff' + [header, ...rows].map((r) => r.map(q).join(',')).join('\n')], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a'); a.href = url; a.download = name; document.body.append(a); a.click(); a.remove(); URL.revokeObjectURL(url);
}

const PAGE = 20;
/** Build a page handler for a table: search, filter, sort, pagination, CSV export, bulk publish/delete. */
export function crudPage(cfg) {
  return async ({ root }) => {
    const pk = cfg.pk || 'id';
    let rows = [], page = 1, sortCol = null, sortAsc = true, statusF = '';
    const selected = new Set();
    const bulkable = cfg.bulk !== false && cfg.publishField !== null;
    const pf = cfg.publishField || 'is_published';
    const load = async () => {
      let q = sb.from(cfg.table).select(cfg.select || '*');
      Object.entries(cfg.filter || {}).forEach(([k, v]) => { q = q.eq(k, v); });
      if (cfg.modify) q = cfg.modify(q);
      if (cfg.order !== false) q = q.order(cfg.order?.col || 'created_at', { ascending: cfg.order?.asc ?? false });
      rows = must(await q.limit(1000));
    };
    await load();
    const hasPub = rows.some((r) => pf in r) || cfg.fields.some((f) => f.name === pf);
    put(root, html`${cfg.back ? html`<a class="btn ghost sm mb" href="#${cfg.back}">${icon('back', 16)} পেছনে</a>` : ''}
      <div class="toolbar"><h2>${cfg.title}</h2><div class="search">${icon('search', 18)}<input id="q" placeholder="খুঁজুন…"></div>
        ${hasPub ? html`<select id="sf" style="width:auto"><option value="">সব অবস্থা</option><option value="1">প্রকাশিত</option><option value="0">খসড়া</option></select>` : ''}
        <button class="btn soft" id="exp" title="CSV এক্সপোর্ট">${icon('download', 18)}</button>
        ${cfg.canCreate === false ? '' : html`<button class="btn primary" id="add">${icon('plus', 18)} যোগ করুন</button>`}</div>
      ${cfg.intro ? html`<p class="muted">${cfg.intro}</p>` : ''}<div id="bulk" class="row gap wrap mb" hidden></div><div id="tbl"></div><div id="pager" class="row gap center" style="justify-content:center;margin-top:1rem"></div>`);
    const view = () => {
      const q = $('#q', root).value.trim().toLowerCase();
      let list = rows.filter((r) => (!q || (cfg.search ? cfg.search(r) : JSON.stringify(r)).toLowerCase().includes(q)) && (!statusF || (statusF === '1') === !!r[pf]));
      if (sortCol != null) { const c = cfg.columns[sortCol]; const g = (r) => { const v = c.sort(r); return v == null ? '' : v; };
        list = [...list].sort((a, b) => (g(a) > g(b) ? 1 : g(a) < g(b) ? -1 : 0) * (sortAsc ? 1 : -1)); }
      return list;
    };
    const draw = () => {
      const list = view(), pages = Math.max(1, Math.ceil(list.length / PAGE)); page = Math.min(page, pages);
      const slice = list.slice((page - 1) * PAGE, page * PAGE);
      const showCb = bulkable && hasPub && cfg.canCreate !== false;
      put($('#tbl', root), list.length ? html`<p class="muted small">${bn(list.length)} টি</p><div class="table-wrap"><table><thead><tr>${showCb ? html`<th style="width:34px"><input type="checkbox" id="all" aria-label="সব নির্বাচন"></th>` : ''}
        ${cfg.columns.map((c, i) => c.sort ? html`<th><button class="linklike" data-sort="${i}" style="font-weight:600">${c.label} ${sortCol === i ? (sortAsc ? '▲' : '▼') : '↕'}</button></th>` : html`<th>${c.label}</th>`)}<th>কাজ</th></tr></thead><tbody>
        ${slice.map((r) => html`<tr>${showCb ? html`<td><input type="checkbox" data-sel="${r[pk]}" ${selected.has(String(r[pk])) ? 'checked' : ''}></td>` : ''}${cfg.columns.map((c) => html`<td>${c.render(r)}</td>`)}<td style="white-space:nowrap">${cfg.extra ? cfg.extra(r) : ''}
          ${(typeof cfg.canEdit === 'function' ? cfg.canEdit(r) : cfg.canEdit) === false ? '' : html`<button class="btn soft sm" data-edit="${r[pk]}" aria-label="সম্পাদনা">${icon('edit', 15)}</button>`}
          ${(typeof cfg.canDelete === 'function' ? cfg.canDelete(r) : cfg.canDelete) === false ? '' : html`<button class="btn danger sm" data-del="${r[pk]}" aria-label="মুছুন">${icon('trash', 15)}</button>`}</td></tr>`)}</tbody></table></div>`
        : html`<div class="card">${empty('কোনো তথ্য পাওয়া যায়নি।', 'file')}</div>`);
      put($('#pager', root), pages > 1 ? html`<button class="btn ghost sm" data-pg="${page - 1}" ${page <= 1 ? 'disabled' : ''}>← আগের</button><span class="muted">পৃষ্ঠা ${bn(page)} / ${bn(pages)}</span><button class="btn ghost sm" data-pg="${page + 1}" ${page >= pages ? 'disabled' : ''}>পরের →</button>` : '');
      const bulk = $('#bulk', root); bulk.hidden = !selected.size;
      put(bulk, selected.size ? html`<b>${bn(selected.size)} টি নির্বাচিত</b><button class="btn soft sm" data-bk="1">প্রকাশ করুন</button><button class="btn soft sm" data-bk="0">খসড়া করুন</button>${cfg.canDelete === false ? '' : html`<button class="btn danger sm" data-bk="del">মুছুন</button>`}<button class="btn ghost sm" data-bk="clear">বাতিল</button>` : '');
      $$('[data-pg]', root).forEach((b) => b.addEventListener('click', () => { page = Number(b.dataset.pg); draw(); }));
      $$('[data-sort]', root).forEach((b) => b.addEventListener('click', () => { const i = Number(b.dataset.sort); sortAsc = sortCol === i ? !sortAsc : true; sortCol = i; draw(); }));
      $('#all', root)?.addEventListener('change', (e) => { slice.forEach((r) => e.target.checked ? selected.add(String(r[pk])) : selected.delete(String(r[pk]))); draw(); });
      $$('[data-sel]', root).forEach((c) => c.addEventListener('change', () => { c.checked ? selected.add(c.dataset.sel) : selected.delete(c.dataset.sel); draw(); }));
      $$('[data-bk]', root).forEach((b) => b.addEventListener('click', async () => {
        const ids = [...selected], act = b.dataset.bk;
        if (act === 'clear') { selected.clear(); return draw(); }
        if (act === 'del' && !(await confirmBox(`নির্বাচিত ${bn(ids.length)} টি স্থায়ীভাবে মুছে ফেলবেন?`))) return;
        const q = act === 'del' ? sb.from(cfg.table).delete().in(pk, ids) : sb.from(cfg.table).update({ [pf]: act === '1' }).in(pk, ids);
        const { error } = await q; if (error) return toast(errMsg(error), 'err');
        toast('সম্পন্ন হয়েছে।'); selected.clear(); reload();
      }));
      $$('[data-edit]', root).forEach((b) => b.addEventListener('click', () => openForm(cfg, rows.find((r) => String(r[pk]) === b.dataset.edit), reload)));
      $$('[data-del]', root).forEach((b) => b.addEventListener('click', async () => {
        if (!(await confirmBox('এটি স্থায়ীভাবে মুছে ফেলতে চান?'))) return;
        const { error } = await sb.from(cfg.table).delete().eq(pk, b.dataset.del);
        if (error) return toast(errMsg(error), 'err'); toast('মুছে ফেলা হয়েছে।'); reload();
      }));
      cfg.afterDraw?.(root, rows, reload);
    };
    const reload = async () => { try { await load(); draw(); } catch (e) { toast(errMsg(e), 'err'); } };
    $('#q', root).addEventListener('input', debounce(() => { page = 1; draw(); }, 150));
    $('#sf', root)?.addEventListener('change', (e) => { statusF = e.target.value; page = 1; draw(); });
    $('#add', root)?.addEventListener('click', () => openForm(cfg, null, reload));
    $('#exp', root).addEventListener('click', () => {
      const list = view(); const keys = Object.keys(list[0] || {}).filter((k) => list.every((r) => typeof r[k] !== 'object' || r[k] === null));
      downloadCSV(`${cfg.table}.csv`, keys, list.map((r) => keys.map((k) => r[k])));
    });
    draw();
  };
}

export const yesNo = (b) => html`<span class="badge ${b ? 'ok' : ''}">${b ? 'হ্যাঁ' : 'না'}</span>`;
export const pub = (b) => html`<span class="badge ${b ? 'ok' : 'warn'}">${b ? 'প্রকাশিত' : 'খসড়া'}</span>`;
export const imgCell = (u) => safeUrl(u) ? html`<img class="mini-thumb" src="${safeUrl(u)}" alt="" loading="lazy">` : html`<span class="mini-thumb" style="display:inline-block"></span>`;
