import { NextResponse } from "next/server";
import { buildCsvExports, type ExportFileName } from "../../../lib/export";
import { runPipeline } from "../../../lib/pipeline";
import { buildQualityReport } from "../../../lib/quality";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ALLOWED_EXPORT_FILES = new Set<ExportFileName>([
  "clean",
  "quarantine",
  "duplicates",
]);

/**
 * GET /api/export (manifest) or GET /api/export?file=...&part=N (CSV part download).
 * Runs full pipeline + Gate 2 and blocks with 422 if Gate 2 fails.
 */
export async function GET(request: Request) {
  try {
    const startedAt = performance.now();
    const { searchParams } = new URL(request.url);
    const fileParam = searchParams.get("file");
    const partParam = searchParams.get("part");
    const isManifestRequest = fileParam === null && partParam === null;

    if (!isManifestRequest) {
      if (
        fileParam === null ||
        !ALLOWED_EXPORT_FILES.has(fileParam as ExportFileName)
      ) {
        return NextResponse.json(
          {
            error:
              "INVALID_FILE: Tham số file phải là clean, quarantine hoặc duplicates.",
          },
          { status: 400 }
        );
      }

      if (partParam === null || !/^[1-9]\d*$/.test(partParam)) {
        return NextResponse.json(
          {
            error:
              "INVALID_PART: Tham số part phải là số nguyên dương bắt đầu từ 1.",
          },
          { status: 400 }
        );
      }
    }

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
      pipeline.durationMs
    );

    const exportBundle = buildCsvExports(
      pipeline.prep,
      pipeline.enriched,
      report.gate2
    );

    if (!exportBundle.ok) {
      return NextResponse.json(
        {
          error: "GATE2_BLOCKED: Không thể xuất tệp do không đạt Gate 2.",
          gate2: exportBundle.gate2,
        },
        { status: 422 }
      );
    }

    if (isManifestRequest) {
      const durationMs = Math.round(performance.now() - startedAt);
      return NextResponse.json(
        {
          files: exportBundle.manifest,
          durationMs,
        },
        {
          status: 200,
          headers: { "Cache-Control": "no-store" },
        }
      );
    }

    const targetFile = exportBundle.files.find(
      (entry) => entry.file === fileParam
    );
    const partNumber = Number(partParam);

    if (!targetFile || partNumber < 1 || partNumber > targetFile.parts) {
      return NextResponse.json(
        {
          error: `INVALID_PART_RANGE: Tham số part=${partNumber} vượt quá số phần hiện có (${targetFile?.parts ?? 0}) của ${fileParam}.`,
        },
        { status: 400 }
      );
    }

    const filename = targetFile.filenames[partNumber - 1];
    const csvContent = targetFile.partContents[partNumber - 1];

    return new NextResponse(csvContent, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "INTERNAL_ERROR: Lỗi xử lý xuất tệp.",
      },
      { status: 500 }
    );
  }
}
