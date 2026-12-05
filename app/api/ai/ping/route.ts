import { NextResponse } from "next/server";
import { stripMarkdownJsonFence } from "../../../../lib/ai/ai_insight";
import {
  callGemini,
  resolveGeminiTimeoutMs,
} from "../../../../lib/ai/gemini";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Connectivity test endpoint for Gemini API key + model configuration.
 * Never exposes the API key and always returns 200 with structured ok/errorCode diagnostics.
 */
export async function POST(request: Request) {
  const startedAt = performance.now();

  const rawBody = await request.text().catch(() => "");
  if (rawBody.trim().length > 0) {
    try {
      const parsed = JSON.parse(rawBody);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        return NextResponse.json(
          { error: "INVALID_REQUEST: Body phải là JSON object rỗng hoặc hợp lệ." },
          { status: 400, headers: { "Cache-Control": "no-store" } }
        );
      }
    } catch {
      return NextResponse.json(
        { error: "INVALID_JSON: Body JSON không hợp lệ." },
        { status: 400, headers: { "Cache-Control": "no-store" } }
      );
    }
  }

  const apiKey = process.env.GEMINI_API_KEY?.trim() || "";
  const modelRaw = process.env.GEMINI_MODEL?.trim() || "";
  const model = modelRaw.length > 0 ? modelRaw : null;

  if (!apiKey || !model) {
    return NextResponse.json(
      {
        ok: false,
        errorCode: "AI_NOT_CONFIGURED",
        httpStatus: null,
        model,
        latencyMs: Math.round(performance.now() - startedAt),
      },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  }

  const timeoutMs = resolveGeminiTimeoutMs(process.env);
  const res = await callGemini({
    prompt: 'Hãy trả về đúng JSON {"ok":true} và không thêm bất kỳ văn bản nào khác.',
    systemInstruction: 'Chỉ trả về đúng một JSON object {"ok":true}.',
    apiKey,
    model,
    timeoutMs,
  });

  const latencyMs = Math.round(performance.now() - startedAt);

  if (!res.ok) {
    return NextResponse.json(
      {
        ok: false,
        errorCode: res.errorCode,
        httpStatus: res.httpStatus ?? null,
        model,
        latencyMs,
      },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  }

  try {
    const cleaned = stripMarkdownJsonFence(res.text);
    const parsed = JSON.parse(cleaned);
    if (
      parsed &&
      typeof parsed === "object" &&
      !Array.isArray(parsed) &&
      (parsed as { ok?: unknown }).ok === true
    ) {
      return NextResponse.json(
        {
          ok: true,
          errorCode: null,
          httpStatus: 200,
          model,
          latencyMs,
        },
        { status: 200, headers: { "Cache-Control": "no-store" } }
      );
    }
    return NextResponse.json(
      {
        ok: false,
        errorCode: "AI_BAD_JSON",
        httpStatus: 200,
        model,
        latencyMs,
      },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  } catch {
    return NextResponse.json(
      {
        ok: false,
        errorCode: "AI_BAD_JSON",
        httpStatus: 200,
        model,
        latencyMs,
      },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  }
}
