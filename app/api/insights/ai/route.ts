import { NextResponse } from "next/server";
import { validateUploadFiles } from "../../../../lib/agent";
import { generateAiInsights } from "../../../../lib/ai/ai_insight";
import { sanitizeSecret } from "../../../../lib/ai/gemini";
import { runInsights } from "../../../../lib/insights_run";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

interface AiInsightsRequestBody {
  source?: unknown;
  files?: unknown;
}

/**
 * Run rule-based insights (Module 11) and apply validated Gemini phrasing rewrite (Module 12)
 * with automatic fallback to rule-based text. Never returns 500 on AI errors and never leaks secrets.
 */
export async function POST(request: Request) {
  const startedAt = performance.now();

  let body: AiInsightsRequestBody;
  try {
    body = (await request.json()) as AiInsightsRequestBody;
  } catch {
    return NextResponse.json(
      { error: "INVALID_JSON: Body JSON không hợp lệ." },
      { status: 400 }
    );
  }

  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json(
      { error: "INVALID_REQUEST: Body phải là JSON object hợp lệ." },
      { status: 400 }
    );
  }

  let uploadFiles: { fileName: string; text: string }[] = [];
  if (body.source === "upload") {
    const validated = validateUploadFiles(body.files);
    if (!validated.ok) {
      return NextResponse.json(
        { error: validated.error },
        { status: validated.status }
      );
    }
    uploadFiles = validated.files;
  } else if (body.source !== "builtin") {
    return NextResponse.json(
      {
        error:
          'INVALID_SOURCE: Trường source phải là "builtin" hoặc "upload".',
      },
      { status: 400 }
    );
  }

  try {
    const ruleReport =
      body.source === "builtin"
        ? await runInsights({ source: "builtin" })
        : await runInsights({ source: "upload", files: uploadFiles });

    if (!ruleReport.ok) {
      return NextResponse.json(
        { error: "AGENT_STOPPED", agent: ruleReport.agent },
        { status: 422, headers: { "Cache-Control": "no-store" } }
      );
    }

    const aiResult = await generateAiInsights(ruleReport);

    return NextResponse.json(
      {
        ...ruleReport,
        generatedBy: aiResult.generatedBy,
        insights: aiResult.insights,
        actions: aiResult.actions,
        executiveSummary: aiResult.executiveSummary,
        provenance: aiResult.provenance,
        ruleBased: {
          insights: ruleReport.insights,
          actions: ruleReport.actions,
        },
        ai: aiResult.ai,
        durationMs: Math.round(performance.now() - startedAt),
      },
      {
        status: 200,
        headers: { "Cache-Control": "no-store" },
      }
    );
  } catch (err) {
    const apiKey = process.env.GEMINI_API_KEY?.trim() || "";
    const msg = sanitizeSecret(
      err instanceof Error ? err.message : "AI_INSIGHTS_EXECUTION_ERROR",
      apiKey
    );
    return NextResponse.json(
      { error: msg },
      { status: 422, headers: { "Cache-Control": "no-store" } }
    );
  }
}
