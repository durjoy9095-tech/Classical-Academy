// @ts-nocheck
// =====================================================================
// Classical Academy — mobile-number verification via Telegram (free; no SMS provider needed)
//
// The browser sends the student to Telegram's login page (OpenID Connect, "phone" scope). Telegram sends back a
// one-time `code`. This function swaps it for a signed ID token using the bot's CLIENT SECRET (which never
// leaves this function), checks the signature with Telegram's public keys, and reads the phone number Telegram
// has already verified.
//
//   action "verify"  (student is logged in)  -> sets profiles.mobile_verified = true if the number matches the profile
//   action "reset"   (not logged in)         -> forgot password: returns a one-time recovery token for the account
//                                               that owns this VERIFIED number
//
// Secrets (Supabase → Edge Functions → Secrets):
//   TELEGRAM_CLIENT_ID      from @BotFather → your bot → Login Widget (the number part before the secret)
//   TELEGRAM_CLIENT_SECRET  from the same screen
//   ALLOWED_ORIGIN          optional, e.g. https://your-site.pages.dev
// =====================================================================
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";

const CORS = {
  "Access-Control-Allow-Origin": Deno.env.get("ALLOWED_ORIGIN") || "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
};
const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { ...CORS, "Content-Type": "application/json" } });
const fail = (error, status = 400) => json({ error }, status);

const ISS = "https://oauth.telegram.org";
const b64u = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(s.length / 4) * 4, "=")), (c) => c.charCodeAt(0));
const text = (u8) => new TextDecoder().decode(u8);
const sha256hex = async (s) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)))].map((x) => x.toString(16).padStart(2, "0")).join("");

// Verifies a Telegram ID token (RS256 / ES256) against Telegram's published keys and returns its claims.
async function verifyIdToken(idToken, clientId, jwksFetch = () => fetch(`${ISS}/.well-known/jwks.json`).then((r) => r.json())) {
  const parts = String(idToken || "").split(".");
  if (parts.length !== 3) throw new Error("bad token");
  const head = JSON.parse(text(b64u(parts[0])));
  const claims = JSON.parse(text(b64u(parts[1])));
  const jwks = await jwksFetch();
  const jwk = (jwks.keys || []).find((k) => k.kid === head.kid) || (jwks.keys || []).find((k) => k.alg === head.alg);
  if (!jwk) throw new Error("unknown key");
  let key, alg;
  if (head.alg === "RS256") { alg = { name: "RSASSA-PKCS1-v1_5" }; key = await crypto.subtle.importKey("jwk", jwk, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]); }
  else if (head.alg === "ES256") { alg = { name: "ECDSA", hash: "SHA-256" }; key = await crypto.subtle.importKey("jwk", jwk, { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]); }
  else throw new Error("unsupported alg");
  const okSig = await crypto.subtle.verify(alg, key, b64u(parts[2]), new TextEncoder().encode(parts[0] + "." + parts[1]));
  if (!okSig) throw new Error("bad signature");
  const now = Math.floor(Date.now() / 1000);
  const aud = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (claims.iss !== ISS || !aud.map(String).includes(String(clientId))) throw new Error("wrong issuer/audience");
  if (!claims.exp || claims.exp < now - 30) throw new Error("expired");
  return claims;
}

// "+8801712345678" / "8801712345678" / "01712345678" -> "01712345678" (null if not a Bangladeshi mobile)
export function normalizeBdMobile(raw) {
  const d = String(raw ?? "").replace(/\D/g, "");
  const n = d.startsWith("880") && d.length === 13 ? "0" + d.slice(3) : d;
  return /^01[3-9]\d{8}$/.test(n) ? n : null;
}

// code -> ID token (Telegram wants the client secret as HTTP Basic auth)
async function exchange(code, verifier, redirectUri, clientId, secret, tokenFetch = fetch) {
  const res = await tokenFetch(`${ISS}/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Authorization: "Basic " + btoa(`${clientId}:${secret}`) },
    body: new URLSearchParams({ grant_type: "authorization_code", code, redirect_uri: redirectUri, client_id: clientId, code_verifier: verifier }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.id_token) throw new Error("telegram refused the code");
  return data.id_token;
}

export async function handler(req, deps = {}) {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return fail("method", 405);
  const url = Deno.env.get("SUPABASE_URL");
  const anon = Deno.env.get("SUPABASE_ANON_KEY") || req.headers.get("apikey");
  const svc = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || Deno.env.get("CA_SERVICE_KEY");
  const clientId = Deno.env.get("TELEGRAM_CLIENT_ID"), secret = Deno.env.get("TELEGRAM_CLIENT_SECRET");
  if (!url || !anon || !svc) return fail("SERVER_MISCONFIGURED", 500);
  if (!clientId || !secret) return fail("টেলিগ্রাম যাচাই এখনো চালু করা হয়নি।", 503);

  let body; try { body = await req.json(); } catch { return fail("bad request"); }
  const action = body.action;
  const code = String(body.code ?? ""), verifier = String(body.code_verifier ?? ""), redirect = String(body.redirect_uri ?? "");
  if (!["verify", "reset"].includes(action) || !code || !verifier || code.length > 2000 || verifier.length > 200) return fail("bad request");
  if (!/^https?:\/\/[^\s]+\/tg-callback\.html$/.test(redirect)) return fail("bad redirect");
  const admin = (deps.admin) || createClient(url, svc, { auth: { persistSession: false } });

  // who is asking (only needed for "verify")
  let me = null;
  if (action === "verify") {
    const token = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
    const { data } = await (deps.anonAuth || createClient(url, anon, { auth: { persistSession: false } }).auth).getUser(token);
    me = data?.user; if (!me) return fail("লগইন করুন।", 401);
  }

  let claims;
  try {
    const idToken = await exchange(code, verifier, redirect, clientId, secret, deps.tokenFetch);
    claims = await verifyIdToken(idToken, clientId, deps.jwksFetch);
    // one proof, one use
    const { error: dup } = await admin.from("tg_proofs").insert({ token_hash: await sha256hex(idToken) });
    if (dup) return fail("এই যাচাই আগেই ব্যবহার হয়েছে — আবার চেষ্টা করুন।");
  } catch (e) {
    return fail("টেলিগ্রাম থেকে যাচাই নেওয়া যায়নি। আবার চেষ্টা করুন।");
  }
  if (claims.phone_verified === false || claims.phone_number_verified === false) return fail("টেলিগ্রামে আপনার নম্বর যাচাইকৃত নয়।");
  const phone = normalizeBdMobile(claims.phone_number);
  if (!phone) return fail("টেলিগ্রাম আপনার নম্বর দেয়নি (অনুমতি দিন) অথবা নম্বরটি বাংলাদেশি নয়।");

  if (action === "verify") {
    const { data: p } = await admin.from("profiles").select("id,mobile,mobile_verified").eq("id", me.id).maybeSingle();
    if (!p) return fail("প্রোফাইল পাওয়া যায়নি।", 404);
    const mine = normalizeBdMobile(p.mobile);
    if (mine !== phone) return fail(`টেলিগ্রামের নম্বর (${phone}) আর আপনার প্রোফাইলের নম্বর (${p.mobile || "নেই"}) মিলছে না। প্রোফাইলে সঠিক নম্বর দিন, অথবা যে নম্বরের টেলিগ্রাম আছে সেটা ব্যবহার করুন।`);
    const { data: taken } = await admin.from("profiles").select("id").eq("mobile", phone).eq("mobile_verified", true).neq("id", me.id).limit(1);
    if (taken && taken.length) return fail("এই নম্বরটি অন্য একটি অ্যাকাউন্টে আগেই যাচাই করা আছে।", 409);
    const { error } = await admin.from("profiles").update({ mobile: phone, mobile_verified: true }).eq("id", me.id);
    if (error) return fail("সংরক্ষণ করা যায়নি। আবার চেষ্টা করুন।", 500);
    return json({ ok: true, mobile: phone });
  }

  // reset: only the account that already has this number VERIFIED, and only students
  const { data: owners } = await admin.from("profiles").select("id,email,role").eq("mobile", phone).eq("mobile_verified", true).limit(2);
  if (!owners || owners.length !== 1 || !owners[0].email || owners[0].role !== "student")
    return fail("এই নম্বরে যাচাইকৃত কোনো অ্যাকাউন্ট নেই। ইমেইল দিয়ে পাসওয়ার্ড রিসেট করুন।", 404);
  const { data: link, error: le } = await admin.auth.admin.generateLink({ type: "recovery", email: owners[0].email });
  const th = link?.properties?.hashed_token;
  if (le || !th) return fail("রিসেট লিঙ্ক তৈরি করা যায়নি।", 500);
  return json({ ok: true, token_hash: th });
}

if (typeof Deno !== "undefined" && Deno.serve && !globalThis.__PV_TEST__) Deno.serve((req) => handler(req));
export { verifyIdToken };
