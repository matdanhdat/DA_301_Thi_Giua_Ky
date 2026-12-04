import { NextResponse } from "next/server";
import { runPipeline } from "../../../lib/pipeline";
import { buildQualityReport } from "../../../lib/quality";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface QualityRequestBody {
  dataset?: unknown;
}

/**
 * Run the cached Module 04 pipeline (Gate 1 -> prepare -> enrich),
 * build before/after quality report + Gate 2 verdict, and return JSON.
 */
export async function POST(request: Request) {
  let body: QualityRequestBody;
  try {
    body = (await request.json()) as QualityRequestBody;
  } catch {
    return NextResponse.json(
      { error: "INVALID_JSON: Body JSON không hợp lệ." },
      { status: 400 }
    );
  }

  if (!body || typeof body !== "object" || body.dataset !== "de03") {
    return NextResponse.json(
      { error: 'INVALID_REQUEST: Body phải là { dataset: "de03" }.' },
      { status: 400 }
    );
  }

  try {
    const startedAt = performance.now();
    const pipeline = await runPipeline();

    if (!pipeline.ok) {
      return NextResponse.json(
        {
          error: "GATE1_FAILED: Dữ liệu nguồn không vượt qua Gate 1.",
          results: pipeline.gate1Results,
        },
        { status: 422 }
      );
    }

    const report = buildQualityReport(
      pipeline.rawTexts.sources,
      pipeline.prep,
      pipeline.enriched,
      Math.round(performance.now() - startedAt)
    );
    report.durationMs = Math.round(performance.now() - startedAt);

    if (!report.gate2.ok) {
      return NextResponse.json(report, {
        status: 422,
        headers: { "Cache-Control": "no-store" },
      });
    }

    return NextResponse.json(report, {
      status: 200,
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "INTERNAL_ERROR: Lỗi tạo báo cáo chất lượng.",
      },
      { status: 500 }
    );
  }
}
