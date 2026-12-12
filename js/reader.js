// In-app PDF reader: the file is fetched into memory and drawn on canvases — it is never saved to the
// phone's files, there is no download/print button, and every page carries the reader's name as a watermark.
// (A web page can never fully stop screenshots; the watermark makes sharing traceable.)
import { html, put, $, toast, errMsg } from './lib.js';
import { state, signedUrl } from './db.js';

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
export async function openReader({ title, load }) {
  const p = state.profile || {};
  const mark = `${p.full_name || ''} · ${p.mobile || p.username || ''}`.trim() || 'Classical Academy';
  const el = document.createElement('div'); el.className = 'reader';
  el.innerHTML = '<div class="reader-bar"><b class="reader-title"></b><span class="reader-pg muted small"></span><button class="btn soft sm" id="rclose">বন্ধ করুন</button></div><div class="reader-body"><div class="reader-msg">খুলছে…</div></div>';
  el.querySelector('.reader-title').textContent = title || '';
  document.body.append(el); document.body.classList.add('reading');
  const close = () => { el.remove(); document.body.classList.remove('reading'); document.removeEventListener('keydown', onKey, true); };
  const block = (e) => { e.preventDefault(); e.stopPropagation(); };
  const onKey = (e) => { if (e.key === 'Escape') close(); else if ((e.ctrlKey || e.metaKey) && ['s', 'p', 'u'].includes(e.key.toLowerCase())) block(e); };
  document.addEventListener('keydown', onKey, true);
  el.addEventListener('contextmenu', block); el.addEventListener('dragstart', block);
  el.querySelector('#rclose').addEventListener('click', close);
  const body = el.querySelector('.reader-body');
  try {
    const [lib, buf] = await Promise.all([loadPdfJs(), load()]);
    const doc = await lib.getDocument({ data: new Uint8Array(buf) }).promise;
    body.innerHTML = ''; const pg = el.querySelector('.reader-pg');
    const width = Math.min(body.clientWidth - 16, 900), dpr = Math.min(window.devicePixelRatio || 1, 2);
    for (let n = 1; n <= doc.numPages; n++) {
      if (!el.isConnected) return;
      const page = await doc.getPage(n), v0 = page.getViewport({ scale: 1 }), scale = width / v0.width, vp = page.getViewport({ scale: scale * dpr });
      const c = document.createElement('canvas'); c.width = Math.round(vp.width); c.height = Math.round(vp.height); c.style.width = Math.round(vp.width / dpr) + 'px'; c.className = 'reader-page';
      body.append(c);
      await page.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;
      stamp(c.getContext('2d'), c.width, c.height, mark);
      pg.textContent = `${n} / ${doc.numPages}`;
    }
  } catch (e) {
    body.innerHTML = ''; const m = document.createElement('div'); m.className = 'reader-msg'; m.textContent = errMsg(e) || 'ফাইলটি খোলা যায়নি।'; body.append(m);
  }
}

export const readFromStorage = (path) => async () => {
  const r = await fetch(await signedUrl(path, 60));
  if (!r.ok) throw new Error('ফাইলটি আনা যায়নি।');
  return r.arrayBuffer();
};
