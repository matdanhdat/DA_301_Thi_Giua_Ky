import { NextResponse } from "next/server";
import { MAX_UPLOAD_BYTES, validateUploadFiles } from "../../../../lib/agent";
import { buildCsvExports, type ExportFileName } from "../../../../lib/export";
import { runPipeline } from "../../../../lib/pipeline";
import { runPipelineFromSources } from "../../../../lib/pipeline_input";
import { buildQualityReport } from "../../../../lib/quality";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const ALLOWED_EXPORT_FILES = new Set<ExportFileName>([
  "clean",
  "quarantine",
  "duplicates",
]);

interface AgentExportRequestBody {
  source?: unknown;
  files?: unknown;
  file?: unknown;
  part?: unknown;
}

/**
 * Export split CSV parts (clean, quarantine, or duplicates) from builtin or
 * validated upload sources after passing Gate 1 and Gate 2.
 */
export async function POST(request: Request) {
  let body: AgentExportRequestBody;
  try {
    body = (await request.json()) as AgentExportRequestBody;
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

  if (
    typeof body.file !== "string" ||
    !ALLOWED_EXPORT_FILES.has(body.file as ExportFileName)
  ) {
    return NextResponse.json(
      {
        error:
          "INVALID_FILE: Trường file phải là clean, quarantine hoặc duplicates.",
      },
      { status: 400 }
    );
  }

  const partNumber = body.part === undefined ? 1 : body.part;
  if (
    typeof partNumber !== "number" ||
    !Number.isSafeInteger(partNumber) ||
    partNumber < 1
  ) {
    return NextResponse.json(
      {
        error:
          "INVALID_PART: Trường part phải là số nguyên dương bắt đầu từ 1.",
      },
      { status: 400 }
    );
  }

  if (body.source !== "builtin" && body.source !== "upload") {
    return NextResponse.json(
      {
        error:
          'INVALID_SOURCE: Trường source phải là "builtin" hoặc "upload".',
      },
      { status: 400 }
    );
  }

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
  }

  try {
    const pipeline =
      body.source === "builtin"
        ? await runPipeline()
        : await runPipelineFromSources(uploadFiles);

    if (!pipeline.ok) {
      return NextResponse.json(
        {
          error: "GATE1_FAILED: Dữ liệu đầu vào không vượt qua Gate 1.",
          gate1Results: pipeline.gate1Results,
          stateUnchanged: true,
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
          stateUnchanged: true,
        },
        { status: 422 }
      );
    }

    const targetFile = exportBundle.files.find(
      (entry) => entry.file === body.file
    );

    if (!targetFile || partNumber > targetFile.parts) {
      return NextResponse.json(
        {
          error: `INVALID_PART_RANGE: Tham số part=${partNumber} vượt quá số phần hiện có (${targetFile?.parts ?? 0}) của ${body.file}.`,
        },
        { status: 400 }
      );
    }

    const filename = targetFile.filenames[partNumber - 1];
    const csvContent = targetFile.partContents[partNumber - 1];
    const partBytes = Buffer.byteLength(csvContent, "utf8");
    if (partBytes >= MAX_UPLOAD_BYTES) {
      return NextResponse.json(
        {
          error: `EXPORT_PART_TOO_LARGE: Phần ${partNumber} có dung lượng ${partBytes} byte vượt ngưỡng < 4.000.000 byte.`,
        },
        { status: 422 }
      );
    }

    return new NextResponse(csvContent, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    const msg =
      error instanceof Error ? error.message : "INTERNAL_EXPORT_FAILURE";
    return NextResponse.json(
      {
        error: msg,
        stateUnchanged: true,
      },
      { status: 422 }
    );
  }
}
