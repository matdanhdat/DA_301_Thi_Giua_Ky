import { NextResponse } from "next/server";
import { validateUploadFiles } from "../../../lib/agent";
import { sanitizeSecret } from "../../../lib/ai/gemini";
import { runReportBundle } from "../../../lib/report/bundle";
import { ReportSelfCheckError } from "../../../lib/report/checks";
import { renderReportHtml } from "../../../lib/report/html";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

interface ReportRequestBody {
  source?: unknown;
  files?: unknown;
  useAi?: unknown;
  download?: unknown;
}

/**
 * Execute the analytics Agent, optional Gemini phrasing rewrite, self-checks (R1..R8),
 * and return a standalone zero-JS Vietnamese HTML report (never 500 for business errors).
 */
export async function POST(request: Request) {
  let body: ReportRequestBody;
  try {
    body = (await request.json()) as ReportRequestBody;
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

  if (body.useAi !== undefined && typeof body.useAi !== "boolean") {
    return NextResponse.json(
      { error: "INVALID_PARAM: Trường useAi phải là boolean." },
      { status: 400 }
    );
  }

  if (body.download !== undefined && typeof body.download !== "boolean") {
    return NextResponse.json(
      { error: "INVALID_PARAM: Trường download phải là boolean." },
      { status: 400 }
    );
  }

  const useAi = body.useAi === true;
  const download = body.download === true;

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
    const bundle =
      body.source === "builtin"
        ? await runReportBundle({ source: "builtin" }, { useAi })
        : await runReportBundle(
            { source: "upload", files: uploadFiles },
            { useAi }
          );

    if (!bundle.ok) {
      return NextResponse.json(
        { error: "AGENT_STOPPED", agent: bundle.agent },
        { status: 422, headers: { "Cache-Control": "no-store" } }
      );
    }

    const html = renderReportHtml(bundle);

    const headers: Record<string, string> = {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
    };

    if (download) {
      const yyyymmdd = bundle.insightReport.generatedAt
        .slice(0, 10)
        .replace(/-/g, "");
      headers["Content-Disposition"] =
        `attachment; filename="bao_cao_dong_xanh_${yyyymmdd}.html"`;
    }

    return new NextResponse(html, {
      status: 200,
      headers,
    });
  } catch (err) {
    if (err instanceof ReportSelfCheckError) {
      return NextResponse.json(
        { error: "REPORT_SELF_CHECK_FAILED", checks: err.checks },
        { status: 422, headers: { "Cache-Control": "no-store" } }
      );
    }

    const apiKey = process.env.GEMINI_API_KEY?.trim() || "";
    const msg = sanitizeSecret(
      err instanceof Error ? err.message : "REPORT_EXECUTION_ERROR",
      apiKey
    );
    return NextResponse.json(
      { error: msg },
      { status: 422, headers: { "Cache-Control": "no-store" } }
    );
  }
}
