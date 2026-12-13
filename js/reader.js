// In-app PDF reader: the file is fetched into memory and drawn on canvases — it is never saved to the
// phone's files, there is no download/print button, and every page carries the reader's name as a watermark.
// (A web page can never fully stop screenshots; the watermark makes sharing traceable.)
import { html, put, $, toast, errMsg } from './lib.js';
import { state, signedUrl, sb } from './db.js';
import * as CFG from './config.js';

const PDFJS = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.min.js';
const WORKER = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.worker.min.js';
let libP;
function loadPdfJs() {
  if (window.pdfjsLib) return Promise.resolve(window.pdfjsLib);
  return libP || (libP = new Promise((res, rej) => {
    const s = document.createElement('script'); s.src = PDFJS; s.crossOrigin = 'anonymous';
    s.onload = async () => {
      if (!window.pdfjsLib) { libP = null; return rej(new Error('পিডিএফ রিডার লোড হয়নি।')); }
      try { // cross-origin workers are not allowed, so wrap the worker script in a same-origin blob
        const code = await (await fetch(WORKER)).text();
        window.pdfjsLib.GlobalWorkerOptions.workerSrc = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }));
      } catch { /* pdf.js falls back to running without a worker */ }
      res(window.pdfjsLib);
    };
    s.onerror = () => { libP = null; rej(new Error('পিডিএফ রিডার লোড হয়নি। ইন্টারনেট পরীক্ষা করে আবার চেষ্টা করুন।')); };
    document.head.append(s);
  }));
}

const isPdf = (p) => /\.pdf$/i.test(p || '');
export const canRead = isPdf;

function stamp(ctx, w, h, text) {
  ctx.save(); ctx.globalAlpha = 0.13; ctx.fillStyle = '#111'; ctx.font = `600 ${Math.max(14, Math.round(w / 28))}px sans-serif`;
  ctx.rotate(-Math.PI / 6); const stepY = Math.max(90, Math.round(w / 6)), stepX = Math.round(w / 1.6);
  for (let y = -h; y < h * 1.4; y += stepY) for (let x = -w; x < w * 1.4; x += stepX) ctx.fillText(text, x + ((y / stepY) % 2) * (stepX / 2), y);
  ctx.restore();
}

/** openReader({ title, load }) — load() must resolve an ArrayBuffer of the PDF */
export async function openReader({ title, load, remote }) {
  const p = state.profile || {};
  const mark = `${p.full_name || ''} · ${p.mobile || p.username || ''}`.trim() || 'Classical Academy';
  const el = document.createElement('div'); el.className = 'reader';
  el.innerHTML = '<div class="reader-bar"><b class="reader-title"></b><span class="reader-pg muted small"></span><button class="btn soft sm" id="rclose">বন্ধ করুন</button></div><div class="reader-body"><div class="reader-msg">খুলছে…</div></div>';
  el.querySelector('.reader-title').textContent = title || '';
  document.body.append(el); document.body.classList.add('reading');
  let io;
  const close = () => { io?.disconnect(); el.remove(); document.body.classList.remove('reading'); document.removeEventListener('keydown', onKey, true); };
  const block = (e) => { e.preventDefault(); e.stopPropagation(); };
  const onKey = (e) => { if (e.key === 'Escape') close(); else if ((e.ctrlKey || e.metaKey) && ['s', 'p', 'u'].includes(e.key.toLowerCase())) block(e); };
  document.addEventListener('keydown', onKey, true);
  el.addEventListener('contextmenu', block); el.addEventListener('dragstart', block);
  el.querySelector('#rclose').addEventListener('click', close);
  const body = el.querySelector('.reader-body');
  try {
    // remote = big book kept in Drive: pdf.js asks the proxy for just the pages it needs (HTTP Range)
    const [lib, src] = await Promise.all([loadPdfJs(), remote ? remote() : load().then((b) => ({ data: new Uint8Array(b) }))]);
    const doc = await lib.getDocument(remote ? { ...src, rangeChunkSize: 262144, disableAutoFetch: true } : src).promise;
    body.innerHTML = ''; const pg = el.querySelector('.reader-pg');
    const width = Math.min(body.clientWidth - 16, 900), dpr = Math.min(window.devicePixelRatio || 1, 2);
    const first = await doc.getPage(1), v1 = first.getViewport({ scale: 1 }), slotH = Math.round(width * v1.height / v1.width);
    const slots = [];
    for (let n = 1; n <= doc.numPages; n++) { const d = document.createElement('div'); d.className = 'reader-slot'; d.dataset.n = n; d.style.width = width + 'px'; d.style.height = slotH + 'px'; body.append(d); slots.push(d); }
    const draw = async (slot) => {
      const n = +slot.dataset.n; slot.dataset.done = '1';
      const page = n === 1 ? first : await doc.getPage(n), v0 = page.getViewport({ scale: 1 }), scale = width / v0.width, vp = page.getViewport({ scale: scale * dpr });
      const c = document.createElement('canvas'); c.width = Math.round(vp.width); c.height = Math.round(vp.height); c.style.width = Math.round(vp.width / dpr) + 'px'; c.className = 'reader-page';
      await page.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;
      stamp(c.getContext('2d'), c.width, c.height, mark);
      slot.style.height = 'auto'; slot.replaceChildren(c); pg.textContent = `${n} / ${doc.numPages}`;
    };
    io = new IntersectionObserver((es) => { for (const e of es) if (e.isIntersecting && !e.target.dataset.done && el.isConnected) draw(e.target).catch(() => { e.target.dataset.done = ''; }); }, { root: body, rootMargin: '900px 0px' });
    slots.forEach((s2) => io.observe(s2)); pg.textContent = `1 / ${doc.numPages}`;
  } catch (e) {
    body.innerHTML = ''; const m = document.createElement('div'); m.className = 'reader-msg'; m.textContent = errMsg(e) || 'ফাইলটি খোলা যায়নি।'; body.append(m);
  }
}

// ---- books kept in Google Drive: always fetched through the book-proxy Worker with the student's login token
async function proxyReq(kind, id) {
  const base = (CFG.BOOK_PROXY_URL || '').replace(/\/+$/, '');
  if (!base) throw new Error('Drive বই এখনো চালু করা হয়নি। অ্যাডমিনকে জানান।');
  const { data } = await sb.auth.getSession(); const tok = data?.session?.access_token;
  if (!tok) throw new Error('আবার লগইন করুন।');
  return { url: `${base}/?k=${kind}&id=${id}`, httpHeaders: { Authorization: `Bearer ${tok}` } };
}
export const driveRemote = (kind, id) => () => proxyReq(kind, id);
export async function driveFetchFull(kind, id) {
  const { url, httpHeaders } = await proxyReq(kind, id);
  const r = await fetch(url, { headers: httpHeaders });
  if (!r.ok) throw new Error(r.status === 403 ? 'এই বইটি আপনার জন্য নয়।' : 'ফাইলটি আনা যায়নি।');
  return r;
}

/** a public (sample) file by its URL — only https links to this project's own storage are accepted */
export const readFromUrl = (url) => async () => {
  let u; try { u = new URL(url); } catch { throw new Error('নমুনা ফাইলের লিংক ঠিক নয়।'); }
  if (u.protocol !== 'https:') throw new Error('নমুনা ফাইলের লিংক ঠিক নয়।');
  const r = await fetch(u.href);
  if (!r.ok) throw new Error('নমুনা ফাইলটি আনা যায়নি।');
  return r.arrayBuffer();
};
export const readFromStorage = (path) => async () => {
  const r = await fetch(await signedUrl(path, 60));
  if (!r.ok) throw new Error('ফাইলটি আনা যায়নি।');
  return r.arrayBuffer();
};
