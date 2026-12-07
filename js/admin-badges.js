// Red badges on the admin side-menu: shows how many items are waiting in each section (new support questions,
// payments to verify, content to review ...). Only counts what the signed-in role can already see (RLS decides).
import { $, $$, bn } from './lib.js';
import { sb, state } from './db.js';

const head = (t) => sb.from(t).select('id', { count: 'exact', head: true });
const n = async (q) => { try { const { count, error } = await q; return error ? 0 : (count || 0); } catch { return 0; } };

// menu path → how to count the waiting items
const COUNTERS = {
  '/admin/support': () => n(head('support_requests').eq('status', 'open')),
  '/admin/payments': () => n(head('payments').eq('status', 'pending')),
  '/admin/orders': () => n(head('orders').eq('status', 'pending')),
  '/admin/moderation': () => n(head('content_reports').in('status', ['open', 'escalated'])),
  '/admin/review': async () => (await Promise.all(['courses', 'lessons', 'exams', 'books'].map((t) => n(head(t).eq('review_status', 'pending'))))).reduce((a, b) => a + b, 0),
};

let busy = false;
export async function refreshAdminBadges() {
  const links = $$('#side nav a[data-nav]');
  if (busy || !links.length || !state.session) return;
  busy = true;
  try {
    let total = 0;
    await Promise.all(links.map(async (a) => {
      const fn = COUNTERS[a.dataset.nav]; if (!fn) return;
      const c = await fn(); total += c;
      let b = $('.nav-badge', a);
      if (!c) return b?.remove();
      if (!b) { b = document.createElement('em'); b.className = 'nav-badge'; a.append(b); }
      b.textContent = c > 99 ? '৯৯+' : bn(c); b.setAttribute('aria-label', `${c} টি অপেক্ষমাণ`);
    }));
    const burger = $('#burger');            // phone: the menu is hidden, so put a dot on the menu button
    if (burger) { let d = $('.nav-dot', burger); if (!total) d?.remove(); else if (!d) { d = document.createElement('i'); d.className = 'nav-dot'; burger.append(d); } }
  } finally { busy = false; }
}
export function startAdminBadges() {
  setInterval(() => { if (!document.hidden) refreshAdminBadges(); }, 45000);
  window.addEventListener('focus', refreshAdminBadges);
  window.addEventListener('hashchange', () => setTimeout(refreshAdminBadges, 700));
  setTimeout(refreshAdminBadges, 1000);
}
