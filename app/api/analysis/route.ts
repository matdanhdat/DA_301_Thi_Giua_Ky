import { NextResponse } from "next/server";
import { decomposeQ3Q4 } from "../../../lib/decompose";
import {
  computeKpis,
  MONTHS_2025,
  MONTHS_Q3,
  MONTHS_Q4,
} from "../../../lib/kpi";
import { runPipeline } from "../../../lib/pipeline";
import { buildQualityReport } from "../../../lib/quality";
import {
  compareReturnRates,
  DESCRIPTIVE_NOTE,
  LEAD_GROUP_DEFINITION,
} from "../../../lib/returns";
import { loadTargets } from "../../../lib/targets";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface AnalysisRequestBody {
  dataset?: unknown;
}

/**
 * Run cached pipeline -> Gate 2 quality check -> KPIs (2025, Q3, Q4),
 * Q3->Q4 decompositions across 4 dimensions, and descriptive return rate tables.
 */
export async function POST(request: Request) {
  let body: AnalysisRequestBody;
  try {
    body = (await request.json()) as AnalysisRequestBody;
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

    const targets = loadTargets();
    const rows = pipeline.enriched.rows;

    const kpis = {
      year2025: computeKpis(rows, targets, MONTHS_2025),
      q3: computeKpis(rows, targets, MONTHS_Q3),
      q4: computeKpis(rows, targets, MONTHS_Q4),
    };

    const decomposition = {
      region: decomposeQ3Q4(rows, "region"),
      channel: decomposeQ3Q4(rows, "channel"),
      category: decomposeQ3Q4(rows, "category"),
      segment: decomposeQ3Q4(rows, "segment"),
    };

    const returns = {
      category: compareReturnRates(rows, "category"),
      region: compareReturnRates(rows, "region"),
      channel: compareReturnRates(rows, "channel"),
      segment: compareReturnRates(rows, "segment"),
      leadGroup: compareReturnRates(rows, "leadGroup"),
    };

    const durationMs = Math.round(performance.now() - startedAt);

    return NextResponse.json(
      {
        kpis,
        decomposition,
        returns,
        leadGroupDefinition: LEAD_GROUP_DEFINITION,
        note: DESCRIPTIVE_NOTE,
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
            : "INTERNAL_ERROR: Lỗi phân tích KPI.",
      },
      { status: 500 }
    );
  }
}
