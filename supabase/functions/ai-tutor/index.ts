// Classical Academy AI Tutor — OpenAI Responses API
// Secrets: OPENAI_API_KEY, OPENAI_MODEL, AI_DAILY_LIMIT

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
};

const out = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: corsHeaders,
  });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return out({ error: "Method not allowed" }, 405);
  }

  try {
    const openAIKey = Deno.env.get("OPENAI_API_KEY");
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const supabaseAnonKey = Deno.env.get("SUPABASE_ANON_KEY");

    if (!openAIKey || !supabaseUrl || !supabaseAnonKey) {
      return out({ error: "AI_UNAVAILABLE" }, 503);
    }

    // Signed-in user verification
    const authorization = req.headers.get("Authorization") ?? "";

    const sb = createClient(supabaseUrl, supabaseAnonKey, {
      global: {
        headers: { Authorization: authorization },
      },
      auth: { persistSession: false },
    });

    const { data: authData, error: authError } =
      await sb.auth.getUser();

    if (authError || !authData.user) {
      return out({ error: "unauthorized" }, 401);
    }

    const userId = authData.user.id;

    // Only active student accounts can use AI Tutor
    const { data: profile, error: profileError } = await sb
      .from("profiles")
      .select("role, class_level, status")
      .eq("id", userId)
      .single();

    if (profileError || !profile) {
      return out({ error: "PROFILE_NOT_FOUND" }, 403);
    }

    if (profile.role !== "student" || profile.status !== "active") {
      return out({ error: "STUDENT_ACCESS_ONLY" }, 403);
    }

    // Read question
    let body: { message?: string };

    try {
      body = await req.json();
    } catch {
      return out({ error: "Invalid request" }, 400);
    }

    const message = String(body.message ?? "").trim().slice(0, 1500);

    if (!message) {
      return out({ error: "প্রশ্ন লিখে পাঠান।" }, 400);
    }

    const classLevel = Number(profile.class_level);

    if (![6, 7, 8, 9, 10].includes(classLevel)) {
      return out({ error: "আপনার প্রোফাইলে শ্রেণি সেট করা নেই। আগে প্রোফাইল আপডেট করুন।" }, 400);
    }

    // Daily question limit
    const configuredLimit = Number(Deno.env.get("AI_DAILY_LIMIT") ?? 40);
    const dailyLimit =
      Number.isFinite(configuredLimit) && configuredLimit > 0
        ? Math.floor(configuredLimit)
        : 40;

    const since = new Date(
      Date.now() - 24 * 60 * 60 * 1000,
    ).toISOString();

    const { count, error: countError } = await sb
      .from("ai_messages")
      .select("id", { count: "exact", head: true })
      .eq("user_id", userId)
      .eq("role", "user")
      .gte("created_at", since);

    if (countError) {
      return out({ error: "AI_UNAVAILABLE" }, 500);
    }

    if ((count ?? 0) >= dailyLimit) {
      return out({
        error:
          "গত ২৪ ঘণ্টায় আপনার AI প্রশ্নের সীমা শেষ হয়েছে। পরে আবার চেষ্টা করুন অথবা ডাউট সলভিংয়ে শিক্ষককে প্রশ্ন করুন।",
      }, 429);
    }

    // Load this student's recent chat history only
    const { data: history, error: historyError } = await sb
      .from("ai_messages")
      .select("role, content")
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(10);

    if (historyError) {
      return out({ error: "AI_UNAVAILABLE" }, 500);
    }

    const previousMessages = (history ?? [])
      .reverse()
      .map((item) => ({
        role: item.role,
        content: item.content,
      }));

    const instructions = `
তুমি Classical Academy-এর AI Tutor।

তোমার শিক্ষার্থী বাংলাদেশের জাতীয় পাঠ্যক্রমের
ষষ্ঠ থেকে দশম শ্রেণির একজন শিক্ষার্থী।

শিক্ষার্থীর শ্রেণি: ${classLevel}।

নিয়ম:
1. শিক্ষার্থী যে ভাষায় প্রশ্ন করবে, সেই ভাষায় উত্তর দেবে।
2. বাংলা প্রশ্নের উত্তর সহজ, পরিষ্কার বাংলায় দেবে।
3. কঠিন বিষয় ছোট ছোট ধাপে বুঝিয়ে দেবে।
4. গণিতের ক্ষেত্রে ধাপে ধাপে সমাধান ও সূত্রের ব্যাখ্যা দেবে।
5. প্রয়োজন হলে উদাহরণ ও অনুশীলনী দেবে।
6. শিক্ষার্থীর শ্রেণি অনুযায়ী ভাষা ও ব্যাখ্যার গভীরতা ঠিক রাখবে।
7. নিশ্চিত না হলে অনুমান করে ভুল তথ্য দেবে না।
8. পড়াশোনার বাইরের প্রশ্ন এলে বিনয়ের সাথে পড়াশোনায় ফিরিয়ে আনবে।
9. পরীক্ষায় নকলের উদ্দেশ্যে উত্তর চাইলে শুধু উত্তর না দিয়ে
   ধারণা ও সমাধানের পদ্ধতি শেখাবে।
10. কোনো তথ্য, বইয়ের পৃষ্ঠা বা সূত্র সম্পর্কে নিশ্চিত না হলে
    তা স্পষ্টভাবে জানাবে।

তোমার উদ্দেশ্য হলো শিক্ষার্থীকে মুখস্থ করানো নয়,
বিষয়টি বুঝতে সাহায্য করা।
`.trim();

    const model = Deno.env.get("OPENAI_MODEL") ?? "gpt-6.2-sol";

    // OpenAI Responses API
    const aiResponse = await fetch(
      "https://api.openai.com/v1/responses",
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${openAIKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model,
          instructions,
          input: [
            ...previousMessages,
            { role: "user", content: message },
          ],
          reasoning: { effort: "medium" },
          max_output_tokens: 1000,
        }),
      },
    );

    if (!aiResponse.ok) {
      // Do not expose provider details or secrets to the browser
      return out({ error: "AI_UNAVAILABLE" }, 502);
    }

    const result = await aiResponse.json();

    let reply = String(result.output_text ?? "").trim();

    // Fallback: read text from Responses API output blocks
    if (!reply && Array.isArray(result.output)) {
      reply = result.output
        .filter((item: any) => item.type === "message")
        .flatMap((item: any) => item.content ?? [])
        .filter((part: any) => part.type === "output_text")
        .map((part: any) => part.text ?? "")
        .join("")
        .trim();
    }

    if (!reply) {
      return out({ error: "AI_UNAVAILABLE" }, 502);
    }

    // Save both messages under the authenticated student's account
    const { error: saveError } = await sb
      .from("ai_messages")
      .insert([
        {
          user_id: userId,
          role: "user",
          content: message,
        },
        {
          user_id: userId,
          role: "assistant",
          content: reply,
        },
      ]);

    if (saveError) {
      return out({ error: "CHAT_SAVE_FAILED" }, 500);
    }

    return out({ reply });
  } catch {
    return out({ error: "AI_UNAVAILABLE" }, 500);
  }
});
