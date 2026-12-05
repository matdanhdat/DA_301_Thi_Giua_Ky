import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { POST as exportPost } from "../app/api/agent/export/route";
import { POST as runPost } from "../app/api/agent/run/route";
import {
  type AgentRunResult,
  runAgent,
  type SkillDataPreparationOutput,
  type SkillDiagnosisOutput,
  type SkillKpiOutput,
} from "../lib/agent";
import { parseCsv } from "../lib/csv";
import type { EdaResult } from "../lib/eda";

function assertClose(actual: number | null, expected: number, eps = 1e-6): void {
  assert.notEqual(actual, null);
  assert.ok(
    Math.abs((actual as number) - expected) <= eps,
    `Expected ${actual} within ${eps} of ${expected}`
  );
}

function assertAllFinite(val: unknown, loc = "root"): void {
  if (typeof val === "number") {
    assert.ok(Number.isFinite(val), `Non-finite number at ${loc}: ${val}`);
    return;
  }
  if (Array.isArray(val)) {
    for (let i = 0; i < val.length; i++) {
      assertAllFinite(val[i], `${loc}[${i}]`);
    }
    return;
  }
  if (val && typeof val === "object") {
    for (const [k, v] of Object.entries(val)) {
      assertAllFinite(v, `${loc}.${k}`);
    }
  }
}

function readRealSource(fileName: "source_A.csv" | "source_B.csv"): string {
  return fs.readFileSync(
    path.join(process.cwd(), "data_de03", fileName),
    "utf8"
  );
}

function buildQ1SubsetOfA(): string {
  const textA = readRealSource("source_A.csv");
  const lines = textA.split(/\r?\n/);
  const out = [lines[0]];
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i];
    if (!line) continue;
    if (
      line.includes(",2025-01-") ||
      line.includes(",2025-02-") ||
      line.includes(",2025-03-")
    ) {
      out.push(line);
    }
  }
  return `${out.join("\n")}\n`;
}

function escapeCsvCell(v: string): string {
  if (/[",\r\n]/.test(v)) {
    return `"${v.replace(/"/g, '""')}"`;
  }
  return v;
}

function buildSourceAWithoutQuantity(): string {
  const parsed = parseCsv(readRealSource("source_A.csv"));
  const keptHeaders = parsed.headers.filter(
    (h) => h.trim().toLowerCase() !== "quantity"
  );
  const lines = [
    keptHeaders.map(escapeCsvCell).join(","),
    ...parsed.rows.map((r) =>
      keptHeaders.map((h) => escapeCsvCell(r[h] ?? "")).join(",")
    ),
  ];
  return `${lines.join("\n")}\n`;
}

function assertBuiltinSectionG(res: AgentRunResult): void {
  assert.equal(res.status, "completed");
  assert.equal(res.steps.length, 4);
  assert.equal(res.warnings.length, 0);
  assert.ok(res.steps.every((s) => s.status === "passed"));

  for (let i = 0; i < res.steps.length; i++) {
    assert.ok(res.steps[i].endedAt >= res.steps[i].startedAt);
    if (i > 0) {
      assert.ok(res.steps[i].startedAt >= res.steps[i - 1].startedAt);
    }
  }

  for (const cp of res.checkpoints) {
    if (cp.severity === "blocker") {
      assert.equal(cp.passed, true, `Blocker failed: ${cp.id}`);
    }
  }

  const serialized = JSON.stringify(res);
  assert.equal(serialized.includes("NaN"), false);
  assert.equal(serialized.includes("Infinity"), false);
  assertAllFinite(res);

  const prepOut = res.steps[0].output as SkillDataPreparationOutput;
  assert.equal(prepOut.reconciliation.rawTotal, 48480);
  assert.equal(prepOut.reconciliation.clean, 45120);
  assert.equal(prepOut.reconciliation.quarantine, 2880);
  assert.equal(prepOut.reconciliation.duplicates, 480);
  assert.equal(prepOut.gate2.ok, true);
  assert.equal(prepOut.gate2.blockers.length, 0);
  assert.equal(prepOut.gate2.warnings.length, 0);
  assert.equal(prepOut.dimensionSource, "data_de03");

  const edaOut = res.steps[1].output as EdaResult;
  assert.equal(edaOut.summary.n, 39880);
  assert.equal(edaOut.summary.nAboveUpperFence, 1322);
  assertClose(edaOut.correlation.spearman, -0.006295207362095331, 1e-6);

  const kpiOut = res.steps[2].output as SkillKpiOutput;
  assert.equal(kpiOut.kpis.year2025.revenue, 32418510810);
  assert.equal(kpiOut.kpis.year2025.grossProfit, 9134611616);
  assertClose(kpiOut.kpis.year2025.targetAttainment, 0.9594782202972834, 1e-9);
  assertClose(kpiOut.kpis.year2025.returnRate, 0.05248402195347953, 1e-9);
  assert.equal(kpiOut.kpis.q3.revenue, 8489471127);
  assert.equal(kpiOut.kpis.q4.revenue, 7287347118);

  const diagOut = res.steps[3].output as SkillDiagnosisOutput;
  assert.equal(diagOut.headlineFacts.comparable, true);
  assert.equal(diagOut.headlineFacts.totalDelta, -1202124009);

  const byDim = new Map(
    diagOut.headlineFacts.dimensions.map((d) => [d.dimension, d])
  );
  assert.equal(byDim.get("region")?.topGroup, "TRUNG");
  assertClose(byDim.get("region")?.shareOfTotalDelta ?? null, 0.43098297024362986, 1e-9);
  assert.equal(byDim.get("channel")?.topGroup, "DIRECT");
  assertClose(byDim.get("channel")?.shareOfTotalDelta ?? null, 0.6887027734257656, 1e-9);
  assert.equal(byDim.get("category")?.topGroup, "FRESH_MILK");
  assertClose(byDim.get("category")?.shareOfTotalDelta ?? null, 0.7175868600424901, 1e-9);
  assert.equal(byDim.get("segment")?.topGroup, "REGULAR");
  assertClose(byDim.get("segment")?.shareOfTotalDelta ?? null, 0.42336722683325095, 1e-9);

  assertClose(diagOut.headlineFacts.returnRateChange.deltaTotalPP, 0.2650182711098521, 1e-6);
  assertClose(diagOut.headlineFacts.returnRateChange.pValue, 0.38594734800860786, 1e-6);
  assert.equal(diagOut.headlineFacts.returnRateChange.significantGroups, 0);
}

test("(1)-(2) builtin run passes all 4 skills, emits zero warnings/NaN, includes all required checkpoints, and matches Section G", async () => {
  const res = await runAgent({ source: "builtin" });
  assertBuiltinSectionG(res);

  const cpIds = new Set(res.checkpoints.map((c) => c.id));
  for (const required of [
    "CP_GATE1",
    "CP_RECONCILIATION",
    "CP_GATE2",
    "CP_JOIN_INTEGRITY",
    "CP_DECOMPOSITION",
    "CP_ATTRIBUTION",
    "CP_COMPARABLE_Q3_Q4",
  ]) {
    assert.ok(cpIds.has(required), `Missing checkpoint ${required}`);
  }
});

test("(3) upload source_A.csv only matches exact Section G metrics", async () => {
  const res = await runAgent({
    source: "upload",
    files: [{ fileName: "source_A.csv", text: readRealSource("source_A.csv") }],
  });

  assert.equal(res.status, "completed");
  const prepOut = res.steps[0].output as SkillDataPreparationOutput;
  assert.equal(prepOut.reconciliation.rawTotal, 24000);
  assert.equal(prepOut.reconciliation.clean, 22560);
  assert.equal(prepOut.reconciliation.quarantine, 1440);
  assert.equal(prepOut.reconciliation.duplicates, 0);
  assert.equal(prepOut.reconciliation.balanced, true);
  assert.equal(prepOut.quarantineByReason.FK_product_id, 480);
  assert.equal(prepOut.quarantineByReason.NOT_NUMERIC_unit_price, 480);
  assert.equal(prepOut.quarantineByReason.BAD_discount_rate, 480);

  const kpiOut = res.steps[2].output as SkillKpiOutput;
  assert.equal(kpiOut.kpis.year2025.revenue, 16261556543);
  assert.equal(kpiOut.kpis.year2025.grossProfit, 4584911863);
  assert.equal(kpiOut.kpis.year2025.completed, 19939);
  assert.equal(kpiOut.kpis.year2025.returned, 1103);
  assert.equal(kpiOut.kpis.year2025.cancelled, 1518);
  assert.equal(kpiOut.kpis.q3.revenue, 4344751176);
  assert.equal(kpiOut.kpis.q4.revenue, 3624094016);

  const diagOut = res.steps[3].output as SkillDiagnosisOutput;
  assert.equal(diagOut.headlineFacts.totalDelta, -720657160);
});

test("(4) upload source_B.csv only (preserving filename source_B.csv) matches exact Section G metrics", async () => {
  const res = await runAgent({
    source: "upload",
    files: [{ fileName: "source_B.csv", text: readRealSource("source_B.csv") }],
  });

  assert.equal(res.status, "completed");
  const prepOut = res.steps[0].output as SkillDataPreparationOutput;
  assert.equal(prepOut.reconciliation.rawTotal, 24480);
  assert.equal(prepOut.reconciliation.clean, 22560);
  assert.equal(prepOut.reconciliation.quarantine, 1440);
  assert.equal(prepOut.reconciliation.duplicates, 480);
  assert.equal(prepOut.quarantineByReason.BAD_quantity, 480);
  assert.equal(prepOut.quarantineByReason.BAD_DATE, 480);
  assert.equal(prepOut.quarantineByReason.MISSING_branch_id, 480);

  const kpiOut = res.steps[2].output as SkillKpiOutput;
  assert.equal(kpiOut.kpis.year2025.revenue, 16156954267);
  assert.equal(kpiOut.kpis.year2025.grossProfit, 4549699753);
  assert.equal(kpiOut.kpis.year2025.completed, 19941);
  assert.equal(kpiOut.kpis.year2025.returned, 1106);
  assert.equal(kpiOut.kpis.year2025.cancelled, 1513);
  assert.equal(kpiOut.kpis.q3.revenue, 4144719951);
  assert.equal(kpiOut.kpis.q4.revenue, 3663253102);

  const diagOut = res.steps[3].output as SkillDiagnosisOutput;
  assert.equal(diagOut.headlineFacts.totalDelta, -481466849);
});

test("(5) upload Q1 subset (q1_subset.csv) returns completed_with_warnings, INSUFFICIENT_Q3_Q4, comparable=false, and zero NaN", async () => {
  const res = await runAgent({
    source: "upload",
    files: [{ fileName: "q1_subset.csv", text: buildQ1SubsetOfA() }],
  });

  assert.equal(res.status, "completed_with_warnings");
  assert.ok(res.warnings.some((w) => w.code === "INSUFFICIENT_Q3_Q4"));
  assertAllFinite(res);

  const prepOut = res.steps[0].output as SkillDataPreparationOutput;
  assert.equal(prepOut.reconciliation.rawTotal, 5864);
  assert.equal(prepOut.reconciliation.clean, 5519);
  assert.equal(prepOut.reconciliation.quarantine, 345);
  assert.equal(prepOut.reconciliation.duplicates, 0);
  assert.equal(prepOut.gate2.metrics.cleanByQuarter.Q3, 0);
  assert.equal(prepOut.gate2.metrics.cleanByQuarter.Q4, 0);

  const kpiOut = res.steps[2].output as SkillKpiOutput;
  assert.equal(kpiOut.kpis.year2025.revenue, 4105327960);

  const diagOut = res.steps[3].output as SkillDiagnosisOutput;
  assert.equal(diagOut.headlineFacts.comparable, false);
  assert.equal(diagOut.decomposition.region.comparable, false);
  assert.equal(diagOut.attribution.category.comparable, false);
});

test("(6) upload first 3 rows of source_A stops at Gate 2 with CLEAN_TOO_FEW and API returns 422", async () => {
  const first4Lines = readRealSource("source_A.csv")
    .split(/\r?\n/)
    .slice(0, 4)
    .join("\n");

  const apiRes = await runPost(
    new Request("http://localhost/api/agent/run", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        source: "upload",
        files: [{ fileName: "three_rows.csv", text: `${first4Lines}\n` }],
      }),
    })
  );

  assert.equal(apiRes.status, 422);
  const json = (await apiRes.json()) as AgentRunResult;
  assert.equal(json.status, "stopped");
  assert.equal(json.stateUnchanged, true);
  assert.equal(json.stoppedAt?.code, "GATE2_BLOCKED");
  assert.ok(JSON.stringify(json.stoppedAt).includes("CLEAN_TOO_FEW"));
  assert.equal(json.steps[0].status, "stopped");
  assert.equal(json.steps[1].status, "skipped");
  assert.equal(json.steps[2].status, "skipped");
  assert.equal(json.steps[3].status, "skipped");
});

test("(7) missing quantity column, empty file, and header-only file stop at step 1 with GATE1_FAILED", async () => {
  const headerLine = readRealSource("source_A.csv").split(/\r?\n/)[0];
  const badInputs = [
    { fileName: "no_qty.csv", text: buildSourceAWithoutQuantity() },
    { fileName: "empty.csv", text: "" },
    { fileName: "header_only.csv", text: `${headerLine}\n` },
  ];

  for (const file of badInputs) {
    const res = await runAgent({ source: "upload", files: [file] });
    assert.equal(res.status, "stopped");
    assert.equal(res.stateUnchanged, true);
    assert.equal(res.stoppedAt?.step, "skill_data_preparation");
    assert.equal(res.stoppedAt?.code, "GATE1_FAILED");
    assert.equal(res.steps[0].status, "stopped");
    assert.equal(res.steps[1].status, "skipped");
    assert.equal(res.steps[2].status, "skipped");
    assert.equal(res.steps[3].status, "skipped");
  }
});

test("(8) POST /api/agent/run validates bad filenames (400), duplicates (400), invalid JSON (400), >4.2MB (413) & =4.2MB (!413), bad source (400), and builtin (200)", async () => {
  const badExt = await runPost(
    new Request("http://localhost/api/agent/run", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        source: "upload",
        files: [{ fileName: "a.xlsx", text: "a,b\n1,2\n" }],
      }),
    })
  );
  assert.equal(badExt.status, 400);

  const dupNames = await runPost(
    new Request("http://localhost/api/agent/run", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        source: "upload",
        files: [
          { fileName: "dup.csv", text: "a\n1\n" },
          { fileName: "DUP.csv", text: "a\n2\n" },
        ],
      }),
    })
  );
  assert.equal(dupNames.status, 400);

  const invalidJson = await runPost(
    new Request("http://localhost/api/agent/run", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{not-json",
    })
  );
  assert.equal(invalidJson.status, 400);

  const atLimit = await runPost(
    new Request("http://localhost/api/agent/run", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        source: "upload",
        files: [{ fileName: "at_limit.csv", text: "x".repeat(4_200_000) }],
      }),
    })
  );
  assert.notEqual(atLimit.status, 413);
  assert.ok(atLimit.status === 400 || atLimit.status === 422);

  const tooBig = await runPost(
    new Request("http://localhost/api/agent/run", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        source: "upload",
        files: [{ fileName: "big.csv", text: "x".repeat(4_200_001) }],
      }),
    })
  );
  assert.equal(tooBig.status, 413);
  const tooBigJson = (await tooBig.json()) as { error: string };
  assert.ok(tooBigJson.error.includes("4200000"));
  assert.ok(tooBigJson.error.includes("4.500.000"));

  const badSource = await runPost(
    new Request("http://localhost/api/agent/run", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ source: "invalid" }),
    })
  );
  assert.equal(badSource.status, 400);

  const builtinOk = await runPost(
    new Request("http://localhost/api/agent/run", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ source: "builtin" }),
    })
  );
  assert.equal(builtinOk.status, 200);
  const builtinJson = (await builtinOk.json()) as AgentRunResult;
  assert.equal(builtinJson.status, "completed");
  assert.equal(builtinJson.steps.length, 4);
});

test("(9) POST /api/agent/export serves BOM CSV parts for builtin/upload, blocks Gate 2 with 422, and rejects out-of-range part", async () => {
  const builtinCleanP1 = await exportPost(
    new Request("http://localhost/api/agent/export", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ source: "builtin", file: "clean", part: 1 }),
    })
  );
  assert.equal(builtinCleanP1.status, 200);
  assert.ok(
    (builtinCleanP1.headers.get("content-type") ?? "").includes("text/csv")
  );
  assert.equal(builtinCleanP1.headers.get("cache-control"), "no-store");
  assert.ok(
    (builtinCleanP1.headers.get("content-disposition") ?? "").includes(
      "clean_part1of4.csv"
    )
  );
  const p1Buf = Buffer.from(await builtinCleanP1.arrayBuffer());
  assert.equal(p1Buf[0], 0xef);
  assert.equal(p1Buf[1], 0xbb);
  assert.equal(p1Buf[2], 0xbf);
  assert.ok(p1Buf.toString("utf8").startsWith("\uFEFFrecord_id,record_date,"));

  // Upload source_A clean -> merge parts -> 22560 data rows
  const textA = readRealSource("source_A.csv");
  const part1Res = await exportPost(
    new Request("http://localhost/api/agent/export", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        source: "upload",
        files: [{ fileName: "source_A.csv", text: textA }],
        file: "clean",
        part: 1,
      }),
    })
  );
  const part2Res = await exportPost(
    new Request("http://localhost/api/agent/export", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        source: "upload",
        files: [{ fileName: "source_A.csv", text: textA }],
        file: "clean",
        part: 2,
      }),
    })
  );
  assert.equal(part1Res.status, 200);
  assert.equal(part2Res.status, 200);
  const rows1 = parseCsv(await part1Res.text()).rows.length;
  const rows2 = parseCsv(await part2Res.text()).rows.length;
  assert.equal(rows1 + rows2, 22560);

  // Upload source_B duplicates -> 480 data rows
  const dupBRes = await exportPost(
    new Request("http://localhost/api/agent/export", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        source: "upload",
        files: [{ fileName: "source_B.csv", text: readRealSource("source_B.csv") }],
        file: "duplicates",
        part: 1,
      }),
    })
  );
  assert.equal(dupBRes.status, 200);
  assert.equal(parseCsv(await dupBRes.text()).rows.length, 480);

  // Gate 2 blocked (3 rows) -> 422 JSON, no CSV
  const first4Lines = textA.split(/\r?\n/).slice(0, 4).join("\n");
  const blockedRes = await exportPost(
    new Request("http://localhost/api/agent/export", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        source: "upload",
        files: [{ fileName: "small.csv", text: `${first4Lines}\n` }],
        file: "clean",
        part: 1,
      }),
    })
  );
  assert.equal(blockedRes.status, 422);
  assert.ok(
    (blockedRes.headers.get("content-type") ?? "").includes("application/json")
  );
  const blockedJson = await blockedRes.json();
  assert.equal(blockedJson.error.startsWith("GATE2_BLOCKED"), true);

  // Out-of-range part -> 400
  const badPart = await exportPost(
    new Request("http://localhost/api/agent/export", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ source: "builtin", file: "clean", part: 99 }),
    })
  );
  assert.equal(badPart.status, 400);
});

test("(10) alternating builtin and upload runs stay completely isolated without stale cache leakage", async () => {
  const b1 = await runAgent({ source: "builtin" });
  const textA = readRealSource("source_A.csv");
  const u1 = await runAgent({
    source: "upload",
    files: [{ fileName: "source_A.csv", text: textA }],
  });
  const u2 = await runAgent({
    source: "upload",
    files: [{ fileName: "source_A.csv", text: textA }],
  });
  const b2 = await runAgent({ source: "builtin" });

  assert.equal(
    (u1.steps[2].output as SkillKpiOutput).kpis.year2025.revenue,
    (u2.steps[2].output as SkillKpiOutput).kpis.year2025.revenue
  );
  assert.equal(
    (u1.steps[0].output as SkillDataPreparationOutput).reconciliation.clean,
    (u2.steps[0].output as SkillDataPreparationOutput).reconciliation.clean
  );
  assert.equal(
    (u1.steps[2].output as SkillKpiOutput).kpis.year2025.revenue,
    16261556543
  );

  assertBuiltinSectionG(b1);
  assertBuiltinSectionG(b2);
});

test("(11) POST /api/agent/run upload original source_A.csv + source_B.csv (BOM + CRLF intact) succeeds with 200 and matches builtin", async () => {
  const textA = readRealSource("source_A.csv");
  const textB = readRealSource("source_B.csv");
  const totalTextBytes =
    Buffer.byteLength(textA, "utf8") + Buffer.byteLength(textB, "utf8");
  const bodyJson = JSON.stringify({
    source: "upload",
    files: [
      { fileName: "source_A.csv", text: textA },
      { fileName: "source_B.csv", text: textB },
    ],
  });
  const jsonBodyBytes = Buffer.byteLength(bodyJson, "utf8");

  assert.ok(jsonBodyBytes < 4_500_000, `JSON body too large: ${jsonBodyBytes}`);

  const res = await runPost(
    new Request("http://localhost/api/agent/run", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: bodyJson,
    })
  );
  assert.equal(res.status, 200);

  const json = (await res.json()) as AgentRunResult;
  console.log("[upload A+B original]", {
    totalTextBytes,
    jsonBodyBytes,
    durationMs: json.durationMs,
  });

  assertBuiltinSectionG(json);
});

test("(12) POST /api/agent/run upload normalized source_A.csv + source_B.csv (strip BOM + CRLF->LF) matches builtin", async () => {
  const normA = readRealSource("source_A.csv")
    .replace(/^\uFEFF/, "")
    .replace(/\r\n/g, "\n");
  const normB = readRealSource("source_B.csv")
    .replace(/^\uFEFF/, "")
    .replace(/\r\n/g, "\n");
  const totalTextBytes =
    Buffer.byteLength(normA, "utf8") + Buffer.byteLength(normB, "utf8");
  const bodyJson = JSON.stringify({
    source: "upload",
    files: [
      { fileName: "source_A.csv", text: normA },
      { fileName: "source_B.csv", text: normB },
    ],
  });
  const jsonBodyBytes = Buffer.byteLength(bodyJson, "utf8");

  assert.ok(jsonBodyBytes < 4_500_000, `JSON body too large: ${jsonBodyBytes}`);

  const res = await runPost(
    new Request("http://localhost/api/agent/run", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: bodyJson,
    })
  );
  assert.equal(res.status, 200);

  const json = (await res.json()) as AgentRunResult;
  console.log("[upload A+B normalized]", {
    totalTextBytes,
    jsonBodyBytes,
    durationMs: json.durationMs,
  });

  assertBuiltinSectionG(json);
});
