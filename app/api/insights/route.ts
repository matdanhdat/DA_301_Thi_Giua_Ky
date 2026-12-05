import { NextResponse } from "next/server";
import { validateUploadFiles } from "../../../lib/agent";
import { runInsights } from "../../../lib/insights_run";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

interface InsightsRequestBody {
  source?: unknown;
  files?: unknown;
}

/**
 * Run rule-based insights and explanations on builtin or validated upload CSV sources.
 * Returns 200 with InsightReport, 400/413 on invalid inputs, or 422 when Agent stops (never 500 on domain errors).
 */
export async function POST(request: Request) {
  let body: InsightsRequestBody;
  try {
    body = (await request.json()) as InsightsRequestBody;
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
    const result =
      body.source === "builtin"
        ? await runInsights({ source: "builtin" })
        : await runInsights({ source: "upload", files: uploadFiles });

    if (!result.ok) {
      return NextResponse.json(
        { error: "AGENT_STOPPED", agent: result.agent },
        { status: 422, headers: { "Cache-Control": "no-store" } }
      );
    }

    return NextResponse.json(result, {
      status: 200,
      headers: { "Cache-Control": "no-store" },
    });
  } catch (err) {
    const msg =
      err instanceof Error ? err.message : "INSIGHTS_EXECUTION_ERROR";
    return NextResponse.json(
      { error: msg },
      { status: 422, headers: { "Cache-Control": "no-store" } }
    );
  }
}
