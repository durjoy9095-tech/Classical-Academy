// Mobile-number verification through Telegram (free — no SMS provider).
// Flow: button -> Telegram login (phone permission) -> back to /tg-callback.html -> #/tg-callback -> Edge Function `phone-verify`.
import { html, put, $, toast, btnBusy, logoMark, icon, bn } from '../lib.js';
import { sb, state, pv, loadPv, loadProfile, signOut } from '../db.js';
import { SUPABASE_URL, SUPABASE_ANON_KEY } from '../config.js';
import { navigate } from '../router.js';

const FLOW = 'tg_flow';
const FN = () => `${SUPABASE_URL.replace(/\/$/, '')}/functions/v1/phone-verify`;
const redirectUri = () => location.origin + location.pathname.replace(/[^/]*$/, '') + 'tg-callback.html';
const rand = (n = 32) => { const a = new Uint8Array(n); crypto.getRandomValues(a); return [...a].map((x) => 'abcdefghijklmnopqrstuvwxyz0123456789'[x % 36]).join(''); };
const b64u = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

// intent: 'verify' (logged-in student confirms the number on the profile) | 'reset' (forgot password)
export async function startTelegram(intent, next) {
  await loadPv();
  if (!pv.available) { toast('টেলিগ্রাম যাচাই এখনো চালু করা হয়নি। অ্যাডমিনকে জানান।', 'err'); return false; }
  const verifier = rand(64), state_ = rand(24);
  const challenge = b64u(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
  try { sessionStorage.setItem(FLOW, JSON.stringify({ state: state_, verifier, intent, next: next || '', t: Date.now() })); }
  catch { toast('ব্রাউজারে প্রাইভেট মোড বন্ধ করে আবার চেষ্টা করুন।', 'err'); return false; }
  const q = new URLSearchParams({ client_id: pv.clientId, redirect_uri: redirectUri(), response_type: 'code', scope: 'openid profile phone', state: state_, code_challenge: challenge, code_challenge_method: 'S256' });
  location.href = 'https://oauth.telegram.org/auth?' + q.toString();
  return true;
}

async function callFn(body) {
  const { data } = await sb.auth.getSession();
  const res = await fetch(FN(), { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: SUPABASE_ANON_KEY, Authorization: 'Bearer ' + (data.session?.access_token || SUPABASE_ANON_KEY) }, body: JSON.stringify(body) });
  const j = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, ...j };
}

const shell = (title, sub, body) => html`<div class="auth-page"><div class="card auth-card pad">
  <div class="brand-top"><a href="#/">${logoMark('lg')}</a><h1>${title}</h1>${sub ? html`<p class="muted">${sub}</p>` : ''}</div>${body}</div></div>`;

const TG = html`<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M9.6 15.6l-.4 4.2c.6 0 .9-.3 1.2-.6l2.9-2.7 6 4.4c1.1.6 1.9.3 2.2-1L23.9 4.5c.4-1.6-.6-2.3-1.7-1.9L1.3 10.7c-1.5.6-1.5 1.4-.3 1.8l5.4 1.7L19 6.3c.6-.4 1.2-.2.7.2z"/></svg>`;
export const telegramButton = (id, label = 'টেলিগ্রাম দিয়ে যাচাই করুন') => html`<button class="btn primary block" id="${id}" type="button">${TG} ${label}</button>`;

// ---------------------------------------------------------------- /verify-phone
export async function verifyPhone({ root, query }) {
  await loadPv();
  const p = state.profile;
  if (p?.mobile_verified || p?.role !== 'student') { return navigate(query?.next && query.next.startsWith('/') ? query.next : (p?.role === 'student' ? '/home' : '/admin')); }
  put(root, shell('মোবাইল নম্বর যাচাই', 'অ্যাকাউন্ট সুরক্ষিত রাখতে নম্বরটি যাচাই করুন', html`
    <div class="alert info mb"><b>${p?.mobile ? bn(p.mobile) : 'নম্বর নেই'}</b><br><span class="small">এই নম্বরটি আপনার প্রোফাইলে আছে।</span></div>
    ${!p?.mobile ? html`<a class="btn primary block" href="#/profile/edit">মোবাইল নম্বর যোগ করুন</a>` : pv.available ? html`
      ${telegramButton('tg-go')}
      <ol class="muted small mt" style="padding-left:1.2rem;line-height:1.8">
        <li>বাটনে চাপলে টেলিগ্রাম খুলবে (একই নম্বরে টেলিগ্রাম থাকতে হবে)।</li>
        <li>টেলিগ্রামে <b>নম্বর শেয়ারের অনুমতি</b> দিন।</li>
        <li>ফিরে এলে নম্বর যাচাই সম্পূর্ণ — কোনো টাকা বা SMS লাগে না।</li>
      </ol>
      <p class="muted small">টেলিগ্রামে যে নম্বর আছে সেটাই আপনার প্রোফাইলের নম্বর হতে হবে। না মিললে <a href="#/profile/edit">প্রোফাইলে নম্বর ঠিক করুন</a>।</p>`
      : html`<div class="alert err">নম্বর যাচাইয়ের ব্যবস্থা এখনো চালু হয়নি। অ্যাডমিনকে জানান।</div>`}
    <p class="center mt"><a href="#" id="out">লগআউট</a></p>`));
  $('#tg-go', root)?.addEventListener('click', (e) => { btnBusy(e.currentTarget, true, ' টেলিগ্রামে যাচ্ছি…'); startTelegram('verify', query?.next); });
  $('#out', root)?.addEventListener('click', async (e) => { e.preventDefault(); await signOut(); navigate('/login'); });
}

// ---------------------------------------------------------------- /tg-callback  (Telegram sends the student back here)
export async function tgCallback({ root, query }) {
  put(root, shell('যাচাই হচ্ছে…', '', html`<div class="center"><div class="spin lg"></div></div>`));
  let flow = null; try { flow = JSON.parse(sessionStorage.getItem(FLOW) || 'null'); sessionStorage.removeItem(FLOW); } catch { /* private mode */ }
  const back = (msg, to) => { put(root, shell('যাচাই সম্পন্ন হয়নি', '', html`<div class="alert err mb">${msg}</div><a class="btn primary block" href="#${to}">আবার চেষ্টা করুন</a>`)); };
  const retry = flow?.intent === 'reset' ? '/forgot' : '/verify-phone';
  if (!flow || !query.code || !query.state || query.state !== flow.state || Date.now() - flow.t > 15 * 60 * 1000)
    return back(query.error ? 'টেলিগ্রামে অনুমতি দেওয়া হয়নি।' : 'যাচাইয়ের সেশন শেষ হয়ে গেছে।', retry);
  const r = await callFn({ action: flow.intent === 'reset' ? 'reset' : 'verify', code: query.code, code_verifier: flow.verifier, redirect_uri: redirectUri() });
  if (!r.ok) return back(r.error || 'যাচাই করা যায়নি।', retry);
  if (flow.intent === 'reset') {
    const v = await sb.auth.verifyOtp({ token_hash: r.token_hash, type: 'recovery' });
    if (v.error) return back('রিসেটের অনুমতি নেওয়া যায়নি। আবার চেষ্টা করুন।', '/forgot');
    toast('নম্বর যাচাই হয়েছে — নতুন পাসওয়ার্ড দিন।'); return navigate('/reset-password');
  }
  await loadProfile(); toast('মোবাইল নম্বর যাচাই হয়েছে। ✅');
  navigate(flow.next && flow.next.startsWith('/') && !flow.next.startsWith('/verify-phone') ? flow.next : '/home');
}
