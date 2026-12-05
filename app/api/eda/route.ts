import { NextResponse } from "next/server";
import { computeEda } from "../../../lib/eda";
import { runPipeline } from "../../../lib/pipeline";
import { buildQualityReport } from "../../../lib/quality";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface EdaRequestBody {
  dataset?: unknown;
}

/**
 * Run cached pipeline -> Gate 2 quality check -> descriptive EDA on COMPLETED rows.
 */
export async function POST(request: Request) {
  let body: EdaRequestBody;
  try {
    body = (await request.json()) as EdaRequestBody;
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

    const quality = buildQualityReport(
      pipeline.rawTexts.sources,
      pipeline.prep,
      pipeline.enriched,
      pipeline.durationMs
    );

    if (!quality.gate2.ok) {
      return NextResponse.json(
        {
          error: "GATE2_BLOCKED: Không thể phân tích vì không đạt Gate 2.",
          gate2: quality.gate2,
        },
        { status: 422 }
      );
    }

    const eda = computeEda(pipeline.enriched.rows);
    const durationMs = Math.round(performance.now() - startedAt);

    return NextResponse.json(
      {
        ...eda,
        gate2: quality.gate2,
        durationMs,
      },
      {
        status: 200,
        headers: { "Cache-Control": "no-store" },
      }
    );
  } catch (error) {
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "INTERNAL_ERROR: Lỗi tính thống kê mô tả EDA.",
      },
      { status: 500 }
    );
  }
}
