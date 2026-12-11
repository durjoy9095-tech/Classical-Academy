// Classical Academy - application entry point.
import { html, put, icon, logoMark, $, toast } from './lib.js';
import { configured, initBackend, state, isStaff, signOut, onAuth, getSetting } from './db.js';
import { route, navigate, render, startRouter, resetShell } from './router.js';
import * as pub from './pages/public.js';
import * as stu from './pages/student.js';
import * as exm from './pages/exams.js';
import * as prf from './pages/profile.js';
import * as adm from './pages/admin.js';
import * as ext from './pages/student-extra.js';
import * as ait from './pages/ai-tutor.js';
import * as pv from './pages/phone-verify.js';
import * as live from './pages/live.js';
import { startAdminBadges, refreshAdminBadges } from './admin-badges.js';
import './moderator/moderator.js';
import './teacher/teacher.js';
import './admin/admin-extra.js';
import { bioEnabledFor, isUnlocked, bioVerify } from './biometric.js';

const A = { auth: true, layout: 'student' };
const ADM = { auth: true, layout: 'admin', roles: ['super_admin', 'admin', 'moderator', 'teacher'] };

// public
route('/', pub.welcome, { layout: 'public' });
route('/login', pub.login, { layout: 'public', guestOnly: true, adminHome: true });
route('/register', pub.register, { layout: 'public', guestOnly: true });
route('/forgot', pub.forgot, { layout: 'public', guestOnly: true });
route('/reset-password', pub.resetPassword, { layout: 'public' });
route('/complete-profile', pub.completeProfile, { layout: 'public', auth: true });
route('/verify-phone', pv.verifyPhone, { layout: 'public', auth: true });
route('/tg-callback', pv.tgCallback, { layout: 'public' });
// student
route('/home', stu.home, A);
route('/courses', stu.courses, A);
route('/course/:id', stu.course, A);
route('/store', stu.store, A);
route('/store/:id', stu.product, A);
route('/cart', stu.cart, A);
route('/order/:id', stu.order, A);
route('/library', stu.library, A);
route('/exams', exm.examsList, A);
route('/exam/:id', exm.takeExam, A);
route('/result/:id', exm.result, A);
route('/profile', prf.profile, A);
route('/profile/edit', prf.editProfile, A);
route('/profile/security', prf.security, A);
route('/profile/bookmarks', prf.bookmarks, A);
route('/profile/devices', prf.devices, A);
route('/profile/activity', prf.activity, A);
route('/profile/orders', prf.orders, A);
route('/profile/support', prf.support, A);
route('/profile/doubt', ext.doubt, A);
route('/profile/offline', prf.offline, A);
route('/profile/biometric', prf.biometric, A);
route('/profile/ai-tutor', ait.aiTutor, A);
route('/live/:id', live.liveRoom, A);
route('/profile/feedback', ext.feedback, A);
route('/notifications', ext.notifications, A);
route('/inbox', ext.inbox, A);
route('/faq', ext.faq, A);
// admin
route('/admin', adm.adminHome, ADM);
route('/admin/lessons/:id', adm.lessonsPage, { ...ADM, roles: ['super_admin', 'admin', 'teacher'] });
route('/admin/questions/:id', adm.questionsPage, { ...ADM, roles: ['super_admin', 'admin', 'teacher'] });
route('/admin/course-students/:id', adm.courseStudents, { ...ADM, roles: ['super_admin', 'admin', 'teacher'] });
route('/admin/results', adm.resultsPage, { ...ADM, roles: ['super_admin', 'admin', 'teacher'] });
route('/admin/:section', adm.adminSection, ADM);

function lockScreen() {
  put($('#app'), html`<div class="auth-page"><div class="card auth-card pad center">${logoMark('lg')}<h1 class="mt">অ্যাপ লক করা আছে</h1>
    <p class="muted">চালিয়ে যেতে আপনার ফিঙ্গারপ্রিন্ট / ফেস / স্ক্রিন লক দিয়ে যাচাই করুন।</p>
    <button class="btn primary block" id="unlock">${icon('fingerprint', 20)} আনলক করুন</button>
    <button class="btn ghost block mt" id="out">অন্য অ্যাকাউন্টে লগইন</button></div></div>`);
  $('#unlock').addEventListener('click', async () => {
    try { await bioVerify(); startRouter(); } catch { toast('যাচাই করা যায়নি।', 'err'); }
  });
  $('#out').addEventListener('click', async () => { await signOut(); startRouter(); });
}

async function boot() {
  const urlErr = new URLSearchParams(location.search).get('error_description');
  if (!configured) { startRouterSetup(); return; }
  try {
    await initBackend();
  } catch (e) {
    console.error(e);
    put($('#app'), html`<div class="center-screen"><h2>সংযোগ করা যায়নি</h2><p class="muted">ইন্টারনেট সংযোগ পরীক্ষা করে আবার চেষ্টা করুন।</p><button class="btn primary" onclick="location.reload()">রিলোড</button></div>`);
    return;
  }
  applyBranding();
  window.addEventListener('hashchange', () => setTimeout(ext.refreshBadge, 500));
  onAuth((evt) => {
    resetShell(); setTimeout(refreshAdminBadges, 1200);
    if (evt === 'signed_out') { ext.stopRealtime(); return navigate('/'); }
    if (isSuspended()) return suspendedScreen();
    const p = (location.hash.slice(1) || '/').split('?')[0];
    if (['/', '/login', '/register', '/forgot'].includes(p)) navigate(isStaff() ? '/admin' : '/home'); else render();
  });
  if (isSuspended()) suspendedScreen();
  else if (state.session && bioEnabledFor(state.session.user.id) && !isUnlocked(state.session.user.id)) lockScreen();
  else { startRouter(); setTimeout(ext.refreshBadge, 800); startAdminBadges(); }
  if (urlErr) setTimeout(() => toast(urlErr.replace(/\+/g, ' '), 'err'), 400);
}

async function applyBranding() {
  try {
    const b = await getSetting('branding'); const r = document.documentElement.style;
    if (/^#[0-9a-f]{6}$/i.test(b.primary || '')) { r.setProperty('--p600', b.primary); r.setProperty('--p700', b.primary); }
    if (/^#[0-9a-f]{6}$/i.test(b.dark || '')) { r.setProperty('--p900', b.dark); r.setProperty('--p800', b.dark); }
    if (b.site_name) document.title = (b.tagline && b.tag_title !== false) ? `${b.site_name} | ${b.tagline}` : b.site_name;
    if (b.favicon_url && /^https:\/\//.test(b.favicon_url)) { let l = document.querySelector('link[rel~=icon]'); if (!l) { l = document.createElement('link'); l.rel = 'icon'; document.head.appendChild(l); } l.href = b.favicon_url; }
  } catch { /* defaults stay */ }
}
function suspendedScreen() {
  put($('#app'), html`<div class="auth-page"><div class="card auth-card pad center">${logoMark('lg')}<h1 class="mt">অ্যাকাউন্ট সাময়িকভাবে বন্ধ</h1>
    <p class="muted">আপনার অ্যাকাউন্টটি সাসপেন্ড করা হয়েছে। বিস্তারিত জানতে সাপোর্টের সাথে যোগাযোগ করুন।</p><button class="btn primary block" id="so">লগআউট</button></div></div>`);
  $('#so').addEventListener('click', async () => { await signOut(); location.hash = '#/'; location.reload(); });
}
const isSuspended = () => state.profile?.status === 'suspended';

function startRouterSetup() { pub.setupScreen({ root: $('#app') }); }

boot();
