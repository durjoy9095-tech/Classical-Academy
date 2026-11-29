// TEST-ONLY in-memory stand-in for @supabase/supabase-js (used by tests/smoke.cjs; not shipped to production pages).
const uuid = () => crypto.randomUUID();
const now = () => new Date().toISOString();
const iso = (ms) => new Date(Date.now() + ms).toISOString();
const S = {};
const ID = { student: uuid(), admin: uuid(), teacher: uuid() };
const T = { t1: uuid(), c_free: uuid(), c_paid: uuid(), p_book: uuid(), p_course: uuid(), sub: uuid(), ex: uuid(), q1: uuid(), q2: uuid(), q3: uuid(), book: uuid(), ex2: uuid() };
S.profiles = [
  { id: ID.student, full_name: 'রহিম উদ্দিন', username: 'rahim', email: 'student@test.com', mobile: '01712345678', class_level: 9, group_name: 'science', role: 'student', avatar_url: null, created_at: now() },
  { id: ID.admin, full_name: 'সুপার অ্যাডমিন', username: 'boss', email: 'admin@test.com', mobile: '01800000000', class_level: null, group_name: null, role: 'super_admin', avatar_url: null, created_at: now() },
  { id: ID.teacher, full_name: 'করিম স্যার', username: 'karim', email: 'teacher@test.com', mobile: null, class_level: null, group_name: null, role: 'teacher', avatar_url: null, created_at: now() },
];
S.subjects = [{ id: T.sub, name: 'গণিত', class_level: 9, created_at: now() }];
S.teachers = [{ id: T.t1, profile_id: ID.teacher, full_name: 'করিম স্যার', subject: 'গণিত', qualification: 'এমএসসি', experience: '৫ বছর', bio: 'অভিজ্ঞ শিক্ষক', sort_order: 0, created_at: now(), avatar_url: null }];
S.courses = [
  { id: T.c_free, title: 'বীজগণিত ফ্রি', description: 'ডেস্ক', class_level: 9, group_name: null, subject_id: T.sub, teacher_id: T.t1, price: 0, featured: true, is_published: true, created_at: now() },
  { id: T.c_paid, title: 'জ্যামিতি প্রিমিয়াম', description: '', class_level: 9, group_name: 'science', subject_id: T.sub, teacher_id: T.t1, price: 500, featured: false, is_published: true, created_at: now() },
];
S.lessons = [
  { id: uuid(), course_id: T.c_free, title: 'পাঠ ১', kind: 'video', video_url: 'https://youtu.be/dQw4w9WgXcQ', position: 1, is_preview: false, created_at: now() },
  { id: uuid(), course_id: T.c_free, title: 'লাইভ ক্লাস', kind: 'live', video_url: 'https://meet.google.com/x', live_at: iso(3600e3), position: 2, is_preview: false, created_at: now() },
];
S.products = [
  { id: T.p_book, title: 'গাইড বই', kind: 'pdf', price: 200, is_published: true, file_path: 'x.pdf', course_id: null, created_at: now() },
  { id: T.p_course, title: 'জ্যামিতি প্রিমিয়াম', kind: 'course', price: 500, is_published: true, course_id: T.c_paid, created_at: now() },
];
S.books = [{ id: T.book, title: 'ফ্রি বই', author: 'লেখক', class_level: 9, subject_id: T.sub, file_path: 'b.pdf', is_published: true, created_at: now() }];
S.announcements = [{ id: uuid(), title: 'ভর্তি চলছে', body: 'নতুন ব্যাচ', is_published: true, created_at: now() }];
S.site_settings = [{ key: 'welcome', value: { hero_title: 'ক্লাসিক্যাল একাডেমি', hero_subtitle: 'সাবটাইটেল', intro: 'পরিচিতি', video_urls: ['https://youtu.be/dQw4w9WgXcQ'], youtube_channel_url: 'https://youtube.com/@x', contact_phone: '017' } },
  { key: 'payment', value: { bkash: '01711111111', note: 'টাকা পাঠান' } }];
S.exams = [
  { id: T.ex, title: 'গণিত মডেল টেস্ট', class_level: 9, group_name: null, subject_id: T.sub, kind: 'mixed', start_at: null, end_at: null, duration_minutes: 30, total_marks: 6, pass_marks: 3, is_published: true, created_by: ID.admin, created_at: now() },
];
S.questions = [
  { id: T.q1, exam_id: T.ex, kind: 'mcq', body: '২+২=?', options: ['৩', '৪', '৫'], correct_index: 1, marks: 1, position: 1 },
  { id: T.q2, exam_id: T.ex, kind: 'mcq', body: '৩×৩=?', options: ['৬', '৯'], correct_index: 1, marks: 2, position: 2 },
  { id: T.q3, exam_id: T.ex, kind: 'written', body: 'পিথাগোরাসের উপপাদ্য লিখ।', options: null, correct_index: null, marks: 3, position: 3 },
];
['enrollments', 'lesson_progress', 'cart_items', 'orders', 'order_items', 'payments', 'bookmarks', 'exam_attempts', 'support_requests', 'devices', 'activity_log'].forEach((t) => { S[t] = []; });
S.notifications = [{ id: uuid(), user_id: ID.student, title: 'পরীক্ষার ফল প্রকাশিত', body: 'দেখুন', kind: 'exam', link: '/exams', read_at: null, created_at: now() }];
S.inbox_messages = [{ id: uuid(), title: 'স্বাগতম বার্তা', body: 'ক্লাস শুরু সোমবার', audience: 'all', class_level: null, user_id: null, created_at: now() }];
S.faqs = [{ id: uuid(), kind: 'faq', question: 'কীভাবে ভর্তি হব?', answer: 'কোর্স পেজে যান', position: 1, is_published: true, created_at: now() }];
S.menu_items = [{ id: uuid(), menu: 'website', label: 'কোর্স', path: '/courses', position: 1, visible: true, created_at: now() }];
['inbox_reads', 'free_trials', 'content_reports', 'course_reviews', 'moderation_actions', 'banners', 'campaigns', 'referrals', 'ai_messages', 'feedbacks', 'batches', 'question_bank', 'audit_log', 'product_categories', 'promo_codes'].forEach((t) => { S[t] ||= []; });
globalThis.__DB = S; globalThis.__IDS = { ...ID, ...T };

let session = null; const subs = [];
const emit = (e) => subs.forEach((f) => f(e, session));
const FK = { teacher: 'teacher_id', subject: 'subject_id', course: 'course_id', product: 'product_id', exam: 'exam_id', student: 'user_id', order: 'order_id', profile: 'profile_id', orders: 'order_id', teachers: 'teacher_id', subjects: 'subject_id', products: 'product_id', courses: 'course_id' };
const singular = (t) => t.replace(/ies$/, 'y').replace(/s$/, '');
const parseSel = (sel) => {
  const out = []; if (!sel) return out; let depth = 0, cur = '';
  const parts = []; for (const ch of sel) { if (ch === '(') depth++; if (ch === ')') depth--; if (ch === ',' && !depth) { parts.push(cur); cur = ''; } else cur += ch; } parts.push(cur);
  for (const p of parts.map((s) => s.trim())) { const m = p.match(/^(?:(\w+):)?(\w+)(?:!\w+)?\((.*)\)$/s); if (m) out.push({ alias: m[1] || m[2], table: m[2], sub: m[3] }); }
  return out;
};
const embed = (table, row, sel) => {
  const r = { ...row };
  for (const e of parseSel(sel)) {
    const tgt = S[e.table] || [];
    const fk = [FK[e.alias] , e.alias + '_id', singular(e.table) + '_id', 'user_id'].find((k) => k && k in row && row[k] !== undefined);
    if (fk && row[fk] !== undefined && tgt.some((t) => t.id === row[fk])) { const o = tgt.find((t) => t.id === row[fk]); r[e.alias] = embed(e.table, o, e.sub); }
    else if (tgt.length && (singular(table) + '_id') in (tgt[0] || {})) r[e.alias] = tgt.filter((t) => t[singular(table) + '_id'] === row.id).map((t) => embed(e.table, t, e.sub));
    else r[e.alias] = e.table.endsWith('s') && !(fk) && tgt.some((t) => (singular(table) + '_id') in t) ? [] : null;
  }
  return r;
};
const rpcs = {
  username_available: ({ p_username }) => !S.profiles.some((p) => p.username === p_username.toLowerCase()),
  start_exam: ({ p_exam }) => { let a = S.exam_attempts.find((x) => x.exam_id === p_exam && x.user_id === session.user.id);
    if (!a) { a = { id: uuid(), exam_id: p_exam, user_id: session.user.id, started_at: now(), submitted_at: null, answers: {}, mcq_score: null, written_score: null, total_score: 0, status: 'in_progress' }; S.exam_attempts.push(a); }
    return { attempt: a, duration_minutes: 30, server_now: now() }; },
  submit_exam: ({ p_attempt, p_answers }) => { const a = S.exam_attempts.find((x) => x.id === p_attempt); let sc = 0;
    S.questions.filter((q) => q.exam_id === a.exam_id && q.kind === 'mcq').forEach((q) => { if (p_answers[q.id] === q.correct_index) sc += q.marks; });
    Object.assign(a, { answers: p_answers, submitted_at: now(), mcq_score: sc, written_score: null, total_score: sc, status: 'submitted' }); return a; },
  exam_review: ({ p_attempt }) => { const a = S.exam_attempts.find((x) => x.id === p_attempt); return S.questions.filter((q) => q.exam_id === a.exam_id); },
  checkout: ({ p_method, p_trx, p_phone }) => { const uid_ = session.user.id; const items = S.cart_items.filter((c) => c.user_id === uid_);
    const total = items.reduce((s, c) => s + S.products.find((p) => p.id === c.product_id).price * c.qty, 0);
    const o = { id: uuid(), user_id: uid_, total, status: 'pending', payment_method: p_method, created_at: now() }; S.orders.push(o);
    items.forEach((c) => S.order_items.push({ id: uuid(), order_id: o.id, product_id: c.product_id, price: S.products.find((p) => p.id === c.product_id).price, qty: c.qty }));
    S.payments.push({ id: uuid(), order_id: o.id, user_id: uid_, amount: total, method: p_method, trx_id: p_trx, sender_number: p_phone, status: 'pending', created_at: now() });
    S.cart_items = S.cart_items.filter((c) => c.user_id !== uid_); return o.id; },
  staff_enroll: ({ p_user, p_course, p_batch, p_installments }) => { S.enrollments.push({ id: uuid(), user_id: p_user, course_id: p_course, batch_id: p_batch, installments_total: p_installments || 0, installments_paid: p_installments ? 1 : 0, created_at: now() }); return null; },
  activate_trial: ({ p_user, p_course, p_days }) => { S.free_trials.push({ id: uuid(), user_id: p_user, course_id: p_course, starts_at: now(), expires_at: iso((p_days || 7) * 864e5), status: 'active', created_at: now() }); return null; },
  revoke_trial: ({ p_trial }) => { S.free_trials.find((t) => t.id === p_trial).status = 'revoked'; return null; },
  review_content: ({ p_table, p_id, p_status, p_note }) => { const r = S[p_table].find((x) => x.id === p_id); r.review_status = p_status; r.review_note = p_note; return null; },
  set_published: ({ p_table, p_id, p_on }) => { const r = S[p_table].find((x) => x.id === p_id); r.is_published = p_on; return null; },
  set_stock: ({ p_product, p_stock }) => { S.products.find((x) => x.id === p_product).stock = p_stock; return null; },
  confirm_order: ({ p_order }) => { S.orders.find((o) => o.id === p_order).status = 'paid'; return null; },
  reject_order: ({ p_order }) => { S.orders.find((o) => o.id === p_order).status = 'cancelled'; return null; },
};

class Q {
  constructor(table) { this.t = table; this.f = []; this.op = 'select'; this.sel = '*'; this.ord = null; this.lim = null; this.one = null; this.head = false; this.cnt = false; }
  select(s = '*', o = {}) { if (this.op === 'select') this.sel = s; this.head = !!o.head; this.cnt = !!o.count; this.ret = true; return this; }
  eq(k, v) { this.f.push((r) => k.includes('.') ? r[k.split('.')[0]]?.[k.split('.')[1]] === v : r[k] === v); return this; }
  neq(k, v) { this.f.push((r) => r[k] !== v); return this; }
  in(k, v) { this.f.push((r) => v.includes(r[k])); return this; }
  gte(k, v) { this.f.push((r) => r[k] >= v); return this; }
  gt(k, v) { this.f.push((r) => r[k] > v); return this; }
  or() { return this; }
  order(c, o = {}) { this.ord = [c, o.ascending !== false]; return this; }
  limit(n) { this.lim = n; return this; }
  maybeSingle() { this.one = 'maybe'; return this; }
  single() { this.one = 'single'; return this; }
  insert(v) { this.op = 'insert'; this.v = v; return this; }
  update(v) { this.op = 'update'; this.v = v; return this; }
  upsert(v, o) { this.op = 'upsert'; this.v = v; this.oc = o?.onConflict; return this; }
  delete() { this.op = 'delete'; return this; }
  then(res, rej) { try { res(this.run()); } catch (e) { rej ? rej(e) : res({ data: null, error: e }); } }
  run() {
    const tbl = S[this.t] ||= []; let data;
    const match = (r) => this.f.every((f) => f(embed(this.t, r, this.sel)));
    if (this.op === 'insert') { const rows = [].concat(this.v).map((r) => ({ id: uuid(), created_at: now(), ...r })); tbl.push(...rows); data = rows; }
    else if (this.op === 'upsert') { const rows = [].concat(this.v); data = rows.map((r) => { const keys = this.oc ? this.oc.split(',') : (this.t === 'site_settings' ? ['key'] : this.t === 'cart_items' ? ['user_id', 'product_id'] : this.t === 'lesson_progress' ? ['user_id', 'lesson_id'] : this.t === 'bookmarks' ? ['user_id', 'item_type', 'item_id'] : ['id']);
      const ex = tbl.find((x) => keys.every((k) => x[k] === r[k])); if (ex) { Object.assign(ex, r); return ex; } const n = { id: uuid(), ...r }; tbl.push(n); return n; }); }
    else if (this.op === 'update') { data = tbl.filter(match); data.forEach((r) => Object.assign(r, this.v)); }
    else if (this.op === 'delete') { data = tbl.filter(match); S[this.t] = tbl.filter((r) => !data.includes(r)); }
    else {
      data = tbl.filter(match).map((r) => embed(this.t, r, this.sel));
      if (this.t === 'questions_public') { data = S.questions.filter(match).map(({ correct_index, ...x }) => x); }
      if (this.ord) data.sort((a, b) => (a[this.ord[0]] > b[this.ord[0]] ? 1 : a[this.ord[0]] < b[this.ord[0]] ? -1 : 0) * (this.ord[1] ? 1 : -1));
      if (this.lim) data = data.slice(0, this.lim);
    }
    if (this.head) return { data: null, count: data.length, error: null };
    if (this.one) { if (!data.length && this.one === 'single') return { data: null, error: { message: 'no rows' } }; return { data: data[0] || null, error: null }; }
    return { data, count: data.length, error: null };
  }
}
const mkUser = (p) => ({ id: p.id, email: p.email, last_sign_in_at: now(), identities: [{}] });
export function createClient() {
  const stored = localStorage.getItem('mock_session'); if (stored) session = JSON.parse(stored);
  return {
    from: (t) => new Q(t),
    rpc: async (fn, args) => { try { return { data: rpcs[fn](args || {}), error: null }; } catch (e) { return { data: null, error: e }; } },
    auth: {
      getSession: async () => ({ data: { session } }),
      onAuthStateChange: (cb) => { subs.push(cb); return { data: { subscription: { unsubscribe() {} } } }; },
      signInWithPassword: async ({ email, password }) => { const p = S.profiles.find((x) => x.email === email); if (!p || password !== 'password123') return { data: {}, error: { message: 'Invalid login credentials' } };
        session = { user: mkUser(p) }; localStorage.setItem('mock_session', JSON.stringify(session)); emit('SIGNED_IN'); return { data: { session }, error: null }; },
      signUp: async ({ email, options }) => { if (S.profiles.some((p) => p.email === email)) return { data: { user: { identities: [] } }, error: null };
        S.profiles.push({ id: uuid(), email, role: 'student', created_at: now(), ...options.data }); return { data: { user: { identities: [{}] }, session: null }, error: null }; },
      signOut: async () => { session = null; localStorage.removeItem('mock_session'); emit('SIGNED_OUT'); return { error: null }; },
      resend: async () => ({ error: null }), resetPasswordForEmail: async () => ({ error: null }), updateUser: async () => ({ error: null }), signInWithOAuth: async () => ({ error: null }), verifyOtp: async () => ({ error: { message: 'bad' } }), setSession: async () => ({ error: null }),
    },
    functions: { invoke: async () => ({ data: null, error: { message: 'Failed to send a request to the Edge Function' } }) },
    channel: () => { const c = { on: () => c, subscribe: () => c }; return c; }, removeChannel: () => {},
    storage: { from: () => ({ upload: async () => ({ error: null }), getPublicUrl: (p) => ({ data: { publicUrl: 'https://x.supabase.co/' + p } }), createSignedUrl: async (p) => ({ data: { signedUrl: 'https://x.supabase.co/signed/' + p }, error: null }) }) },
  };
}
