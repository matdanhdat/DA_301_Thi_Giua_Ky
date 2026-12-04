import { NextResponse } from "next/server";
import fs from "node:fs/promises";
import path from "node:path";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface FileHealthInfo {
  name: string;
  rows: number | null;
  bytes: number;
  hasUtf8Bom: boolean;
}

function stripUtf8Bom(buffer: Buffer): { text: string; hasUtf8Bom: boolean } {
  const hasUtf8Bom =
    buffer.length >= 3 &&
    buffer[0] === 0xef &&
    buffer[1] === 0xbb &&
    buffer[2] === 0xbf;
  const contentBuffer = hasUtf8Bom ? buffer.subarray(3) : buffer;
  return {
    text: contentBuffer.toString("utf8"),
    hasUtf8Bom,
  };
}

function countCsvDataRows(contentWithoutBom: string): number {
  const lines = contentWithoutBom
    .split(/\r?\n/)
    .filter((line) => line.trim() !== "");
  return Math.max(0, lines.length - 1);
}

export async function GET() {
  try {
    const dataDir = path.join(process.cwd(), "data_de03");
    const entries = await fs.readdir(dataDir, { withFileTypes: true });
    const fileNames = entries
      .filter((entry) => entry.isFile())
      .map((entry) => entry.name)
      .sort((a, b) => a.localeCompare(b));

    const files: FileHealthInfo[] = [];

    for (const name of fileNames) {
      const filePath = path.join(dataDir, name);
      const [stat, buffer] = await Promise.all([
        fs.stat(filePath),
        fs.readFile(filePath),
      ]);
      const { text, hasUtf8Bom } = stripUtf8Bom(buffer);
      const rows = name.toLowerCase().endsWith(".csv")
        ? countCsvDataRows(text)
        : null;

      files.push({
        name,
        rows,
        bytes: stat.size,
        hasUtf8Bom,
      });
    }

    return NextResponse.json(
      {
        status: "ok",
        timestamp: new Date().toISOString(),
        dataDir: "data_de03",
        fileCount: files.length,
        files,
      },
      {
        headers: {
          "Cache-Control": "no-store",
        },
      }
    );
  } catch (error) {
    return NextResponse.json(
      {
        status: "error",
        timestamp: new Date().toISOString(),
        message: error instanceof Error ? error.message : "Failed to read data_de03",
      },
      { status: 500 }
    );
  }
}
