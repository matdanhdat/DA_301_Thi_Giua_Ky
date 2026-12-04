import { NextResponse } from "next/server";
import fs from "node:fs/promises";
import path from "node:path";
import { gate1, type Gate1Result } from "../../../lib/gate1";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_TEXT_BYTES = 4 * 1024 * 1024;
const DATASET_FILES = ["source_A.csv", "source_B.csv"] as const;

interface Gate1FileResult extends Gate1Result {
  fileName: string;
}

interface Gate1RequestBody {
  dataset?: unknown;
  fileName?: unknown;
  text?: unknown;
}

/**
 * Validate either the built-in de03 dataset files or an uploaded CSV text payload.
 */
export async function POST(request: Request) {
  let body: Gate1RequestBody;
  try {
    body = (await request.json()) as Gate1RequestBody;
  } catch {
    return NextResponse.json(
      { error: "INVALID_JSON: Body JSON không hợp lệ." },
      { status: 400 }
    );
  }

  if (!body || typeof body !== "object") {
    return NextResponse.json(
      {
        error:
          'INVALID_REQUEST: Body phải là { dataset: "de03" } hoặc { fileName, text }.',
      },
      { status: 400 }
    );
  }

  try {
    if (body.dataset === "de03") {
      const dataDir = path.join(process.cwd(), "data_de03");
      const results: Gate1FileResult[] = await Promise.all(
        DATASET_FILES.map(async (fileName) => {
          const filePath = path.join(dataDir, fileName);
          const text = await fs.readFile(filePath, "utf8");
          return {
            fileName,
            ...gate1(fileName, text),
          };
        })
      );

      const allOk = results.every((item) => item.ok);
      return NextResponse.json(
        { results, allOk },
        { headers: { "Cache-Control": "no-store" } }
      );
    }

    if (typeof body.fileName === "string" && typeof body.text === "string") {
      if (body.fileName.trim() === "") {
        return NextResponse.json(
          { error: "INVALID_REQUEST: Trường fileName không được để trống." },
          { status: 400 }
        );
      }

      const byteLength = Buffer.byteLength(body.text, "utf8");
      if (byteLength > MAX_TEXT_BYTES) {
        return NextResponse.json(
          {
            error: `PAYLOAD_TOO_LARGE: Nội dung text (${byteLength} bytes) vượt quá giới hạn tối đa 4MB (${MAX_TEXT_BYTES} bytes).`,
          },
          { status: 413 }
        );
      }

      const result = gate1(body.fileName, body.text);
      const results: Gate1FileResult[] = [
        { fileName: body.fileName, ...result },
      ];

      return NextResponse.json(
        { results, allOk: result.ok },
        { headers: { "Cache-Control": "no-store" } }
      );
    }

    return NextResponse.json(
      {
        error:
          'INVALID_REQUEST: Body phải là { dataset: "de03" } hoặc { fileName, text }.',
      },
      { status: 400 }
    );
  } catch (error) {
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "INTERNAL_ERROR: Lỗi xử lý Gate 1.",
      },
      { status: 500 }
    );
  }
}
