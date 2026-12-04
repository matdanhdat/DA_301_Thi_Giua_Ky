import assert from "node:assert/strict";
import crypto from "node:crypto";
import test from "node:test";
import { GET } from "../app/api/export/route";
import { parseCsv } from "../lib/csv";
import { enrich } from "../lib/enrich";
import {
  buildCsvExports,
  CLEAN_EXPORT_HEADERS,
  DUPLICATES_EXPORT_HEADERS,
  QUARANTINE_EXPORT_HEADERS,
  UTF8_BOM,
} from "../lib/export";
import { gate2 } from "../lib/gate2";
import { runPipeline } from "../lib/pipeline";
import { prepare } from "../lib/prepare";
import { buildQualityReport } from "../lib/quality";

function mergeExportParts(partContents: string[]): string {
  return partContents
    .map((part, index) => {
      if (index === 0) {
        return part;
      }
      const withoutBom = part.startsWith(UTF8_BOM) ? part.slice(1) : part;
      const firstNewline = withoutBom.indexOf("\n");
      return firstNewline === -1 ? "" : withoutBom.slice(firstNewline + 1);
    })
    .join("");
}

function sha256(content: string): string {
  return crypto.createHash("sha256").update(content, "utf8").digest("hex");
}

test("merged CSV parts match exact row counts, headers, and BOM prefix", async () => {
  const pipeline = await runPipeline();
  assert.equal(pipeline.ok, true);
  if (!pipeline.ok) return;

  const report = buildQualityReport(
    pipeline.rawTexts.sources,
    pipeline.prep,
    pipeline.enriched,
    pipeline.durationMs
  );
  const exp = buildCsvExports(pipeline.prep, pipeline.enriched, report.gate2);
  assert.equal(exp.ok, true);
  if (!exp.ok) return;

  const cleanFile = exp.files.find((f) => f.file === "clean");
  const quarantineFile = exp.files.find((f) => f.file === "quarantine");
  const duplicatesFile = exp.files.find((f) => f.file === "duplicates");
  assert.ok(cleanFile && quarantineFile && duplicatesFile);

  for (const file of exp.files) {
    for (const part of file.partContents) {
      assert.equal(part.startsWith(UTF8_BOM), true);
      assert.ok(Buffer.byteLength(part, "utf8") < 4_000_000);
    }
  }

  const parsedClean = parseCsv(mergeExportParts(cleanFile.partContents));
  const parsedQuarantine = parseCsv(
    mergeExportParts(quarantineFile.partContents)
  );
  const parsedDuplicates = parseCsv(
    mergeExportParts(duplicatesFile.partContents)
  );

  assert.equal(parsedClean.rows.length, 45120);
  assert.equal(parsedQuarantine.rows.length, 2880);
  assert.equal(parsedDuplicates.rows.length, 480);

  assert.deepEqual(parsedClean.headers, [...CLEAN_EXPORT_HEADERS]);
  assert.deepEqual(parsedQuarantine.headers, [...QUARANTINE_EXPORT_HEADERS]);
  assert.deepEqual(parsedDuplicates.headers, [...DUPLICATES_EXPORT_HEADERS]);
});

test("clean export has 4 parts with 15000, 15000, 15000, 120 rows and each part < 4MB", async () => {
  const pipeline = await runPipeline();
  assert.equal(pipeline.ok, true);
  if (!pipeline.ok) return;

  const report = buildQualityReport(
    pipeline.rawTexts.sources,
    pipeline.prep,
    pipeline.enriched,
    pipeline.durationMs
  );
  const exp = buildCsvExports(pipeline.prep, pipeline.enriched, report.gate2);
  assert.equal(exp.ok, true);
  if (!exp.ok) return;

  const cleanFile = exp.files.find((f) => f.file === "clean");
  assert.ok(cleanFile);

  assert.equal(cleanFile.parts, 4);
  assert.deepEqual(cleanFile.filenames, [
    "clean_part1of4.csv",
    "clean_part2of4.csv",
    "clean_part3of4.csv",
    "clean_part4of4.csv",
  ]);
  const rowCountsPerPart = cleanFile.partContents.map(
    (part) => parseCsv(part).rows.length
  );
  assert.deepEqual(rowCountsPerPart, [15000, 15000, 15000, 120]);
  for (const bytes of cleanFile.bytesPerPart) {
    assert.ok(bytes < 4_000_000);
  }
});

test("independent calculations and cross-file invariants hold on De_03 exports", async () => {
  const pipeline = await runPipeline();
  assert.equal(pipeline.ok, true);
  if (!pipeline.ok) return;

  const report = buildQualityReport(
    pipeline.rawTexts.sources,
    pipeline.prep,
    pipeline.enriched,
    pipeline.durationMs
  );
  const exp = buildCsvExports(pipeline.prep, pipeline.enriched, report.gate2);
  assert.equal(exp.ok, true);
  if (!exp.ok) return;

  const cleanFile = exp.files.find((f) => f.file === "clean");
  const quarantineFile = exp.files.find((f) => f.file === "quarantine");
  const duplicatesFile = exp.files.find((f) => f.file === "duplicates");
  assert.ok(cleanFile && quarantineFile && duplicatesFile);

  const cleanRows = parseCsv(mergeExportParts(cleanFile.partContents)).rows;
  const quarantineRows = parseCsv(
    mergeExportParts(quarantineFile.partContents)
  ).rows;
  const duplicateRows = parseCsv(
    mergeExportParts(duplicatesFile.partContents)
  ).rows;

  let sumRevenue = 0;
  let sumGrossProfit = 0;
  const cleanIds = new Set<string>();
  const cleanPairs = new Set<string>();
  const regions = new Set<string>();

  for (const row of cleanRows) {
    sumRevenue += Number(row.revenue);
    sumGrossProfit += Number(row.gross_profit);
    cleanIds.add(row.record_id);
    cleanPairs.add(`${row.source_file}:${row.source_row}`);
    regions.add(row.region);

    if (row.event_count === "0") {
      assert.equal(row.event_score_mean, "");
    }
  }

  assert.equal(sumRevenue, 32418510810);
  assert.equal(sumGrossProfit, 9134611616);
  assert.equal(cleanIds.size, 45120);
  assert.deepEqual([...regions].sort(), ["BAC", "NAM", "TRUNG"]);

  const quarantinePairs = new Set<string>();
  for (const q of quarantineRows) {
    assert.ok(q.source_file.trim().length > 0);
    const rowNum = Number(q.source_row);
    assert.ok(Number.isInteger(rowNum) && rowNum >= 1);
    assert.ok(q.reason.trim().length > 0);
    if (q.record_id !== "") {
      assert.equal(cleanIds.has(q.record_id), false);
    }
    const pair = `${q.source_file}:${q.source_row}`;
    assert.equal(cleanPairs.has(pair), false);
    quarantinePairs.add(pair);
  }
  assert.equal(quarantinePairs.size, 2880);

  const duplicatePairs = new Set<string>();
  for (const d of duplicateRows) {
    assert.ok(d.source_file.trim().length > 0);
    const rowNum = Number(d.source_row);
    assert.ok(Number.isInteger(rowNum) && rowNum >= 1);
    assert.ok(d.reason.trim().length > 0);
    assert.equal(d.source_file, "source_B.csv");
    assert.ok(d.reason.startsWith("DUPLICATE_OF_source_B.csv:"));
    assert.equal(cleanIds.has(d.record_id), true);

    const pair = `${d.source_file}:${d.source_row}`;
    assert.equal(cleanPairs.has(pair), false);
    assert.equal(quarantinePairs.has(pair), false);
    duplicatePairs.add(pair);
  }
  assert.equal(duplicatePairs.size, 480);
});

test("buildCsvExports is deterministic byte-for-byte across repeated calls", async () => {
  const pipeline = await runPipeline();
  assert.equal(pipeline.ok, true);
  if (!pipeline.ok) return;

  const report = buildQualityReport(
    pipeline.rawTexts.sources,
    pipeline.prep,
    pipeline.enriched,
    pipeline.durationMs
  );
  const exp1 = buildCsvExports(pipeline.prep, pipeline.enriched, report.gate2);
  const exp2 = buildCsvExports(pipeline.prep, pipeline.enriched, report.gate2);
  assert.equal(exp1.ok && exp2.ok, true);
  if (!exp1.ok || !exp2.ok) return;

  for (let i = 0; i < exp1.files.length; i++) {
    assert.deepEqual(
      exp1.files[i].partContents.map(sha256),
      exp2.files[i].partContents.map(sha256)
    );
  }
});

test("GET /api/export validates query params, returns manifest, and serves CSV parts", async () => {
  const manifestRes = await GET(new Request("http://localhost/api/export"));
  assert.equal(manifestRes.status, 200);
  const manifestJson = (await manifestRes.json()) as {
    files: Array<{
      file: string;
      rows: number;
      parts: number;
      filenames: string[];
      bytesPerPart: number[];
    }>;
    durationMs: number;
  };
  assert.equal(manifestJson.files.length, 3);
  assert.equal(typeof manifestJson.durationMs, "number");

  const dupPartRes = await GET(
    new Request("http://localhost/api/export?file=duplicates&part=1")
  );
  assert.equal(dupPartRes.status, 200);
  assert.equal(
    dupPartRes.headers.get("content-type"),
    "text/csv; charset=utf-8"
  );
  assert.equal(
    dupPartRes.headers.get("content-disposition"),
    'attachment; filename="duplicates.csv"'
  );
  assert.equal(dupPartRes.headers.get("cache-control"), "no-store");

  const badFileRes = await GET(
    new Request("http://localhost/api/export?file=wrong&part=1")
  );
  assert.equal(badFileRes.status, 400);

  const zeroPartRes = await GET(
    new Request("http://localhost/api/export?file=clean&part=0")
  );
  assert.equal(zeroPartRes.status, 400);

  const overPartRes = await GET(
    new Request("http://localhost/api/export?file=duplicates&part=2")
  );
  assert.equal(overPartRes.status, 400);
});

test("buildCsvExports blocks and produces no files when Gate 2 fails", () => {
  const smallCsv =
    "record_id,record_date,branch_id,product_id,dealer_id,channel,quantity,unit_price,unit_cost,discount_rate,status,lead_days\n" +
    "D03-S1,2025-03-01,U001,P001,C00001,DIRECT,2,20000,10000,0,COMPLETED,3\n";
  const prep = prepare([{ fileName: "source_A.csv", text: smallCsv }]);
  const enriched = enrich(
    prep.clean,
    undefined,
    "event_id,record_id,event_type,event_date,event_score\n"
  );
  const g2 = gate2({
    rawTotal: prep.reconciliation.rawRows,
    clean: enriched.summary.rows,
    completedClean: enriched.summary.statusCounts.COMPLETED,
    cleanByQuarter: { Q3: 0, Q4: 0 },
  });
  assert.equal(g2.ok, false);

  const blocked = buildCsvExports(prep, enriched, g2);
  assert.equal(blocked.ok, false);
  assert.equal(Object.hasOwn(blocked, "files"), false);
});
