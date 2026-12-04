import { NextResponse } from "next/server";
import fs from "node:fs/promises";
import path from "node:path";
import { enrich } from "../../../lib/enrich";
import { gate1 } from "../../../lib/gate1";
import { prepare } from "../../../lib/prepare";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const DATASET_FILES = ["source_A.csv", "source_B.csv"] as const;
const SAMPLE_LIMIT = 5;

interface EnrichRequestBody {
  dataset?: unknown;
}

/**
 * Run Gate 1, Module 02 prepare, and Module 03 enrich on dataset "de03",
 * returning summary metrics, durationMs, and up to 5 sample EnrichedRows.
 */
export async function POST(request: Request) {
  let body: EnrichRequestBody;
  try {
    body = (await request.json()) as EnrichRequestBody;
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
    const dataDir = path.join(process.cwd(), "data_de03");

    const [loadedSources, eventsText] = await Promise.all([
      Promise.all(
        DATASET_FILES.map(async (fileName) => {
          const text = await fs.readFile(path.join(dataDir, fileName), "utf8");
          return { fileName, text };
        })
      ),
      fs.readFile(path.join(dataDir, "events.csv"), "utf8"),
    ]);

    const gate1Results = loadedSources.map(({ fileName, text }) => ({
      fileName,
      ...gate1(fileName, text),
    }));

    const failedGate1 = gate1Results.filter((item) => !item.ok);
    if (failedGate1.length > 0) {
      return NextResponse.json(
        {
          error: "GATE1_FAILED: Dữ liệu nguồn không vượt qua Gate 1.",
          results: gate1Results,
        },
        { status: 422 }
      );
    }

    const prepareResult = prepare(loadedSources);
    const enrichResult = enrich(prepareResult.clean, undefined, eventsText);
    const durationMs = Math.round(performance.now() - startedAt);

    return NextResponse.json(
      {
        ...enrichResult.summary,
        durationMs,
        samples: enrichResult.rows.slice(0, SAMPLE_LIMIT),
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "INTERNAL_ERROR: Lỗi xử lý enrich.",
      },
      { status: 500 }
    );
  }
}
