import fs from "node:fs/promises";
import path from "node:path";
import { enrich } from "./enrich";
import { gate1 } from "./gate1";
import type { Gate1FileResult, PipelineResult } from "./pipeline";
import { prepare, type SourceFileInput } from "./prepare";

export type PipelineInputResult = PipelineResult & {
  dimensionSource: "data_de03";
};

/**
 * Execute Gate 1 -> prepare -> enrich cleanly from user-provided CSV sources
 * using dimension tables, targets, and events from data_de03 without using
 * runPipeline()'s module-level cache.
 */
export async function runPipelineFromSources(
  sources: SourceFileInput[]
): Promise<PipelineInputResult> {
  if (!Array.isArray(sources) || sources.length === 0) {
    throw new Error(
      "INVALID_SOURCES: Danh sách tệp nguồn đầu vào không được rỗng."
    );
  }

  const startedAt = performance.now();

  const gate1Results: Gate1FileResult[] = sources.map(({ fileName, text }) => ({
    fileName,
    ...gate1(fileName, text),
  }));

  if (gate1Results.some((item) => !item.ok)) {
    return {
      ok: false,
      gate1Results,
      dimensionSource: "data_de03",
    };
  }

  const dataDir = path.join(process.cwd(), "data_de03");
  const eventsText = await fs.readFile(
    path.join(dataDir, "events.csv"),
    "utf8"
  );

  const prep = prepare(sources);
  const enriched = enrich(prep.clean, undefined, eventsText);
  const durationMs = Math.round(performance.now() - startedAt);

  const sourceAText =
    sources.find(
      (s) => path.basename(s.fileName).toLowerCase() === "source_a.csv"
    )?.text ?? "";
  const sourceBText =
    sources.find(
      (s) => path.basename(s.fileName).toLowerCase() === "source_b.csv"
    )?.text ?? "";

  return {
    ok: true,
    rawTexts: {
      "source_A.csv": sourceAText,
      "source_B.csv": sourceBText,
      "events.csv": eventsText,
      sources: [...sources],
    },
    prep,
    enriched,
    durationMs,
    dimensionSource: "data_de03",
  };
}
