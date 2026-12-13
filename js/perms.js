// Role -> permission matrix. The DEFAULTS mirror what the database rules (RLS) already allow.
// The Super Admin can only SWITCH OFF a permission a role normally has (never grant more than RLS allows),
// and a page stays open to a role if at least one permission that covers it is still on.
// def = [admin, moderator, teacher]; pages = admin-panel sections (keys of /admin/<key>) the permission covers.
export const PERMS = [
  { k: 'users_view',  label: 'ব্যবহারকারী দেখা / খোঁজা',            def: [1, 1, 1], pages: ['users', 'teachers'] },
  { k: 'role_change', label: 'ভূমিকা পরিবর্তন (অ্যাডমিন নিয়োগ)',     def: [0, 0, 0], pages: [] },
  { k: 'user_suspend', label: 'ব্যবহারকারী সাসপেন্ড / সক্রিয়',      def: [1, 0, 0], pages: [] },
  { k: 'own_content', label: 'নিজের কোর্স / পরীক্ষা / পাঠ',          def: [1, 0, 1], pages: ['courses', 'batches', 'videos', 'exams', 'qbank', 'results'] },
  { k: 'all_content', label: 'সব কোর্স / কনটেন্ট সম্পাদনা',          def: [1, 0, 0], pages: ['courses', 'batches', 'subjects', 'videos'] },
  { k: 'review',      label: 'কনটেন্ট রিভিউ ও প্রকাশ / লুকানো',      def: [1, 1, 0], pages: ['review', 'videos'] },
  { k: 'enroll',      label: 'ভর্তি, কিস্তি, ফ্রি ট্রায়াল',           def: [1, 1, 0], pages: ['enrollment', 'trials', 'subscriptions'] },
  { k: 'payments',    label: 'পেমেন্ট ও মূল্য দেখা/পরিবর্তন',         def: [1, 0, 0], pages: ['payments', 'orders'] },
  { k: 'stock',       label: 'স্টক ও অর্ডার অবস্থা',                  def: [1, 1, 0], pages: ['storeops'] },
  { k: 'promo',       label: 'প্রোমো কোড পরিবর্তন',                   def: [1, 0, 0], pages: ['marketing'] },
  { k: 'campaign',    label: 'ক্যাম্পেইন পাঠানো (অনুমোদনের পর)',      def: [1, 1, 0], pages: ['marketing'] },
  { k: 'inbox',       label: 'ওয়ান-ওয়ে ইনবক্স',                      def: [1, 1, 0], pages: ['inbox'] },
  { k: 'support',     label: 'সাপোর্ট টিকেট',                         def: [1, 1, 0], pages: ['support'] },
  { k: 'system',      label: 'ব্র্যান্ডিং, ওয়েলকাম এডিটর, সিস্টেম হেলথ', def: [0, 0, 0], pages: [] },
  { k: 'audit',       label: 'অডিট লগ',                               def: [1, 0, 0], pages: ['audit'] },
];
export const EDIT_ROLES = ['admin', 'moderator', 'teacher'];
const ALIAS = { 'revoke-access': 'users', 'completed-courses': 'courses', lessons: 'courses', 'course-students': 'courses', questions: 'exams' };

export const sectionOf = (path) => {
  const m = /^\/admin\/([^/?#]+)/.exec(path || ''); if (!m) return null;
  return ALIAS[m[1]] || m[1];
};
// can this (perm, role) cell be switched? only if the role has it by default AND it covers at least one page
export const toggleable = (perm, role) => { const i = EDIT_ROLES.indexOf(role); return i >= 0 && perm.def[i] === 1 && perm.pages.length > 0; };

// Extra permissions the Super Admin may GRANT (enforced in the database by migration_009). Everything else stays locked:
// role changes, suspending users, branding/system and editing other people's courses can never be granted.
export const GRANTS = { payments: ['moderator', 'teacher'], enroll: ['teacher'], stock: ['teacher'], promo: ['moderator', 'teacher'], campaign: ['teacher'], inbox: ['teacher'], support: ['teacher'], audit: ['moderator', 'teacher'], review: ['teacher'] };
export const grantable = (perm, role) => { const i = EDIT_ROLES.indexOf(role); return i >= 0 && perm.def[i] === 0 && !!GRANTS[perm.k]?.includes(role); };
// a page a role does not normally have, opened because the Super Admin granted a covering permission
export function pageGranted(path, role, map) {
  if (!map || role === 'super_admin') return false;
  const sec = sectionOf(path); if (!sec) return false;
  return PERMS.some((p) => p.pages.includes(sec) && grantable(p, role) && map[p.k] === true);
}

// map = { perm_key: boolean } saved for the signed-in role (null = nothing saved / feature not installed => no restriction)
export function pageBlocked(path, role, map) {
  if (!map || role === 'super_admin') return false;
  const sec = sectionOf(path); if (!sec) return false;
  const rel = PERMS.filter((p) => p.pages.includes(sec) && toggleable(p, role));
  if (!rel.length) return false;
  return rel.every((p) => map[p.k] === false);
}
