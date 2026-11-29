// Edge Function: login with mobile number or username.
// Resolves the identifier server-side (service role) and signs in with the stored email, returning a session.
// The email address is never sent to the browser. Deploy: supabase functions deploy login-id
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";

const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Content-Type": "application/json" };
const fail = (msg: string, status = 400) => new Response(JSON.stringify({ error: msg }), { status, headers: cors });
const GENERIC = "মোবাইল/ইউজারনেম বা পাসওয়ার্ড সঠিক নয়।";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return fail("method", 405);
  let body: { identifier?: string; password?: string };
  try { body = await req.json(); } catch { return fail(GENERIC); }
  const ident = String(body.identifier ?? "").trim().toLowerCase();
  const password = String(body.password ?? "");
  if (!ident || !password || ident.length > 40 || password.length > 200) return fail(GENERIC);

  const url = Deno.env.get("SUPABASE_URL")!;
  const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  const isMobile = /^(\+?88)?01[3-9]\d{8}$/.test(ident);
  const mobile = isMobile ? ident.replace(/^\+?88/, "") : null;

  const q = admin.from("profiles").select("email").limit(2);
  const { data } = mobile ? await q.eq("mobile", mobile) : await q.eq("username", ident);
  // ambiguous mobile (shared by several accounts) -> refuse; the user must log in with email or username
  if (!data || data.length !== 1 || !data[0].email) return fail(GENERIC, 401);

  const anon = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, { auth: { persistSession: false } });
  const { data: s, error } = await anon.auth.signInWithPassword({ email: data[0].email, password });
  if (error || !s.session) return fail(error?.message?.includes("not confirmed") ? "ইমেইল যাচাই করুন, তারপর লগইন করুন।" : GENERIC, 401);
  return new Response(JSON.stringify({ access_token: s.session.access_token, refresh_token: s.session.refresh_token }), { headers: cors });
});
