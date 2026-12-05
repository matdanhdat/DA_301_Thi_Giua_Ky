import { NextResponse } from "next/server";
import { attributeReturnRateChange } from "../../../lib/attribution";
import { runPipeline } from "../../../lib/pipeline";
import { buildQualityReport } from "../../../lib/quality";
import { LEAD_GROUP_DEFINITION } from "../../../lib/returns";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface AttributionRequestBody {
  dataset?: unknown;
}

/**
 * Run cached pipeline -> Gate 2 quality check -> Q3->Q4 return-rate attribution
 * across category, region, channel, segment, and leadGroup.
 */
export async function POST(request: Request) {
  let body: AttributionRequestBody;
  try {
    body = (await request.json()) as AttributionRequestBody;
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

    const rows = pipeline.enriched.rows;
    const attribution = {
      category: attributeReturnRateChange(rows, "category"),
      region: attributeReturnRateChange(rows, "region"),
      channel: attributeReturnRateChange(rows, "channel"),
      segment: attributeReturnRateChange(rows, "segment"),
      leadGroup: attributeReturnRateChange(rows, "leadGroup"),
    };

    const durationMs = Math.round(performance.now() - startedAt);

    return NextResponse.json(
      {
        attribution,
        leadGroupDefinition: LEAD_GROUP_DEFINITION,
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
            : "INTERNAL_ERROR: Lỗi tính attribution tỷ lệ trả lại.",
      },
      { status: 500 }
    );
  }
}
