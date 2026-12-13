// Hash router + layout shells (public / student / admin).
import { html, put, icon, logoMark, $, $$, errMsg, skeleton } from './lib.js';
import { state, role, isStaff, signOut, perms, pv } from './db.js';
import { pageBlocked, pageGranted } from './perms.js';

const routes = [];
export function route(pattern, handler, opts = {}) {
  const keys = [];
  const re = new RegExp('^' + pattern.replace(/:[a-zA-Z]+/g, (m) => { keys.push(m.slice(1)); return '([^/]+)'; }) + '/?$');
  routes.push({ re, keys, handler, opts });
}
export const navigate = (path) => { if (location.hash === '#' + path) render(); else location.hash = '#' + path; };

const PV_FREE = ['/verify-phone', '/tg-callback', '/complete-profile', '/profile/edit', '/reset-password'];
let token = 0, shellKey = '';
const app = () => document.getElementById('app');

export const STUDENT_NAV = [
  { to: '/home', label: 'হোম', ic: 'home', match: /^\/home/ },
  { to: '/courses', label: 'কোর্স', ic: 'courses', match: /^\/course/ },
  { to: '/store', label: 'স্টোর', ic: 'store', match: /^\/(store|cart|order)/ },
  { to: '/library', label: 'লাইব্রেরি', ic: 'library', match: /^\/library/ },
  { to: '/exams', label: 'পরীক্ষা', ic: 'exam', match: /^\/(exams|exam|result)/ },
  { to: '/profile', label: 'প্রোফাইল', ic: 'user', match: /^\/profile/ },
];

export const ADMIN_NAV = [
  { group: '', to: '/admin', label: 'ড্যাশবোর্ড', ic: 'grid', roles: ['super_admin', 'admin', 'moderator', 'teacher'] },
  { group: 'একাডেমিক', to: '/admin/users', label: 'ব্যবহারকারী', ic: 'users', roles: ['super_admin', 'admin'] },
  { group: 'একাডেমিক', to: '/admin/revoke-access', label: 'অ্যাক্সেস প্রত্যাহার', ic: 'shield', roles: ['super_admin', 'admin'] },
  { group: 'একাডেমিক', to: '/admin/teachers', label: 'শিক্ষক', ic: 'user', roles: ['super_admin', 'admin'] },
  { group: 'একাডেমিক', to: '/admin/subjects', label: 'বিষয়', ic: 'tag', roles: ['super_admin', 'admin'] },
  { group: 'একাডেমিক', to: '/admin/courses', label: 'কোর্স', ic: 'courses', roles: ['super_admin', 'admin', 'teacher'] },
  { group: 'একাডেমিক', to: '/admin/completed-courses', label: 'সম্পন্ন কোর্স', ic: 'check', roles: ['super_admin', 'admin', 'teacher'] },
  { group: 'একাডেমিক', to: '/admin/batches', label: 'ব্যাচ', ic: 'users', roles: ['super_admin', 'admin', 'teacher'] },
  { group: 'একাডেমিক', to: '/admin/videos', label: 'ভিডিও ম্যানেজমেন্ট', ic: 'video', roles: ['super_admin', 'admin', 'moderator', 'teacher'] },
  { group: 'একাডেমিক', to: '/admin/enrollment', label: 'ভর্তি ও কিস্তি', ic: 'check', roles: ['super_admin', 'admin', 'moderator'] },
  { group: 'একাডেমিক', to: '/admin/trials', label: 'ফ্রি ট্রায়াল', ic: 'clock', roles: ['super_admin', 'admin', 'moderator'] },
  { group: 'একাডেমিক', to: '/admin/subscriptions', label: 'সাবস্ক্রিপশন', ic: 'receipt', roles: ['super_admin', 'admin', 'moderator'] },
  { group: 'একাডেমিক', to: '/admin/review', label: 'কনটেন্ট রিভিউ', ic: 'shield', roles: ['super_admin', 'admin', 'moderator'] },
  { group: 'পরীক্ষা', to: '/admin/exams', label: 'পরীক্ষা', ic: 'exam', roles: ['super_admin', 'admin', 'teacher'] },
  { group: 'পরীক্ষা', to: '/admin/qbank', label: 'প্রশ্নব্যাংক', ic: 'file', roles: ['super_admin', 'admin', 'teacher'] },
  { group: 'পরীক্ষা', to: '/admin/results', label: 'ফলাফল', ic: 'chart', roles: ['super_admin', 'admin', 'teacher'] },
  { group: 'যোগাযোগ', to: '/admin/inbox', label: 'ওয়ান-ওয়ে ইনবক্স', ic: 'mail', roles: ['super_admin', 'admin', 'moderator'] },
  { group: 'যোগাযোগ', to: '/admin/announcements', label: 'ঘোষণা', ic: 'bell', roles: ['super_admin', 'admin', 'moderator'] },
  { group: 'যোগাযোগ', to: '/admin/support', label: 'সাপোর্ট ও ডাউট', ic: 'chat', roles: ['super_admin', 'admin', 'moderator', 'teacher'] },
  { group: 'যোগাযোগ', to: '/admin/moderation', label: 'মডারেশন ও রিপোর্ট', ic: 'shield', roles: ['super_admin', 'admin', 'moderator'] },
  { group: 'স্টোর', to: '/admin/books', label: 'লাইব্রেরি বই', ic: 'library', roles: ['super_admin', 'admin'] },
  { group: 'স্টোর', to: '/admin/products', label: 'স্টোর পণ্য', ic: 'store', roles: ['super_admin', 'admin'] },
  { group: 'স্টোর', to: '/admin/storeops', label: 'স্টক ও অর্ডার অবস্থা', ic: 'store', roles: ['super_admin', 'admin', 'moderator'] },
  { group: 'স্টোর', to: '/admin/orders', label: 'অর্ডার', ic: 'receipt', roles: ['super_admin', 'admin'] },
  { group: 'স্টোর', to: '/admin/payments', label: 'পেমেন্ট', ic: 'tag', roles: ['super_admin', 'admin'] },
  { group: 'মার্কেটিং', to: '/admin/marketing', label: 'মার্কেটিং', ic: 'star', roles: ['super_admin', 'admin', 'moderator'] },
  { group: 'কনটেন্ট', to: '/admin/menus', label: 'মেনু ম্যানেজমেন্ট', ic: 'menu', roles: ['super_admin', 'admin', 'moderator'] },
  { group: 'কনটেন্ট', to: '/admin/misc', label: 'FAQ, ফিডব্যাক ও হেল্প', ic: 'help', roles: ['super_admin', 'admin', 'moderator'] },
  { group: 'কনটেন্ট', to: '/admin/welcome', label: 'ওয়েলকাম পেজ', ic: 'globe', roles: ['super_admin'] },
  { group: 'রিপোর্ট', to: '/admin/reports', label: 'রিপোর্ট', ic: 'chart', roles: ['super_admin', 'admin', 'moderator'] },
  { group: 'রিপোর্ট', to: '/admin/activity', label: 'অ্যাক্টিভিটি লগ', ic: 'activity', roles: ['super_admin', 'admin', 'moderator'] },
  { group: 'রিপোর্ট', to: '/admin/myactivity', label: 'আমার কার্যকলাপ', ic: 'activity', roles: ['teacher'] },
  { group: 'রিপোর্ট', to: '/admin/audit', label: 'অডিট লগ', ic: 'shield', roles: ['super_admin', 'admin'] },
  { group: 'সিস্টেম', to: '/admin/roles', label: 'রোল ও পারমিশন', ic: 'lock', roles: ['super_admin'] },
  { group: 'সিস্টেম', to: '/admin/branding', label: 'ব্র্যান্ডিং', ic: 'star', roles: ['super_admin'] },
  { group: 'সিস্টেম', to: '/admin/settings', label: 'সাইট সেটিংস', ic: 'settings', roles: ['super_admin'] },
  { group: 'সিস্টেম', to: '/admin/health', label: 'সিস্টেম হেলথ', ic: 'activity', roles: ['super_admin'] },
];
export const PANEL_TITLE = { super_admin: 'সুপার অ্যাডমিন প্যানেল', admin: 'অ্যাডমিন প্যানেল', moderator: 'মডারেটর প্যানেল', teacher: 'শিক্ষক প্যানেল' };
export const navOk = (n) => (n.roles.includes(role()) && !pageBlocked(n.to, role(), perms.map)) || pageGranted(n.to, role(), perms.map);
export const canAdmin = (path) => {
  const item = ADMIN_NAV.find((n) => n.to === path);
  return !!item && navOk(item);
};

const FOOT = html`<footer class="site-foot">© ২০২৬ Classical Academy. All rights reserved.</footer>`;

function buildShell(layout) {
  const a = app();
  if (layout === 'student') {
    put(a, html`
      <div class="shell student">
        <header class="topbar"><a href="#/home" class="brand">${logoMark()}<span>ক্লাসিক্যাল একাডেমি</span></a>
          <div class="top-actions">
            ${isStaff() ? html`<a class="chip-link" href="#/admin">${icon('settings', 18)}<span>প্যানেল</span></a>` : ''}
            <a class="icon-btn" href="#/notifications" aria-label="নোটিফিকেশন" style="position:relative">${icon('bell', 20)}<span data-bell-badge hidden style="position:absolute;top:-4px;right:-4px;background:#d92d20;color:#fff;border-radius:999px;font-size:10px;min-width:16px;height:16px;line-height:16px;text-align:center;padding:0 3px"></span></a>
            <a class="icon-btn" href="#/cart" aria-label="কার্ট">${icon('cart', 20)}</a>
          </div></header>
        <main class="view" data-view></main>
        ${FOOT}
        <nav class="bottom-nav" aria-label="প্রধান নেভিগেশন">
          ${STUDENT_NAV.map((n) => html`<a href="#${n.to}" data-nav="${n.to}">${icon(n.ic, 24)}<span>${n.label}</span></a>`)}
        </nav>
      </div>`);
  } else if (layout === 'admin') {
    const items = ADMIN_NAV.filter(navOk);
    put(a, html`
      <div class="shell admin">
        <aside class="side" id="side">
          <a href="#/admin" class="brand">${logoMark()}<span>${PANEL_TITLE[role()]}</span></a>
          <nav>${items.map((n, i) => html`${n.group && n.group !== items[i - 1]?.group ? html`<div class="nav-group">${n.group}</div>` : ''}<a href="#${n.to}" data-nav="${n.to}">${icon(n.ic, 20)}<span>${n.label}</span></a>`)}</nav>
          <div class="side-foot"><a href="#/home">${icon('home', 18)} শিক্ষার্থী ভিউ</a>
            <button id="adm-out" class="linklike">${icon('logout', 18)} লগআউট</button></div>
        </aside>
        <div class="side-scrim" id="scrim"></div>
        <div class="admin-main">
          <header class="topbar"><button class="icon-btn" id="burger" aria-label="মেনু">${icon('menu', 22)}</button>
            <strong>Classical Academy</strong><span class="role-pill">${PANEL_TITLE[role()]}</span></header>
          <main class="view" data-view></main>
          ${FOOT}
        </div>
      </div>`);
    const side = $('#side'), scrim = $('#scrim');
    $('#burger').addEventListener('click', () => { side.classList.toggle('open'); scrim.classList.toggle('open'); });
    scrim.addEventListener('click', () => { side.classList.remove('open'); scrim.classList.remove('open'); });
    $$('#side nav a').forEach((l) => l.addEventListener('click', () => { side.classList.remove('open'); scrim.classList.remove('open'); }));
    $('#adm-out').addEventListener('click', async () => { await signOut(); navigate('/'); });
  } else {
    put(a, html`<div class="shell public"><main class="view" data-view></main></div>`);
  }
}

function updateNav(path) {
  $$('[data-nav]').forEach((l) => {
    const to = l.dataset.nav;
    const stu = STUDENT_NAV.find((n) => n.to === to);
    const on = stu ? stu.match.test(path) : (to === '/admin' ? path === '/admin' : path.startsWith(to));
    l.classList.toggle('active', on);
    if (on) l.setAttribute('aria-current', 'page'); else l.removeAttribute('aria-current');
  });
}

export async function render() {
  const rawPath = location.hash.slice(1) || '/';
  const [path, qs] = rawPath.split('?');
  const query = Object.fromEntries(new URLSearchParams(qs || ''));
  let found = null, params = {};
  for (const rt of routes) {
    const m = path.match(rt.re);
    if (m) { found = rt; rt.keys.forEach((k, i) => { params[k] = decodeURIComponent(m[i + 1]); }); break; }
  }
  if (!found) { found = { handler: notFound, opts: { layout: 'public' } }; }
  const o = found.opts;

  if (o.auth && !state.session) return navigate('/login?next=' + encodeURIComponent(rawPath));
  if (o.auth && state.session && !state.profile) {
    put(app(), html`<div class="center-screen"><div class="spin lg"></div></div>`); shellKey = '';
    const { loadProfile } = await import('./db.js'); await loadProfile();
    if (!state.profile) { put(app(), html`<div class="center-screen"><p>প্রোফাইল লোড করা যায়নি।</p><button class="btn primary" onclick="location.reload()">রিলোড</button></div>`); return; }
  }
  if (o.auth && state.profile?.role === 'student' && !state.profile.class_level && path !== '/complete-profile')
    return navigate('/complete-profile');
  // students must verify their mobile number (free, through Telegram) before using the app
  if (o.auth && pv.active && state.profile?.role === 'student' && state.profile.mobile && !state.profile.mobile_verified
      && !PV_FREE.includes(path)) return navigate('/verify-phone?next=' + encodeURIComponent(rawPath));
  if (o.roles && !o.roles.includes(role())) { toastDenied(); return navigate('/home'); }
  if (o.layout === 'admin' && pageBlocked(path, role(), perms.map)) { toastDenied(); return navigate('/admin'); }
  if (o.guestOnly && state.session) return navigate(isStaff() && o.adminHome ? '/admin' : '/home');

  const t = ++token;
  const key = o.layout + ':' + (o.layout === 'admin' ? role() : isStaff());
  if (key !== shellKey) { buildShell(o.layout); shellKey = key; }
  updateNav(path);
  const view = $('[data-view]');
  put(view, skeleton());
  view.classList.remove('page-in');
  try {
    await found.handler({ root: view, params, query, path, stale: () => t !== token });
  } catch (e) {
    console.error(e);
    if (t === token) {
      put(view, html`<div class="card pad center"><h3>দুঃখিত, লোড করা যায়নি</h3><p class="muted">${errMsg(e)}</p>
        <button class="btn primary" id="retry">আবার চেষ্টা করুন</button></div>`);
      $('#retry')?.addEventListener('click', render);
    }
  }
  if (t === token) { void view.offsetWidth; view.classList.add('page-in'); if (!query.keep) window.scrollTo(0, 0); }
}

function toastDenied() { import('./lib.js').then((m) => m.toast('এই পেজে প্রবেশের অনুমতি নেই।', 'err')); }

async function notFound({ root }) {
  put(root, html`<div class="center-screen"><h2>৪০৪</h2><p class="muted">পেজটি খুঁজে পাওয়া যায়নি।</p>
    <a class="btn primary" href="#/">হোমে ফিরুন</a></div>`);
}

export function resetShell() { shellKey = ''; }
export function startRouter() {
  window.addEventListener('hashchange', render);
  render();
}
