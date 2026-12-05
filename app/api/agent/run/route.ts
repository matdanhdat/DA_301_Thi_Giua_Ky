import { NextResponse } from "next/server";
import { runAgent, validateUploadFiles } from "../../../../lib/agent";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

interface AgentRunRequestBody {
  source?: unknown;
  files?: unknown;
}

/**
 * Run the unified 4-Skill Agent in builtin or upload mode, returning 200 on
 * completed / completed_with_warnings or 422 on blocker stop (never 500 on domain errors).
 */
export async function POST(request: Request) {
  let body: AgentRunRequestBody;
  try {
    body = (await request.json()) as AgentRunRequestBody;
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

  if (body.source === "builtin") {
    const result = await runAgent({ source: "builtin" });
    return NextResponse.json(result, {
      status: result.status === "stopped" ? 422 : 200,
      headers: { "Cache-Control": "no-store" },
    });
  }

  if (body.source === "upload") {
    const validated = validateUploadFiles(body.files);
    if (!validated.ok) {
      return NextResponse.json(
        { error: validated.error },
        { status: validated.status }
      );
    }

    const result = await runAgent({
      source: "upload",
      files: validated.files,
    });
    return NextResponse.json(result, {
      status: result.status === "stopped" ? 422 : 200,
      headers: { "Cache-Control": "no-store" },
    });
  }

  return NextResponse.json(
    {
      error:
        'INVALID_SOURCE: Trường source phải là "builtin" hoặc "upload".',
    },
    { status: 400 }
  );
}
