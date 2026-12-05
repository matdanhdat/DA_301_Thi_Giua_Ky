import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { POST as insightsPost } from "../app/api/insights/route";
import { fmtAuto, fmtInt, fmtNum, fmtPct, fmtPP, fmtSignedPct } from "../lib/format_vi";
import { FORBIDDEN_CAUSAL_PHRASES } from "../lib/insights";
import type { InsightReport } from "../lib/insights_run";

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

function assertAllRequiredIncluded(
  text: string,
  expectedSnippets: readonly string[],
  label: string
): void {
  for (const snippet of expectedSnippets) {
    assert.ok(
      text.includes(snippet),
      `[${label}] Missing required snippet: "${snippet}" in:\n${text}`
    );
  }
}

test("(0) format_vi functions format integers, decimals, percentages, percentage points, and null/NaN cleanly", () => {
  assert.equal(fmtInt(1202124009), "1.202.124.009");
  assert.equal(fmtInt(-1202124009), "-1.202.124.009");
  assert.equal(fmtAuto(1044767.5), "1.044.767,5");
  assert.equal(fmtAuto(617500), "617.500");
  assert.equal(fmtNum(22.954, 2), "22,95");
  assert.equal(fmtPct(0.1416), "14,16%");
  assert.equal(fmtPct(-0.1416), "-14,16%");
  assert.equal(fmtSignedPct(0.00265), "+0,27%");
  assert.equal(fmtPP(0.0892), "+8,92 điểm phần trăm");
  assert.equal(fmtPP(-0.045), "-4,50 điểm phần trăm");
  assert.equal(fmtPP(0), "0,00 điểm phần trăm");
  assert.equal(fmtInt(null), "không tính được");
  assert.equal(fmtNum(Number.NaN, 2), "không tính được");
  assert.equal(fmtPct(Number.POSITIVE_INFINITY), "không tính được");
});

let cachedBuiltinReport: InsightReport | null = null;
async function getBuiltinReport(): Promise<InsightReport> {
  if (cachedBuiltinReport) return cachedBuiltinReport;
  const res = await insightsPost(
    new Request("http://localhost/api/insights", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ source: "builtin" }),
    })
  );
  assert.equal(res.status, 200);
  cachedBuiltinReport = (await res.json()) as InsightReport;
  return cachedBuiltinReport;
}

test("(1) builtin POST /api/insights returns 200 with I1, I2, I3 and A1, A2 having required structure", async () => {
  const report = await getBuiltinReport();
  assert.equal(report.ok, true);
  assert.equal(report.source, "builtin");
  assert.equal(report.generatedBy, "rules");
  assert.equal(report.agentStatus, "completed");

  assert.deepEqual(
    report.insights.map((i) => i.id),
    ["I1", "I2", "I3"]
  );
  assert.deepEqual(
    report.actions.map((a) => a.id),
    ["A1", "A2"]
  );

  for (const act of report.actions) {
    assert.ok(act.owner.trim().length > 0);
    assert.ok(act.audience.trim().length > 0);
    assert.ok(act.how.length >= 2);
    assert.ok(act.kpi.length >= 2);
    assert.ok(act.limitation.trim().length > 0);
  }
});

test("(2) builtin report contains every required Section H substring across insights, actions, and metricExplanations", async () => {
  const report = await getBuiltinReport();
  const [i1, i2, i3] = report.insights;
  const [a1, a2] = report.actions;

  assertAllRequiredIncluded(
    JSON.stringify(i1),
    [
      "14,16%",
      "1.202.124.009",
      "FRESH_MILK",
      "71,76%",
      "-40,58%",
      "DIRECT",
      "68,87%",
      "-30,39%",
      "TRUNG",
      "43,10%",
      "REGULAR",
      "42,34%",
      "82,58%",
      "17,42%",
      "22,95",
      "15,70",
      "-31,61%",
    ],
    "I1"
  );

  assertAllRequiredIncluded(
    JSON.stringify(i2),
    [
      "DIRECT",
      "6,10%",
      "15,02%",
      "+8,92 điểm phần trăm",
      "6,93%",
      "18,93%",
      "+12,00 điểm phần trăm",
      "-20,00%",
      "5,88%",
      "9,20%",
      "+3,32 điểm phần trăm",
      "29,22%",
      "24,72%",
      "-4,50 điểm phần trăm",
      "+1,22 điểm phần trăm",
      "-0,05 điểm phần trăm",
      "21,99",
      "14,61",
      "4,85%",
      "13,63%",
    ],
    "I2"
  );

  assertAllRequiredIncluded(
    JSON.stringify(i3),
    [
      "5,04%",
      "5,30%",
      "+0,27 điểm phần trăm",
      "0,3859",
      "18 phép kiểm định",
      "có 0 nhóm",
      "CHEESE",
      "+0,32 điểm phần trăm",
      "NAM",
      "+0,21 điểm phần trăm",
      "GENERAL_TRADE",
      "+0,26 điểm phần trăm",
      "NEW",
      "+0,16 điểm phần trăm",
      "15-30",
      "+0,22 điểm phần trăm",
      "5,10%",
      "5,38%",
      "-0,0063",
      "29.887",
    ],
    "I3"
  );

  assertAllRequiredIncluded(
    JSON.stringify(a1),
    ["DIRECT", "18,93%", "6,93%", "15,02%", "6,10%", "24,72%", "29,22%"],
    "A1"
  );

  assertAllRequiredIncluded(
    JSON.stringify(a2),
    ["FRESH_MILK", "22,95", "15,70", "807.999", "516.653"],
    "A2"
  );

  assertAllRequiredIncluded(
    JSON.stringify(report.metricExplanations.eda),
    [
      "39.880",
      "812.901",
      "617.500",
      "1,79 lần",
      "1.455.730",
      "1.455.712",
      "1.322",
      "31,64%",
      "79.744.500",
      "129,14",
      "340.860",
      "1.044.767,5",
      "-0,0063",
      "-0,0059",
      "29.887",
    ],
    "metricExplanations.eda"
  );

  assertAllRequiredIncluded(
    JSON.stringify(report.metricExplanations.kpi),
    [
      "8.489.471.127",
      "7.287.347.118",
      "-14,16%",
      "29,22%",
      "24,72%",
      "-4,50 điểm phần trăm",
      "828.080",
      "754.462",
      "-8,89%",
      "96,72%",
      "95,88%",
      "-0,84 điểm phần trăm",
      "95,95%",
      "5,04%",
      "5,30%",
      "+0,27 điểm phần trăm",
    ],
    "metricExplanations.kpi"
  );
});

test("(3) JSON.stringify of insights, actions, and metricExplanations has zero forbidden causal phrases or undefined/NaN/Infinity/null", async () => {
  const report = await getBuiltinReport();
  const fullPayload = JSON.stringify({
    insights: report.insights,
    actions: report.actions,
    metricExplanations: report.metricExplanations,
  });

  const lower = fullPayload.toLowerCase();
  for (const phrase of FORBIDDEN_CAUSAL_PHRASES) {
    assert.equal(
      lower.includes(phrase.toLowerCase()),
      false,
      `Forbidden causal phrase found: "${phrase}"`
    );
  }

  for (const badToken of ["undefined", "NaN", "Infinity"]) {
    assert.equal(
      fullPayload.includes(badToken),
      false,
      `Forbidden technical token found: "${badToken}"`
    );
  }

  // Static dictionary field zeroDenominator in frozen Module 10 documents "trả null (NA)";
  // verify zero "null" anywhere across generated insights, actions, EDA explanations, and KPI values/sentences.
  const generatedPayload = JSON.stringify({
    insights: report.insights,
    actions: report.actions,
    eda: report.metricExplanations.eda,
    kpi: report.metricExplanations.kpi.map(
      ({ zeroDenominator: _zd, ...rest }) => rest
    ),
  });
  assert.equal(
    generatedPayload.includes("null"),
    false,
    'Unexpected "null" token in generated report text/values'
  );
});

test("(4) metricExplanations EDA hypotheses H1, H2, H3 all have verdict 'phù hợp với dữ liệu quan sát'", async () => {
  const report = await getBuiltinReport();
  assert.deepEqual(
    report.metricExplanations.eda.hypotheses.map((h) => h.id),
    ["H1", "H2", "H3"]
  );
  for (const h of report.metricExplanations.eda.hypotheses) {
    assert.equal(h.verdict, "phù hợp với dữ liệu quan sát");
  }
  assert.equal(report.metricExplanations.kpi.length, 6);
});

test("(5) upload q1_subset.csv returns 200 with exactly 1 insight I0 and 0 actions", async () => {
  const res = await insightsPost(
    new Request("http://localhost/api/insights", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        source: "upload",
        files: [{ fileName: "q1_subset.csv", text: buildQ1SubsetOfA() }],
      }),
    })
  );
  assert.equal(res.status, 200);
  const report = (await res.json()) as InsightReport;
  assert.equal(report.insights.length, 1);
  assert.equal(report.insights[0].id, "I0");
  assert.equal(report.actions.length, 0);
  const insStr = JSON.stringify({
    insights: report.insights,
    actions: report.actions,
  });
  for (const bad of ["undefined", "NaN", "Infinity", "null"]) {
    assert.equal(insStr.includes(bad), false);
  }
});

test("(6) upload first 3 rows of source_A.csv stops Agent and returns 422 AGENT_STOPPED", async () => {
  const first4Lines = readRealSource("source_A.csv")
    .split(/\r?\n/)
    .slice(0, 4)
    .join("\n");

  const res = await insightsPost(
    new Request("http://localhost/api/insights", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        source: "upload",
        files: [{ fileName: "three_rows.csv", text: `${first4Lines}\n` }],
      }),
    })
  );
  assert.equal(res.status, 422);
  const json = await res.json();
  assert.equal(json.error, "AGENT_STOPPED");
  assert.equal(json.agent.status, "stopped");
  assert.equal(json.agent.stateUnchanged, true);
});

test("(7) upload full source_A.csv returns 200, 3 insights, 2 actions, and zero NaN", async () => {
  const res = await insightsPost(
    new Request("http://localhost/api/insights", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        source: "upload",
        files: [{ fileName: "source_A.csv", text: readRealSource("source_A.csv") }],
      }),
    })
  );
  assert.equal(res.status, 200);
  const report = (await res.json()) as InsightReport;
  assert.equal(report.insights.length, 3);
  assert.equal(report.actions.length, 2);
  const serialized = JSON.stringify(report);
  assert.equal(serialized.includes("NaN"), false);
  assert.equal(serialized.includes("Infinity"), false);
});

test("(8) POST /api/insights rejects invalid JSON (400), bad source (400), bad filename (400), and >4.2MB text (413)", async () => {
  const badJson = await insightsPost(
    new Request("http://localhost/api/insights", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{bad",
    })
  );
  assert.equal(badJson.status, 400);

  const badSource = await insightsPost(
    new Request("http://localhost/api/insights", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ source: "invalid" }),
    })
  );
  assert.equal(badSource.status, 400);

  const badFile = await insightsPost(
    new Request("http://localhost/api/insights", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        source: "upload",
        files: [{ fileName: "bad file.exe", text: "a\n1\n" }],
      }),
    })
  );
  assert.equal(badFile.status, 400);

  const tooBig = await insightsPost(
    new Request("http://localhost/api/insights", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        source: "upload",
        files: [{ fileName: "big.csv", text: "x".repeat(4_200_001) }],
      }),
    })
  );
  assert.equal(tooBig.status, 413);
});

test("(9) two consecutive builtin calls produce identical insight/action/explanation text (excluding generatedAt and durationMs)", async () => {
  const r1Res = await insightsPost(
    new Request("http://localhost/api/insights", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ source: "builtin" }),
    })
  );
  const r2Res = await insightsPost(
    new Request("http://localhost/api/insights", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ source: "builtin" }),
    })
  );
  assert.equal(r1Res.status, 200);
  assert.equal(r2Res.status, 200);

  const r1 = (await r1Res.json()) as InsightReport;
  const r2 = (await r2Res.json()) as InsightReport;

  assert.deepEqual(r1.insights, r2.insights);
  assert.deepEqual(r1.actions, r2.actions);
  assert.deepEqual(r1.metricExplanations, r2.metricExplanations);
  assert.deepEqual(r1.drivers, r2.drivers);

  console.log(
    "[builtin /api/insights]",
    JSON.stringify(
      {
        durationMs1: r1.durationMs,
        durationMs2: r2.durationMs,
        insights: r1.insights,
        actions: r1.actions,
      },
      null,
      2
    )
  );
});
