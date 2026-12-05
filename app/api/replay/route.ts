import fs from "node:fs/promises";
import path from "node:path";
import { NextResponse } from "next/server";
import { runPipeline } from "../../../lib/pipeline";
import { buildQualityReport } from "../../../lib/quality";
import { buildBaseState, runReplayScenario } from "../../../lib/replay";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_REPLAY_BYTES = 4_000_000;

interface ReplayRequestBody {
  dataset?: unknown;
  replayText?: unknown;
}

/**
 * Load default replay_batch.csv or provided replayText onto an isolated copy
 * of the historical De_03 state and return deterministic idempotency verification.
 */
export async function POST(request: Request) {
  let body: ReplayRequestBody;
  try {
    body = (await request.json()) as ReplayRequestBody;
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

  let replayText: string;
  if (body.replayText !== undefined) {
    if (typeof body.replayText !== "string") {
      return NextResponse.json(
        { error: "INVALID_REPLAY_TEXT: replayText phải là chuỗi CSV." },
        { status: 400 }
      );
    }
    if (Buffer.byteLength(body.replayText, "utf8") > MAX_REPLAY_BYTES) {
      return NextResponse.json(
        {
          error: `PAYLOAD_TOO_LARGE: replayText vượt quá giới hạn ${MAX_REPLAY_BYTES} byte.`,
        },
        { status: 413 }
      );
    }
    replayText = body.replayText;
  } else {
    replayText = await fs.readFile(
      path.join(process.cwd(), "data_de03", "replay_batch.csv"),
      "utf8"
    );
    if (Buffer.byteLength(replayText, "utf8") > MAX_REPLAY_BYTES) {
      return NextResponse.json(
        {
          error: `PAYLOAD_TOO_LARGE: replay_batch.csv vượt quá giới hạn ${MAX_REPLAY_BYTES} byte.`,
        },
        { status: 413 }
      );
    }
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
          error: "GATE2_BLOCKED: Không thể chạy replay vì không đạt Gate 2.",
          gate2: quality.gate2,
        },
        { status: 422 }
      );
    }

    const baseState = buildBaseState(pipeline);
    const scenario = runReplayScenario(baseState, replayText);

    if (!scenario.ok) {
      return NextResponse.json(
        {
          error: scenario.code,
          message: scenario.message,
          details: scenario.details,
          stateUnchanged: true,
          baseSummary: scenario.baseBefore,
        },
        { status: 422 }
      );
    }

    const durationMs = Math.round(performance.now() - startedAt);

    return NextResponse.json(
      {
        base: scenario.baseBefore,
        baseAfter: scenario.baseAfter,
        report: scenario.run1Report,
        run1: scenario.run1Summary,
        run2: scenario.run2Summary,
        secondLoad: scenario.secondLoadSummary,
        secondLoadReport: scenario.secondLoadReport,
        identical: scenario.identical,
        secondLoadAddedKeys: scenario.secondLoadAddedKeys,
        stageDurationsMs: scenario.durationMs,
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
            : "INTERNAL_ERROR: Lỗi xử lý replay.",
      },
      { status: 500 }
    );
  }
}
