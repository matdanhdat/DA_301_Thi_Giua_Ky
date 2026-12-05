import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { POST as analyzePost } from "../app/api/analysis/route";
import { GET as exportGet } from "../app/api/export/route";
import { calcRowFinancials, verifyFromExport } from "../verify/independent_kpi";

function assertClose(actual: number | null, expected: number, eps = 1e-9): void {
  assert.notEqual(actual, null);
  assert.ok(
    Math.abs((actual as number) - expected) <= eps,
    `Expected ${actual} within ${eps} of ${expected}`
  );
}

test("(1) independent ROUND_HALF_UP fraction arithmetic handles tricky ties and non-COMPLETED zeroing", () => {
  assert.equal(
    calcRowFinancials("1", "100", "0", "0.125", "COMPLETED").revenue,
    88
  );
  assert.equal(
    calcRowFinancials("1", "99", "0", "0.5", "COMPLETED").revenue,
    50
  );
  assert.equal(
    calcRowFinancials("1", "1", "0", "0.5", "COMPLETED").revenue,
    1
  );
  assert.equal(
    calcRowFinancials("16", "22000", "0", "0.15", "COMPLETED").revenue,
    299200
  );
  assert.deepEqual(calcRowFinancials("10", "50000", "20000", "0", "RETURNED"), {
    revenue: 0,
    cost: 0,
    grossProfit: 0,
  });
  assert.deepEqual(
    calcRowFinancials("10", "50000", "20000", "0", "CANCELLED"),
    {
      revenue: 0,
      cost: 0,
      grossProfit: 0,
    }
  );
});

test("(2) tampering exported revenue column by 1 reports mismatchRows=1 with exact record_id", () => {
  const header =
    "record_id,record_date,branch_id,product_id,dealer_id,channel,quantity,unit_price,unit_cost,discount_rate,status,lead_days,revenue,gross_profit,region,category,segment,event_count,event_score_mean,source_file,source_row";
  const row1 =
    "D03-SYN-1,2025-07-01,U001,P001,C00001,DIRECT,1,100,40,0.125,COMPLETED,3,89,48,BAC,CHEESE,NEW,0,,syn.csv,1";
  const targets = "month,branch_id,revenue_target\n2025-07,U001,100\n";

  const res = verifyFromExport([`\uFEFF${header}\n${row1}\n`], targets);
  assert.equal(res.mismatchRows, 1);
  assert.deepEqual(res.mismatchSampleIds, ["D03-SYN-1"]);
});

test("(3) zero denominator returns null with reason and never NaN", () => {
  const header =
    "record_id,record_date,branch_id,product_id,dealer_id,channel,quantity,unit_price,unit_cost,discount_rate,status,lead_days,revenue,gross_profit,region,category,segment,event_count,event_score_mean,source_file,source_row";
  const row =
    "D03-CAN-1,2025-07-01,U001,P001,C00001,DIRECT,5,1000,500,0,CANCELLED,2,0,0,BAC,CHEESE,NEW,0,,syn.csv,1";
  const targets = "month,branch_id,revenue_target\n2025-07,U001,0\n";

  const res = verifyFromExport([`${header}\n${row}\n`], targets);
  assert.equal(res.year2025.aov, null);
  assert.equal(res.year2025.grossMargin, null);
  assert.equal(res.year2025.returnRate, null);
  assert.equal(res.year2025.targetAttainment, null);
  assert.equal(res.q3VsQ4.pctChange, null);
  assert.ok(res.year2025.naReasons.length >= 4);
});

async function loadRealVerified() {
  const manifestRes = await exportGet(new Request("http://localhost/api/export"));
  assert.equal(manifestRes.status, 200);
  const manifestJson = await manifestRes.json();
  const cleanMeta = manifestJson.files.find(
    (f: { file: string }) => f.file === "clean"
  );
  assert.ok(cleanMeta);
  assert.equal(cleanMeta.parts, 4);

  const cleanParts: string[] = [];
  for (let p = 1; p <= cleanMeta.parts; p++) {
    const partRes = await exportGet(
      new Request(`http://localhost/api/export?file=clean&part=${p}`)
    );
    assert.equal(partRes.status, 200);
    cleanParts.push(await partRes.text());
  }

  const targetsText = fs.readFileSync(
    path.join(process.cwd(), "data_de03", "targets.csv"),
    "utf8"
  );
  return verifyFromExport(cleanParts, targetsText);
}

test("(4) real exported clean parts match expected KPIs (Section E) with mismatchRows=0", async () => {
  const verified = await loadRealVerified();

  assert.equal(verified.totalExportRows, 45120);
  assert.equal(verified.mismatchRows, 0);
  assert.equal(verified.year2025.revenue, 32418510810);
  assert.equal(verified.year2025.grossProfit, 9134611616);
  assertClose(verified.year2025.grossMargin, 0.2817714752394575, 1e-9);
  assertClose(verified.year2025.aov, 812901.474674022, 1e-9);
  assert.equal(verified.year2025.completed, 39880);
  assert.equal(verified.year2025.returned, 2209);
  assertClose(verified.year2025.returnRate, 0.05248402195347953, 1e-9);
  assert.equal(verified.year2025.totalTargetUsed, 33787646373);
  assertClose(verified.year2025.targetAttainment, 0.9594782202972834, 1e-9);

  assert.equal(verified.q3.revenue, 8489471127);
  assertClose(verified.q3.returnRate, 0.05038903297517599, 1e-9);
  assert.equal(verified.q4.revenue, 7287347118);
  assertClose(verified.q4.returnRate, 0.05303921568627451, 1e-9);
  assert.equal(verified.q3VsQ4.deltaRevenue, -1202124009);
  assertClose(verified.q3VsQ4.pctChange, -0.141601754810939, 1e-9);
});

test("(5) independent KPIs cross-check identically with POST /api/analysis", async () => {
  const verified = await loadRealVerified();

  const analysisRes = await analyzePost(
    new Request("http://localhost/api/analysis", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ dataset: "de03" }),
    })
  );
  assert.equal(analysisRes.status, 200);
  const analysisJson = await analysisRes.json();

  assert.equal(verified.year2025.revenue, analysisJson.kpis.year2025.revenue);
  assert.equal(
    verified.year2025.grossProfit,
    analysisJson.kpis.year2025.grossProfit
  );
  assertClose(
    verified.year2025.returnRate,
    analysisJson.kpis.year2025.returnRate,
    1e-9
  );
  assertClose(
    verified.year2025.targetAttainment,
    analysisJson.kpis.year2025.targetAttainment,
    1e-9
  );
  assert.equal(
    verified.q3VsQ4.deltaRevenue,
    analysisJson.decomposition.region.totalDelta
  );
});

test("(6) verify/independent_kpi.ts contains zero import/require references to lib or app", () => {
  const source = fs.readFileSync(
    path.join(process.cwd(), "verify", "independent_kpi.ts"),
    "utf8"
  );
  const importOrRequireRegex = /(from\s+["'][^"']*(?:lib|app)|require\s*\(\s*["'][^"']*(?:lib|app))/i;
  assert.equal(importOrRequireRegex.test(source), false);
});
