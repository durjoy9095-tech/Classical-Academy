// Edge Function: AI tutor. The AI provider key lives ONLY in Supabase secrets (never in the browser).
// Secrets:  supabase secrets set AI_API_KEY=...   (optional) AI_MODEL=claude-haiku-4-5   AI_DAILY_LIMIT=40
// Deploy:   supabase functions deploy ai-tutor
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";

const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Content-Type": "application/json" };
const out = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: cors });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const key = Deno.env.get("AI_API_KEY");
  if (!key) return out({ error: "AI_UNAVAILABLE" }, 503);

  const auth = req.headers.get("Authorization") ?? "";
  const url = Deno.env.get("SUPABASE_URL")!;
  // act as the signed-in user: RLS then protects ai_messages
  const sb = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
  const { data: u } = await sb.auth.getUser();
  if (!u?.user) return out({ error: "unauthorized" }, 401);

  let body: { message?: string; class_level?: number | null };
  try { body = await req.json(); } catch { return out({ error: "bad request" }, 400); }
  const message = String(body.message ?? "").trim().slice(0, 1500);
  if (!message) return out({ error: "empty" }, 400);

  const limit = Number(Deno.env.get("AI_DAILY_LIMIT") ?? 40);
  const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
  const { count } = await sb.from("ai_messages").select("id", { count: "exact", head: true }).eq("user_id", u.user.id).eq("role", "user").gte("created_at", since);
  if ((count ?? 0) >= limit) return out({ error: "আজকের এআই প্রশ্নের সীমা শেষ। কাল আবার চেষ্টা করুন বা ডাউট সলভিংয়ে শিক্ষককে প্রশ্ন করুন।" }, 429);

  const { data: hist } = await sb.from("ai_messages").select("role,content").eq("user_id", u.user.id).order("created_at", { ascending: false }).limit(10);
  const messages = [...(hist ?? []).reverse(), { role: "user", content: message }];
  const cl = Number(body.class_level) >= 6 && Number(body.class_level) <= 10 ? body.class_level : null;
  const system = "তুমি Classical Academy-র এআই টিউটর। বাংলাদেশের জাতীয় পাঠ্যক্রমের ষষ্ঠ–দশম শ্রেণির শিক্ষার্থীদের সহজ বাংলায় ধাপে ধাপে বুঝিয়ে দাও।" +
    (cl ? ` শিক্ষার্থী এখন ${cl} শ্রেণিতে পড়ে।` : "") + " শুধু পড়াশোনা সংক্রান্ত প্রশ্নের উত্তর দাও। পরীক্ষায় নকল করার জন্য সরাসরি উত্তর চাইলে ধারণা বুঝিয়ে দাও। নিশ্চিত না হলে স্পষ্ট বলো।";

  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" },
    body: JSON.stringify({ model: Deno.env.get("AI_MODEL") ?? "claude-haiku-4-5", max_tokens: 900, system, messages }),
  });
  if (!res.ok) return out({ error: "AI_UNAVAILABLE" }, 502);
  const j = await res.json();
  const reply = (j.content ?? []).map((c: { text?: string }) => c.text ?? "").join("").trim();
  if (!reply) return out({ error: "AI_UNAVAILABLE" }, 502);

  await sb.from("ai_messages").insert([{ user_id: u.user.id, role: "user", content: message }, { user_id: u.user.id, role: "assistant", content: reply }]);
  return out({ reply });
});
