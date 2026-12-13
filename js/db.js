// Supabase client, auth/session state and small data helpers.
import { SUPABASE_URL, SUPABASE_ANON_KEY } from './config.js';
import { deviceLabel } from './lib.js';

const SDK = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/+esm';
export const configured = /^https:\/\/\S+$/.test(SUPABASE_URL) && !SUPABASE_URL.includes('YOUR_')
  && SUPABASE_ANON_KEY.length > 40 && !SUPABASE_ANON_KEY.includes('YOUR_');

export let sb = null;
export const state = { session: null, profile: null };
// Switch-offs set by the Super Admin for the signed-in staff role ({perm_key: boolean}); null = no restriction
export const perms = { map: null };
// Mobile-number verification settings (site_settings.phone_verify). active = students must verify a number via Telegram.
export const pv = { active: false, clientId: '' };
export async function loadPv() {
  try {
    const { data } = await sb.from('site_settings').select('value').eq('key', 'phone_verify').maybeSingle();
    const v = data?.value || {};
    pv.clientId = /^\d{3,20}$/.test(String(v.tg_client_id || '')) ? String(v.tg_client_id) : '';
    pv.active = !!pv.clientId && v.required !== false;
    pv.available = !!pv.clientId;
  } catch { pv.active = false; pv.clientId = ''; pv.available = false; }
  return pv;
}
const listeners = new Set();
export const onAuth = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
const emit = (evt) => listeners.forEach((f) => f(evt));

export async function initBackend() {
  if (!configured) return false;
  const { createClient } = await import(SDK);
  sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    // PKCE keeps the URL hash free for our #/ router (email links return ?code=...).
    auth: { flowType: 'pkce', persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
  });
  // Subscribe BEFORE reading the session so PASSWORD_RECOVERY / SIGNED_IN fired while the
  // client exchanges the ?code= from an email link are not missed.
  sb.auth.onAuthStateChange((evt, session) => {
    state.session = session;
    // Never await Supabase calls inside this callback (deadlock) - defer.
    setTimeout(async () => {
      if (evt === 'PASSWORD_RECOVERY') { if (!location.hash.startsWith('#/profile/security')) location.hash = '#/reset-password'; return; }   // the in-app "change password" page verifies its own email code
      if (evt === 'SIGNED_OUT') { state.profile = null; emit('signed_out'); return; }
      if (evt === 'SIGNED_IN' && session && state.profile?.id !== session.user.id) {
        await loadProfile(); registerDevice(); emit('signed_in');
      }
    }, 0);
  });
  const { data } = await sb.auth.getSession();
  state.session = data.session;
  if (state.session) await loadProfile();
  // tidy ?code=... left by the PKCE redirect
  if (location.search) history.replaceState(null, '', location.pathname + location.hash);
  if (state.profile) registerDevice();
  return true;
}

export async function loadProfile() {
  if (!state.session) { state.profile = null; return null; }
  for (let i = 0; i < 3; i++) {                       // the signup trigger may lag a moment
    const { data } = await sb.from('profiles').select('*').eq('id', state.session.user.id).maybeSingle();
    if (data) { state.profile = data; await loadPerms(data); await loadPv(); return data; }
    await new Promise((r) => setTimeout(r, 500));
  }
  state.profile = null; return null;
}

async function loadPerms(p) {
  perms.map = null;
  if (!p || !['admin', 'moderator', 'teacher'].includes(p.role)) return;
  try {
    const { data, error } = await sb.from('role_permissions').select('perm,allowed').eq('role', p.role);
    if (!error && data && data.length) perms.map = Object.fromEntries(data.map((r) => [r.perm, r.allowed]));
  } catch { /* table not installed yet -> no restriction */ }
}
export const refreshPerms = () => loadPerms(state.profile);

export const uid = () => state.session?.user?.id;
export const role = () => state.profile?.role || null;
export const isStaff = () => ['super_admin', 'admin', 'moderator', 'teacher'].includes(role());
export const isAdminUp = () => ['super_admin', 'admin'].includes(role());

export async function signOut() {
  await sb.auth.signOut();
  state.session = null; state.profile = null;
}

// ---------- device + activity ----------
export function deviceId() {
  let id = localStorage.getItem('ca_device_id');
  if (!id) { id = crypto.randomUUID(); localStorage.setItem('ca_device_id', id); }
  return id;
}
export async function registerDevice() {
  if (!uid()) return;
  await sb.from('devices').upsert(
    { user_id: uid(), device_id: deviceId(), label: deviceLabel(), last_seen: new Date().toISOString() },
    { onConflict: 'user_id,device_id' });
}
export function logActivity(action, meta = {}) {
  if (!uid()) return;
  sb.from('activity_log').insert({ user_id: uid(), action, meta }).then(() => {}, () => {});
}

// ---------- settings ----------
export async function getSetting(key) {
  const { data } = await sb.from('site_settings').select('value').eq('key', key).maybeSingle();
  return data?.value || {};
}

// ---------- storage ----------
const safeName = (n) => n.toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '') || 'file';
/** Upload a File. Public buckets return a public URL, the private bucket returns the object path. */
export async function uploadFile(bucket, file, folder = '') {
  const path = `${folder ? folder + '/' : ''}${Date.now()}-${safeName(file.name)}`;
  const MB = file.size / 1048576;
  if (MB > 50) throw new Error(`ফাইলটি ${Math.ceil(MB)} MB — ৫০ MB-এর বেশি আপলোড করা যায় না। ফাইল ছোট (কমপ্রেস) করে আবার দিন।`);
  // read the file into memory first: files picked from Drive / a cloud "Documents" provider often cannot be streamed by the browser
  let body;
  try { body = new Blob([await file.arrayBuffer()], { type: file.type || 'application/octet-stream' }); }
  catch { throw new Error('ফাইলটি পড়া যাচ্ছে না। ফাইলটি আগে ফোন/ট্যাবলেটে ডাউনলোড করে (Drive বা অনলাইন থেকে সরাসরি নয়) আবার বাছুন।'); }
  let error;
  try { ({ error } = await sb.storage.from(bucket).upload(path, body, { upsert: false, contentType: file.type || undefined })); }
  catch (e) { error = e; }
  if (error) {
    if (/Failed to fetch|NetworkError|network|load failed/i.test(String(error.message || error)))
      throw new Error(`ফাইল (${MB.toFixed(1)} MB) আপলোড মাঝপথে থেমে গেছে। নেট ধীর হলে বড় ফাইল আটকে যায় — ওয়াইফাইয়ে বা ফাইল ছোট করে আবার চেষ্টা করুন।`);
    throw error;
  }
  return bucket === 'private-files' ? path : sb.storage.from(bucket).getPublicUrl(path).data.publicUrl;
}
export async function signedUrl(path, secs = 3600, download) {
  const { data, error } = await sb.storage.from('private-files').createSignedUrl(path, secs, download ? { download } : undefined);
  if (error) throw error;
  return data.signedUrl;
}

// ---------- bookmarks ----------
export async function getBookmarkSet() {
  const { data } = await sb.from('bookmarks').select('item_type,item_id').eq('user_id', uid());
  return new Set((data || []).map((b) => `${b.item_type}:${b.item_id}`));
}
export async function toggleBookmark(type, id, on) {
  if (on) {
    const { error } = await sb.from('bookmarks').upsert({ user_id: uid(), item_type: type, item_id: id });
    if (error) throw error;
  } else {
    const { error } = await sb.from('bookmarks').delete().eq('user_id', uid()).eq('item_type', type).eq('item_id', id);
    if (error) throw error;
  }
}

/** Server-side search of people (works however many users there are): name, username, email or mobile (017…, +88017…, Bangla digits all accepted). */
export async function searchProfiles(q, { role = null, limit = 100 } = {}) {
  let x = String(q || '').replace(/[০-৯]/g, (d) => '০১২৩৪৫৬৭৮৯'.indexOf(d)).replace(/[,()*%\\"'`;]/g, ' ').trim().replace(/\s+/g, ' ');
  let query = sb.from('profiles').select('id,full_name,username,email,mobile,role,class_level,group_name,avatar_url,created_at,status,mobile_verified').order('created_at', { ascending: false }).limit(limit);
  if (role) query = query.eq('role', role);
  if (x) {
    let ph = x.replace(/[\s-]/g, '').replace(/^\+/, '');
    if (/^\d+$/.test(ph)) { if (/^8801\d{9}$/.test(ph)) ph = ph.slice(2); else if (/^1\d{9}$/.test(ph)) ph = '0' + ph; } else ph = x;
    query = query.or(`full_name.ilike.%${x}%,username.ilike.%${x}%,email.ilike.%${x}%,mobile.ilike.%${ph}%`);
  }
  const { data, error } = await query; if (error) throw error; return data || [];
}
