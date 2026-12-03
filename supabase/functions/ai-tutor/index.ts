import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Content-Type": "application/json",
};

const out = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: cors,
  });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: cors });
  }

  const key = Deno.env.get("GEMINI_API_KEY");

  if (!key) {
    return out({ error: "AI_UNAVAILABLE" }, 503);
  }

  const auth = req.headers.get("Authorization") ?? "";
  const url = Deno.env.get("SUPABASE_URL")!;

  const sb = createClient(
    url,
    Deno.env.get("SUPABASE_ANON_KEY")!,
    {
      global: { headers: { Authorization: auth } },
      auth: { persistSession: false },
    }
  );

  const { data: u } = await sb.auth.getUser();

  if (!u?.user) {
    return out({ error: "unauthorized" }, 401);
  }

  let body: { message?: string; class_level?: number | null };

  try {
    body = await req.json();
  } catch {
    return out({ error: "bad request" }, 400);
  }

  const message = String(body.message ?? "").trim().slice(0, 1500);

  if (!message) {
    return out({ error: "empty" }, 400);
  }

  // Daily question limit
  const limit = Number(Deno.env.get("AI_DAILY_LIMIT") ?? 40);
  const since = new Date(
    Date.now() - 24 * 60 * 60 * 1000
  ).toISOString();

  const { count } = await sb
    .from("ai_messages")
    .select("id", { count: "exact", head: true })
    .eq("user_id", u.user.id)
    .eq("role", "user")
    .gte("created_at", since);

  if ((count ?? 0) >= limit) {
    return out({
      error:
        "আজকের এআই প্রশ্নের সীমা শেষ। কাল আবার চেষ্টা করুন অথবা ডাউট সলভিংয়ে শিক্ষককে প্রশ্ন করুন।",
    }, 429);
  }

  // Previous conversation
  const { data: hist } = await sb
    .from("ai_messages")
    .select("role,content")
    .eq("user_id", u.user.id)
    .order("created_at", { ascending: false })
    .limit(10);

  const history = (hist ?? []).reverse();

  const cl =
    Number(body.class_level) >= 6 &&
    Number(body.class_level) <= 10
      ? body.class_level
      : null;

  const system =
    "তুমি Classical Academy-র AI Tutor। " +
    "বাংলাদেশের জাতীয় পাঠ্যক্রমের ষষ্ঠ থেকে দশম শ্রেণির শিক্ষার্থীদের " +
    "সহজ ভাষায় ধাপে ধাপে পড়াশোনা বুঝিয়ে দাও। " +
    "শিক্ষার্থী যে ভাষায় প্রশ্ন করবে, সেই ভাষায় উত্তর দেবে। " +
    "গণিতের ক্ষেত্রে ধাপে ধাপে সমাধান দেখাবে। " +
    "শুধু শিক্ষামূলক প্রশ্নের উত্তর দেবে। " +
    "পরীক্ষায় নকল করতে সাহায্য না করে বিষয়টি বুঝিয়ে দেবে। " +
    "উত্তর জানা না থাকলে অনুমান না করে তা স্পষ্টভাবে জানাবে।" +
    (cl ? ` শিক্ষার্থী বর্তমানে ${cl} শ্রেণিতে পড়ে।` : "");

  const contents = [
    ...history.map((item) => ({
      role: item.role === "assistant" ? "model" : "user",
      parts: [{ text: item.content }],
    })),
    {
      role: "user",
      parts: [{ text: message }],
    },
  ];

  // Gemini API
  const model =
    Deno.env.get("GEMINI_MODEL") ?? "gemini-3.5-flash-lite";

  let res: Response;

  try {
    res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
      {
        method: "POST",
        headers: {
          "x-goog-api-key": key,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          systemInstruction: {
            parts: [{ text: system }],
          },
          contents,
          generationConfig: {
            maxOutputTokens: 900,
          },
        }),
      }
    );
  } catch {
    return out({ error: "AI_UNAVAILABLE" }, 502);
  }

  if (!res.ok) {
    return out({ error: "AI_UNAVAILABLE" }, 502);
  }

  const result = await res.json();

  const reply = (
    result.candidates?.[0]?.content?.parts ?? []
  )
    .map((part: { text?: string }) => part.text ?? "")
    .join("")
    .trim();

  if (!reply) {
    return out({ error: "AI_UNAVAILABLE" }, 502);
  }

  // Save conversation
  const { error: saveError } = await sb
    .from("ai_messages")
    .insert([
      {
        user_id: u.user.id,
        role: "user",
        content: message,
      },
      {
        user_id: u.user.id,
        role: "assistant",
        content: reply,
      },
    ]);

  if (saveError) {
    return out({ error: "SAVE_FAILED" }, 500);
  }

  return out({ reply });
});
