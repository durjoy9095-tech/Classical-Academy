// Smoke test: boots the real app in Chromium against an in-memory Supabase mock.
const { chromium } = require('playwright');
const fs = require('fs');
const BASE = 'http://localhost:8099';
const mock = fs.readFileSync(__dirname + '/mock-supabase.js', 'utf8');
const cfg = `export const SUPABASE_URL='https://test.supabase.co';export const SUPABASE_ANON_KEY='${'k'.repeat(60)}';export const ENABLE_GOOGLE=true;`;
const errors = []; let fails = 0;
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 420, height: 800 } }); const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|net::ERR/.test(m.text())) errors.push('console: ' + m.text()); });
  await page.route('**/js/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: cfg }));
  await page.route('**/cdn.jsdelivr.net/**', (r) => r.fulfill({ contentType: 'text/javascript', body: mock }));
  await page.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());
  const go = async (h) => { await page.goto(BASE + '/#' + h); await page.waitForTimeout(350); };
  const text = () => page.locator('body').innerText();
  const has = async (s, m) => ok((await text()).includes(s), m || `page has "${s}"`);

  await page.goto(BASE + '/'); await page.waitForTimeout(600);
  await has('বীজগণিত ফ্রি', 'welcome: featured course'); await has('করিম স্যার', 'welcome: teacher'); await has('ভর্তি চলছে', 'welcome: announcement'); await has('© ২০২৬ Classical Academy', 'footer');
  await go('/register'); await page.click('button[type=submit]'); await has('পূর্ণ নাম লিখুন', 'register validation');
  await go('/home'); await has('লগইন', 'guard redirects to login');
  await page.fill('#email', 'student@test.com'); await page.fill('#password', 'wrong'); await page.click('button[type=submit]'); await page.waitForTimeout(300); await has('সঠিক নয়', 'bad login error');
  await page.fill('#password', 'password123'); await page.click('button[type=submit]'); await page.waitForTimeout(700);
  await has('স্বাগতম, রহিম উদ্দিন', 'student dashboard'); ok((await page.locator('.bottom-nav a').count()) === 6, '6 bottom nav buttons');
  
  await go('/courses?tab=all'); await has('বীজগণিত ফ্রি', 'courses list');
  const free = await page.evaluate(() => globalThis.__IDS); 
  await go('/course/' + (await page.evaluate(() => document.querySelector('a[href^="#/course/"]')?.getAttribute('href').split('/').pop() || '')));
  await page.waitForTimeout(300);
  if (await page.locator('#enroll').count()) { await page.click('#enroll'); await page.waitForTimeout(600); }
  await has('পাঠসমূহ', 'course detail'); await has('পাঠ ১', 'lesson list');
  await go('/store'); await has('গাইড বই', 'store');
  await page.click('a[href^="#/store/"]'); await page.waitForTimeout(300); await page.click('#now'); await page.waitForTimeout(500); await has('আমার কার্ট', 'cart');
  await page.fill('input[name=trx]', 'ABC123'); await page.click('#co button[type=submit]'); await page.waitForTimeout(600); await has('অর্ডার গ্রহণ', 'order confirmation');
  await go('/library'); await has('ফ্রি বই', 'library');
  await go('/exams'); await has('গণিত মডেল টেস্ট', 'exams list');
  await page.click('a[href^="#/exam/"]'); await page.waitForTimeout(300); await page.click('#go'); await page.waitForTimeout(600);
  await has('২+২=?', 'exam question'); await page.locator('input[type=radio]').nth(1).check(); await page.locator('textarea').fill('উত্তর');
  await page.click('#exam button[type=submit]'); await page.waitForTimeout(300); await page.click('[data-yes]'); await page.waitForTimeout(700);
  await has('মূল্যায়ন', 'result pending written'); await go('/exams?tab=history'); await has('গণিত মডেল টেস্ট', 'history'); await go('/exams?tab=perf');
  for (const p of ['/profile', '/profile/edit', '/profile/security', '/profile/bookmarks', '/profile/devices', '/profile/activity', '/profile/orders', '/profile/support', '/profile/doubt', '/profile/offline', '/profile/biometric', '/profile/ai-tutor']) { await go(p); ok((await text()).length > 40, 'renders ' + p); }
  // ---- phase-2 student features
  await go('/notifications'); await has('পরীক্ষার ফল প্রকাশিত', 'notifications list'); await go('/inbox'); await has('ক্লাস শুরু সোমবার', 'message box (one-way)');
  await go('/faq'); await has('কীভাবে ভর্তি হব?', 'faq page'); await go('/profile/feedback'); await has('মতামত', 'feedback page');
  await go('/profile/ai-tutor'); await page.fill('textarea[name=m]', 'সূত্র কী?'); await page.click('#f button[type=submit]'); await page.waitForTimeout(500); await has('এখন চালু নেই', 'AI tutor degrades gracefully without edge function');
  await go('/profile/doubt'); await page.fill('input[name=subject]', 'সেট'); await page.fill('textarea[name=message]', 'বুঝিনি'); await page.click('#f button[type=submit]'); await page.waitForTimeout(500);
  ok((await page.evaluate(() => globalThis.__DB.support_requests.filter((r) => r.kind === 'doubt' && r.class_level === 9).length)) === 1, 'doubt saved with class level');
  await go('/'); await has('কোর্স', 'website menu item on welcome');
  await go('/admin'); await has('হোম', 'student blocked from admin (redirected home)');
  await go('/profile'); await page.click('#out'); await page.click('[data-yes]'); await page.waitForTimeout(500);
  await go('/login'); await page.fill('#email', 'admin@test.com'); await page.fill('#password', 'password123'); await page.click('button[type=submit]'); await page.waitForTimeout(700);
  await has('সুপার অ্যাডমিন', 'admin dashboard');
  for (const s of ['users', 'teachers', 'subjects', 'courses', 'exams', 'results', 'books', 'products', 'orders', 'payments', 'announcements', 'support', 'welcome', 'settings', 'batches', 'videos', 'enrollment', 'trials', 'subscriptions', 'review', 'qbank', 'inbox', 'moderation', 'storeops', 'marketing', 'menus', 'misc', 'reports', 'activity', 'audit', 'roles', 'branding', 'health']) { await go('/admin/' + s); await page.waitForTimeout(250); ok((await text()).length > 40 && !(await text()).includes('দুঃখিত') && (await page.locator('main .alert.err, #app .alert.err').count()) === 0, 'admin ' + s); }
  // ---- phase-2 admin flows
  await go('/admin/inbox'); await page.selectOption('#aud', 'class'); await page.fill('input[name=title]', 'নোটিশ ১'); await page.fill('textarea[name=body]', 'বিস্তারিত'); await page.click('#f button[type=submit]'); await page.waitForTimeout(500);
  ok((await page.evaluate(() => globalThis.__DB.inbox_messages.some((m) => m.title === 'নোটিশ ১' && m.audience === 'class'))), 'staff inbox message created');
  await go('/admin/trials'); await page.fill('[data-sp]', 'রহিম'); await page.click('[data-spb]'); await page.waitForTimeout(300); await page.click('[data-pick]'); await page.waitForTimeout(200);
  await page.selectOption('#course', { index: 1 }); await page.click('#go'); await page.waitForTimeout(500); await has('চালু', 'trial activated and listed');
  await go('/admin/menus'); await page.click('#add'); await page.waitForTimeout(300); await page.keyboard.press('Escape');
  await go('/admin/lessons/' + (await page.evaluate(() => globalThis.__IDS.c_free))); await page.waitForTimeout(300); await has('পাঠ ১', 'lessons page lists lessons');
  await go('/admin/orders'); await page.click('[data-s=""]'); await page.waitForTimeout(200); 
  await go('/admin/courses'); await page.click('#add'); await page.waitForTimeout(500); await has('নতুন যোগ করুন', 'course form opens'); await page.keyboard.press('Escape');
  const eid = await page.evaluate(() => 0); 
  console.log('\nErrors:', errors.length ? '\n' + errors.join('\n') : 'none');
  ok(errors.length === 0, 'no JS errors'); await b.close(); process.exit(fails ? 1 : 0);
})();
