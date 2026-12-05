import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { POST } from "../app/api/replay/route";
import type { EnrichedRow } from "../lib/enrich";
import {
  computeKpis,
  MONTHS_2025,
  MONTHS_Q3,
  MONTHS_Q4,
} from "../lib/kpi";
import { runPipeline } from "../lib/pipeline";
import {
  applyReplay,
  buildBaseState,
  runReplayScenario,
  summarizeState,
} from "../lib/replay";
import { loadTargets } from "../lib/targets";

const HEADER =
  "record_id,record_date,branch_id,product_id,dealer_id,channel,quantity,unit_price,unit_cost,discount_rate,status,lead_days";

function formatDmy(isoDate: string): string {
  const [y, m, d] = isoDate.split("-");
  return `${d}/${m}/${y}`;
}

function formatThousandComma(intStr: string): string {
  const num = Number(intStr.replace(/,/g, ""));
  return Math.trunc(num).toLocaleString("en-US");
}

function rowToCsvLine(row: EnrichedRow): string {
  return [
    row.record_id,
    row.record_date,
    row.branch_id,
    row.product_id,
    row.dealer_id,
    row.channel,
    String(row.quantity),
    row.unit_price,
    row.unit_cost,
    row.discount_rate,
    row.status,
    row.lead_days,
  ].join(",");
}

function loadRealReplayText(): string {
  return fs.readFileSync(
    path.join(process.cwd(), "data_de03", "replay_batch.csv"),
    "utf8"
  );
}

test("(1)-(2) real replay_batch.csv matches Section C, run1==run2, secondLoad adds 0 keys, and base stays immutable", async () => {
  const pipeline = await runPipeline();
  assert.equal(pipeline.ok, true);

  const base = buildBaseState(pipeline);
  const replayText = loadRealReplayText();
  const scenario = runReplayScenario(base, replayText);
  assert.equal(scenario.ok, true);
  if (!scenario.ok) return;

  // Base summary matches Section C
  const b = scenario.baseBefore;
  assert.equal(b.cleanRows, 45120);
  assert.equal(b.uniqueKeys, 45120);
  assert.equal(b.quarantineRows, 2880);
  assert.equal(b.duplicateRows, 480);
  assert.equal(b.rawTotal, 48480);
  assert.equal(b.balanced, true);
  assert.deepEqual(b.statusCounts, {
    COMPLETED: 39880,
    RETURNED: 2209,
    CANCELLED: 3031,
  });
  assert.equal(b.totalRevenue, 32418510810);
  assert.equal(b.totalGrossProfit, 9134611616);
  assert.equal(b.revenue2025, 32418510810);
  assert.equal(b.revenueByMonth["2026-01"], undefined);

  // Run 1 report matches Section C
  assert.equal(scenario.run1Report.replayRawRows, 1050);
  assert.equal(scenario.run1Report.newKeys, 1000);
  assert.equal(scenario.run1Report.duplicatesVsState, 50);
  assert.equal(scenario.run1Report.duplicatesInBatch, 0);
  assert.equal(scenario.run1Report.quarantinedInBatch, 0);
  assert.equal(scenario.run1Report.revenueAdded, 746086855);
  assert.equal(scenario.run1Report.grossProfitAdded, 212708657);
  assert.deepEqual(scenario.run1Report.newStatusCounts, {
    COMPLETED: 889,
    RETURNED: 42,
    CANCELLED: 69,
  });
  assert.deepEqual(scenario.run1Report.newMonths, { "2026-01": 1000 });
  assert.equal(scenario.run1Report.eventsMatchedForNewRows, 0);

  // Run 1 and Run 2 identical summary matching Section C
  for (const r of [scenario.run1Summary, scenario.run2Summary]) {
    assert.equal(r.cleanRows, 46120);
    assert.equal(r.uniqueKeys, 46120);
    assert.equal(r.quarantineRows, 2880);
    assert.equal(r.duplicateRows, 530);
    assert.equal(r.rawTotal, 49530);
    assert.equal(r.balanced, true);
    assert.deepEqual(r.statusCounts, {
      COMPLETED: 40769,
      RETURNED: 2251,
      CANCELLED: 3100,
    });
    assert.equal(r.totalRevenue, 33164597665);
    assert.equal(r.totalGrossProfit, 9347320273);
    assert.equal(r.revenue2025, 32418510810);
    assert.equal(r.revenueByMonth["2026-01"], 746086855);
  }
  assert.equal(
    scenario.run1Summary.keySetSha256,
    scenario.run2Summary.keySetSha256
  );
  assert.deepEqual(scenario.identical, {
    keySet: true,
    revenue: true,
    cleanRows: true,
  });

  // Base before & after are strictly identical
  assert.equal(
    scenario.baseAfter.keySetSha256,
    scenario.baseBefore.keySetSha256
  );
  assert.equal(
    scenario.baseAfter.totalRevenue,
    scenario.baseBefore.totalRevenue
  );
  assert.equal(scenario.baseAfter.cleanRows, scenario.baseBefore.cleanRows);

  // (2) secondLoad idempotency
  assert.equal(scenario.secondLoadAddedKeys, 0);
  assert.equal(scenario.secondLoadReport.newKeys, 0);
  assert.equal(scenario.secondLoadReport.duplicatesVsState, 1050);
  assert.equal(
    scenario.secondLoadSummary.keySetSha256,
    scenario.run1Summary.keySetSha256
  );
  assert.equal(
    scenario.secondLoadSummary.totalRevenue,
    scenario.run1Summary.totalRevenue
  );
  assert.equal(
    scenario.secondLoadSummary.cleanRows,
    scenario.run1Summary.cleanRows
  );
  assert.equal(scenario.secondLoadSummary.balanced, true);

  // Inspect new rows directly for event_count=0 and event_score_mean=null
  const applied = applyReplay(base, replayText);
  assert.equal(applied.ok, true);
  if (!applied.ok) return;
  const newRows = applied.state.rows.slice(base.rows.length);
  assert.equal(newRows.length, 1000);
  assert.equal(newRows[0].record_id, "D03-N00001");
  assert.equal(newRows[999].record_id, "D03-N01000");
  assert.ok(
    newRows.every((r) => r.event_count === 0 && r.event_score_mean === null)
  );
});

test("(3) 2026-01 replay batch does not alter 2025, Q3, or Q4 historical KPIs", async () => {
  const pipeline = await runPipeline();
  assert.equal(pipeline.ok, true);
  const base = buildBaseState(pipeline);
  const targets = loadTargets();

  const kpi2025Before = computeKpis(base.rows, targets, MONTHS_2025);
  const kpiQ3Before = computeKpis(base.rows, targets, MONTHS_Q3);
  const kpiQ4Before = computeKpis(base.rows, targets, MONTHS_Q4);

  const replayed = applyReplay(base, loadRealReplayText());
  assert.equal(replayed.ok, true);
  if (!replayed.ok) return;

  const kpi2025After = computeKpis(replayed.state.rows, targets, MONTHS_2025);
  const kpiQ3After = computeKpis(replayed.state.rows, targets, MONTHS_Q3);
  const kpiQ4After = computeKpis(replayed.state.rows, targets, MONTHS_Q4);

  assert.equal(kpi2025Before.revenue, 32418510810);
  assert.equal(kpi2025After.revenue, 32418510810);
  assert.equal(kpiQ3Before.revenue, 8489471127);
  assert.equal(kpiQ3After.revenue, 8489471127);
  assert.equal(kpiQ4Before.revenue, 7287347118);
  assert.equal(kpiQ4After.revenue, 7287347118);
  assert.deepEqual(kpi2025After, kpi2025Before);
});

test("(4) conflicting content for existing record_id stops with REPLAY_CONFLICT and keeps base unchanged", async () => {
  const pipeline = await runPipeline();
  assert.equal(pipeline.ok, true);
  const base = buildBaseState(pipeline);
  const before = summarizeState(base);

  const targetRow = base.rows.find((r) => r.record_id === "D03-000006");
  assert.ok(targetRow);

  const conflictLine = rowToCsvLine({
    ...targetRow,
    quantity: targetRow.quantity + 1,
  });
  const conflictCsv = `${HEADER}\n${conflictLine}\n`;

  const res = applyReplay(base, conflictCsv);
  assert.equal(res.ok, false);
  if (res.ok) return;

  assert.equal(res.code, "REPLAY_CONFLICT");
  assert.ok(JSON.stringify(res.details).includes("D03-000006"));
  assert.deepEqual(summarizeState(base), before);

  // Also test an ID that was previously quarantined in historical run
  const firstQuarantinedId = Array.from(base.quarantineIds)[0];
  assert.ok(firstQuarantinedId);
  const quarantinedReplayCsv = `${HEADER}\n${rowToCsvLine({
    ...targetRow,
    record_id: firstQuarantinedId,
  })}\n`;
  const qRes = applyReplay(base, quarantinedReplayCsv);
  assert.equal(qRes.ok, false);
  if (!qRes.ok) {
    assert.equal(qRes.code, "REPLAY_CONFLICT");
    assert.ok(JSON.stringify(qRes.details).includes(firstQuarantinedId));
  }
  assert.deepEqual(summarizeState(base), before);
});

test("(5) duplicate row with different text formatting is counted as duplicate, not conflict", async () => {
  const pipeline = await runPipeline();
  assert.equal(pipeline.ok, true);
  const base = buildBaseState(pipeline);
  const before = summarizeState(base);

  const sample = base.rows.find(
    (r) =>
      Number(r.unit_price) >= 1000 &&
      /^\d+$/.test(r.unit_price.trim()) &&
      /^\d{4}-\d{2}-\d{2}$/.test(r.record_date)
  );
  assert.ok(sample);

  const formattedLine = [
    `  ${sample.record_id.toLowerCase()}  `,
    formatDmy(sample.record_date),
    sample.branch_id,
    sample.product_id,
    sample.dealer_id,
    sample.channel,
    `${sample.quantity}.0`,
    `"${formatThousandComma(sample.unit_price)}"`,
    sample.unit_cost,
    sample.discount_rate,
    sample.status,
    `+${sample.lead_days}`,
  ].join(",");

  const csv = `${HEADER}\n${formattedLine}\n`;
  const res = applyReplay(base, csv);
  assert.equal(res.ok, true);
  if (!res.ok) return;

  assert.equal(res.report.duplicatesVsState, 1);
  assert.equal(res.report.newKeys, 0);
  assert.equal(res.report.quarantinedInBatch, 0);
  assert.deepEqual(summarizeState(base), before);
});

test("(6) synthetic batch with 1 new key, 1 in-batch duplicate, and 1 quarantined row reconciles cleanly", async () => {
  const pipeline = await runPipeline();
  assert.equal(pipeline.ok, true);
  const base = buildBaseState(pipeline);
  const ref = base.rows[0];

  const rowNewValid = [
    "D03-SYN-NEW-01",
    "2026-01-15",
    ref.branch_id,
    ref.product_id,
    ref.dealer_id,
    ref.channel,
    "10",
    "50000",
    "30000",
    "0.1",
    "COMPLETED",
    "5",
  ].join(",");

  const rowQuarantined = [
    "D03-SYN-BAD-01",
    "2026-01-16",
    ref.branch_id,
    ref.product_id,
    ref.dealer_id,
    ref.channel,
    "5",
    "40000",
    "20000",
    "1.5",
    "COMPLETED",
    "3",
  ].join(",");

  const csv = `${HEADER}\n${rowNewValid}\n${rowNewValid}\n${rowQuarantined}\n`;
  const res = applyReplay(base, csv);
  assert.equal(res.ok, true);
  if (!res.ok) return;

  assert.equal(res.report.replayRawRows, 3);
  assert.equal(res.report.newKeys, 1);
  assert.equal(res.report.duplicatesInBatch, 1);
  assert.equal(res.report.quarantinedInBatch, 1);
  assert.equal(res.report.duplicatesVsState, 0);

  const nextSummary = summarizeState(res.state);
  assert.equal(nextSummary.balanced, true);
  assert.equal(nextSummary.cleanRows, nextSummary.uniqueKeys);
  assert.equal(nextSummary.cleanRows, base.rows.length + 1);
});

test("(7) Gate1 failures (missing unit_price, empty, header-only) leave base unchanged and POST /api/replay returns 422 stateUnchanged", async () => {
  const pipeline = await runPipeline();
  assert.equal(pipeline.ok, true);
  const base = buildBaseState(pipeline);
  const before = summarizeState(base);

  const missingUnitPriceCsv = [
    "record_id,record_date,branch_id,product_id,dealer_id,channel,quantity,unit_cost,discount_rate,status,lead_days",
    "D03-X1,2026-01-01,U001,P001,C00001,DIRECT,5,10000,0,COMPLETED,3",
  ].join("\n");

  for (const badCsv of [missingUnitPriceCsv, "", "   \n ", `${HEADER}\n`]) {
    const res = applyReplay(base, badCsv);
    assert.equal(res.ok, false);
    if (!res.ok) {
      assert.equal(res.code, "GATE1_FAILED");
    }
    assert.deepEqual(summarizeState(base), before);
  }

  const apiRes = await POST(
    new Request("http://localhost/api/replay", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        dataset: "de03",
        replayText: missingUnitPriceCsv,
      }),
    })
  );
  assert.equal(apiRes.status, 422);
  const apiJson = await apiRes.json();
  assert.equal(apiJson.error, "GATE1_FAILED");
  assert.equal(apiJson.stateUnchanged, true);
  assert.equal(apiJson.baseSummary.totalRevenue, 32418510810);
});

test("(8) POST /api/replay returns 200 on default dataset, 400 on bad params, and 413 when replayText > 4MB", async () => {
  const okRes = await POST(
    new Request("http://localhost/api/replay", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ dataset: "de03" }),
    })
  );
  assert.equal(okRes.status, 200);
  const okJson = await okRes.json();
  assert.equal(okJson.base.totalRevenue, 32418510810);
  assert.equal(okJson.report.newKeys, 1000);
  assert.equal(okJson.report.duplicatesVsState, 50);
  assert.equal(okJson.run1.totalRevenue, 33164597665);
  assert.equal(okJson.run2.totalRevenue, 33164597665);
  assert.equal(okJson.secondLoad.totalRevenue, 33164597665);
  assert.deepEqual(okJson.identical, {
    keySet: true,
    revenue: true,
    cleanRows: true,
  });
  assert.equal(okJson.secondLoadAddedKeys, 0);
  assert.equal(typeof okJson.durationMs, "number");

  const badDataset = await POST(
    new Request("http://localhost/api/replay", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ dataset: "other" }),
    })
  );
  assert.equal(badDataset.status, 400);

  const nonStringReplayText = await POST(
    new Request("http://localhost/api/replay", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ dataset: "de03", replayText: 12345 }),
    })
  );
  assert.equal(nonStringReplayText.status, 400);

  const tooLarge = await POST(
    new Request("http://localhost/api/replay", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        dataset: "de03",
        replayText: "x".repeat(4_000_001),
      }),
    })
  );
  assert.equal(tooLarge.status, 413);
});

test("(9) base state remains completely immutable across valid, duplicate, conflict, and error scenarios", async () => {
  const pipeline = await runPipeline();
  assert.equal(pipeline.ok, true);
  const base = buildBaseState(pipeline);
  const before = summarizeState(base);

  runReplayScenario(base, loadRealReplayText());
  applyReplay(base, "invalid\ncsv");
  const after = summarizeState(base);

  assert.equal(after.keySetSha256, before.keySetSha256);
  assert.equal(after.totalRevenue, before.totalRevenue);
  assert.equal(after.cleanRows, before.cleanRows);
  assert.equal(after.quarantineRows, before.quarantineRows);
  assert.equal(after.duplicateRows, before.duplicateRows);
  assert.equal(after.rawTotal, before.rawTotal);
  assert.deepEqual(after, before);
});
