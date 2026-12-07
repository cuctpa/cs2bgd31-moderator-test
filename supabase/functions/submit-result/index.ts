import { serve } from "https://deno.land/std@0.224.0/http/server.ts";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

type AnswerKeyEntry = {
  section: string;
  correctAnswer: string;
  optionsHash: string;
};

function json(body: unknown, status = 200) {
  return Response.json(body, { status, headers: cors });
}

async function hashOptions(options: string[]) {
  const canonical = [...options].sort().join("\n");
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(canonical));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ ok: false, error: "Method not allowed" }, 405);

  try {
    const raw = await req.text();
    if (raw.length > 200_000) return json({ ok: false, error: "Request is too large" }, 413);

    const body = JSON.parse(raw);
    if (!body || typeof body !== "object" || Array.isArray(body)) return json({ ok: false, error: "Invalid request body" }, 400);
    const expectedCode = Deno.env.get("TEST_ACCESS_CODE");
    if (!expectedCode) return json({ ok: false, error: "Access code is not configured" }, 500);
    if (typeof body.code !== "string" || body.code.length > 128 || body.code !== expectedCode) {
      return json({ ok: false, error: "Invalid access code" }, 403);
    }

    const steamId = body.steam_id;
    if (typeof steamId !== "string" || !/^[A-Za-z0-9_:-]{5,32}$/.test(steamId)) {
      return json({ ok: false, error: "Invalid SteamID" }, 400);
    }

    let answerKey;
    try {
      answerKey = JSON.parse(Deno.env.get("QUIZ_ANSWER_KEY") ?? "");
    } catch {
      return json({ ok: false, error: "Answer key is not configured correctly" }, 500);
    }
    const questionTexts = Object.keys(answerKey);
    if (!questionTexts.length || questionTexts.length > 100) {
      return json({ ok: false, error: "Answer key is empty or invalid" }, 500);
    }

    if (!Array.isArray(body.answers) || body.answers.length !== questionTexts.length) {
      return json({ ok: false, error: "Incomplete answer list" }, 400);
    }

    const seen = new Set<string>();
    const storedAnswers = [];
    let score = 0;

    for (let i = 0; i < body.answers.length; i++) {
      const submitted = body.answers[i];
      if (!submitted || typeof submitted.questionText !== "string" || seen.has(submitted.questionText)) {
        return json({ ok: false, error: "Invalid or repeated question" }, 400);
      }

      const expected = answerKey[submitted.questionText];
      if (!expected || submitted.section !== expected.section) {
        return json({ ok: false, error: "Unknown question" }, 400);
      }
      if (!Array.isArray(submitted.options) || submitted.options.length < 5 || submitted.options.length > 7 ||
          submitted.options.some((option: unknown) => typeof option !== "string" || option.length > 600) ||
          new Set(submitted.options).size !== submitted.options.length) {
        return json({ ok: false, error: "Invalid answer options" }, 400);
      }
      if (await hashOptions(submitted.options) !== expected.optionsHash || !submitted.options.includes(expected.correctAnswer)) {
        return json({ ok: false, error: "Question options do not match the test" }, 400);
      }
      if (submitted.answer !== null && (typeof submitted.answer !== "string" || !submitted.options.includes(submitted.answer))) {
        return json({ ok: false, error: "Invalid selected answer" }, 400);
      }

      seen.add(submitted.questionText);
      const correct = submitted.answer === expected.correctAnswer;
      if (correct) score++;
      storedAnswers.push({
        question: i + 1,
        section: expected.section,
        questionText: submitted.questionText,
        options: submitted.options,
        answer: submitted.answer,
        correctAnswer: expected.correctAnswer,
        correct,
      });
    }

    if (seen.size !== questionTexts.length) return json({ ok: false, error: "Incomplete answer list" }, 400);

    const projectUrl = Deno.env.get("SUPABASE_URL");
    let serviceKey = "";
    let legacyJwtKey = false;
    const namedSecretKeys = Deno.env.get("SUPABASE_SECRET_KEYS");
    if (namedSecretKeys) {
      try {
        serviceKey = JSON.parse(namedSecretKeys).default ?? "";
      } catch {
        return json({ ok: false, error: "Supabase secret key configuration is invalid" }, 500);
      }
    }
    if (!serviceKey) {
      serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? Deno.env.get("SUPABASE_SECRET_KEY") ?? "";
      legacyJwtKey = Boolean(serviceKey) && !serviceKey.startsWith("sb_secret_");
    }
    if (!projectUrl || !serviceKey) return json({ ok: false, error: "Database credentials are not configured" }, 500);

    const headers: Record<string, string> = {
      apikey: serviceKey,
      "Content-Type": "application/json",
      Prefer: "return=minimal",
    };
    if (legacyJwtKey) headers.Authorization = `Bearer ${serviceKey}`;
    const response = await fetch(`${projectUrl}/rest/v1/test_results`, {
      method: "POST",
      headers,
      body: JSON.stringify({ steam_id: steamId, score, total: questionTexts.length, answers: storedAnswers }),
    });

    if (!response.ok) {
      const detail = await response.text();
      console.error("Could not save result:", response.status, detail);
      return json({ ok: false, error: "Could not save the test result" }, 500);
    }

    return json({ ok: true, score, total: questionTexts.length });
  } catch (error) {
    console.error("submit-result failed:", error);
    return json({ ok: false, error: "Unexpected server error" }, 500);
  }
});