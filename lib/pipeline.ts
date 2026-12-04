import fs from "node:fs/promises";
import path from "node:path";
import { enrich, type EnrichResult } from "./enrich";
import { gate1, type Gate1Result } from "./gate1";
import { prepare, type PrepareResult, type SourceFileInput } from "./prepare";

export type Gate1FileResult = Gate1Result & { fileName: string };

export interface PipelineRawTexts {
  "source_A.csv": string;
  "source_B.csv": string;
  "events.csv": string;
  sources: SourceFileInput[];
}

export interface PipelineSuccess {
  ok: true;
  rawTexts: PipelineRawTexts;
  prep: PrepareResult;
  enriched: EnrichResult;
  durationMs: number;
}

export interface PipelineGate1Failure {
  ok: false;
  gate1Results: Gate1FileResult[];
}

export type PipelineResult = PipelineSuccess | PipelineGate1Failure;

let cachedPipelinePromise: Promise<PipelineResult> | null = null;

async function executePipeline(): Promise<PipelineResult> {
  const startedAt = performance.now();
  const dataDir = path.join(process.cwd(), "data_de03");

  const [textA, textB, eventsText] = await Promise.all([
    fs.readFile(path.join(dataDir, "source_A.csv"), "utf8"),
    fs.readFile(path.join(dataDir, "source_B.csv"), "utf8"),
    fs.readFile(path.join(dataDir, "events.csv"), "utf8"),
  ]);

  const sources: SourceFileInput[] = [
    { fileName: "source_A.csv", text: textA },
    { fileName: "source_B.csv", text: textB },
  ];

  const gate1Results: Gate1FileResult[] = sources.map(({ fileName, text }) => ({
    fileName,
    ...gate1(fileName, text),
  }));

  if (gate1Results.some((item) => !item.ok)) {
    return {
      ok: false,
      gate1Results,
    };
  }

  const prep = prepare(sources);
  const enriched = enrich(prep.clean, undefined, eventsText);
  const durationMs = Math.round(performance.now() - startedAt);

  return {
    ok: true,
    rawTexts: {
      "source_A.csv": textA,
      "source_B.csv": textB,
      "events.csv": eventsText,
      sources,
    },
    prep,
    enriched,
    durationMs,
  };
}

/**
 * Execute Gate 1, Module 02 prepare, and Module 03 enrich on data_de03
 * with a module-level cached Promise so repeated requests on the same instance
 * reuse the computed result.
 */
export function runPipeline(): Promise<PipelineResult> {
  if (!cachedPipelinePromise) {
    cachedPipelinePromise = executePipeline().catch((error) => {
      cachedPipelinePromise = null;
      throw error;
    });
  }
  return cachedPipelinePromise;
}
