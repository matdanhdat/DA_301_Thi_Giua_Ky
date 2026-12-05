import { NextResponse } from "next/server";
import { resolveGeminiTimeoutMs } from "../../../../lib/ai/gemini";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Report Gemini configuration status without ever exposing the API key.
 */
export async function GET() {
  const apiKey = process.env.GEMINI_API_KEY?.trim() || "";
  const modelRaw = process.env.GEMINI_MODEL?.trim() || "";
  const keyPresent = apiKey.length > 0;
  const model = modelRaw.length > 0 ? modelRaw : null;
  const configured = keyPresent && model !== null;
  const timeoutMs = resolveGeminiTimeoutMs(process.env);

  return NextResponse.json(
    {
      configured,
      keyPresent,
      model,
      timeoutMs,
    },
    {
      status: 200,
      headers: { "Cache-Control": "no-store" },
    }
  );
}
