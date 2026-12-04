import { NextResponse } from "next/server";
import fs from "node:fs/promises";
import path from "node:path";
import { gate1 } from "../../../lib/gate1";
import { prepare } from "../../../lib/prepare";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const DATASET_FILES = ["source_A.csv", "source_B.csv"] as const;
const SAMPLE_LIMIT = 5;

interface PrepareRequestBody {
  dataset?: unknown;
}

/**
 * Run Gate 1 followed by Module 02 prepare pipeline on dataset "de03",
 * returning reconciliation metrics, reasonCounts, cleanRatio, durationMs,
 * and up to 5 sample rows per output bucket.
 */
export async function POST(request: Request) {
  let body: PrepareRequestBody;
  try {
    body = (await request.json()) as PrepareRequestBody;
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

    const loadedFiles = await Promise.all(
      DATASET_FILES.map(async (fileName) => {
        const text = await fs.readFile(path.join(dataDir, fileName), "utf8");
        return { fileName, text };
      })
    );

    const gate1Results = loadedFiles.map(({ fileName, text }) => ({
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

    const result = prepare(loadedFiles);
    const durationMs = Math.round(performance.now() - startedAt);

    return NextResponse.json(
      {
        reconciliation: result.reconciliation,
        reasonCounts: result.reasonCounts,
        cleanRatio: result.cleanRatio,
        durationMs,
        samples: {
          clean: result.clean.slice(0, SAMPLE_LIMIT),
          quarantine: result.quarantine.slice(0, SAMPLE_LIMIT),
          duplicates: result.duplicates.slice(0, SAMPLE_LIMIT),
        },
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "INTERNAL_ERROR: Lỗi xử lý prepare.",
      },
      { status: 500 }
    );
  }
}
