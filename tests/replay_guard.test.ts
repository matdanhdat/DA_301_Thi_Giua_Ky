import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import type { EnrichedRow } from "../lib/enrich";
import { runPipeline } from "../lib/pipeline";
import {
  applyReplay,
  buildBaseState,
  decimalsEqualExact,
  summarizeState,
} from "../lib/replay";

const HEADER =
  "record_id,record_date,branch_id,product_id,dealer_id,channel,quantity,unit_price,unit_cost,discount_rate,status,lead_days";

function makeCsvLine(row: EnrichedRow, overrideUnitCost?: string): string {
  return [
    row.record_id,
    row.record_date,
    row.branch_id,
    row.product_id,
    row.dealer_id,
    row.channel,
    String(row.quantity),
    row.unit_price,
    overrideUnitCost ?? row.unit_cost,
    row.discount_rate,
    row.status,
    row.lead_days,
  ].join(",");
}

test("(1) decimalsEqualExact handles scale alignment, signs, leading dot, and commas correctly", () => {
  assert.equal(decimalsEqualExact("1000", "100.0"), false);
  assert.equal(decimalsEqualExact("100.0", "1000"), false);
  assert.equal(decimalsEqualExact("5", "0.5"), false);
  assert.equal(decimalsEqualExact("30", "30.0"), true);
  assert.equal(decimalsEqualExact("0.1", "0.10"), true);
  assert.equal(decimalsEqualExact("0.1", "0.1"), true);
  assert.equal(decimalsEqualExact("+5", "5"), true);
  assert.equal(decimalsEqualExact(".5", "0.5"), true);
  assert.equal(decimalsEqualExact("1,000", "1000"), true);
  assert.equal(decimalsEqualExact("-2.50", "-2.5"), true);
  assert.equal(decimalsEqualExact("-2.50", "2.5"), false);
});

test("(2) applyReplay on real base treats .00 unit_cost as duplicate and 1/10th .0 unit_cost as REPLAY_CONFLICT", async () => {
  const pipeline = await runPipeline();
  assert.equal(pipeline.ok, true);
  const base = buildBaseState(pipeline);
  const before = summarizeState(base);

  const sample = base.rows.find(
    (r) =>
      /^\d+$/.test(r.unit_cost.trim()) &&
      Number(r.unit_cost) >= 100 &&
      Number(r.unit_cost) % 10 === 0
  );
  assert.ok(sample);

  // Equal numeric value written with trailing ".00" -> duplicate, NOT conflict
  const dupCsv = `${HEADER}\n${makeCsvLine(sample, `${sample.unit_cost}.00`)}\n`;
  const dupRes = applyReplay(base, dupCsv);
  assert.equal(dupRes.ok, true);
  if (dupRes.ok) {
    assert.equal(dupRes.report.duplicatesVsState, 1);
    assert.equal(dupRes.report.newKeys, 0);
  }
  assert.deepEqual(summarizeState(base), before);

  // 1/10th value written as "<val>.0" -> REPLAY_CONFLICT on unit_cost (never swallowed as equal)
  const oneTenthInt = `${Number(sample.unit_cost) / 10}.0`;
  const conflictCsv = `${HEADER}\n${makeCsvLine(sample, oneTenthInt)}\n`;
  const conflictRes = applyReplay(base, conflictCsv);
  assert.equal(conflictRes.ok, false);
  if (!conflictRes.ok) {
    assert.equal(conflictRes.code, "REPLAY_CONFLICT");
    assert.ok(JSON.stringify(conflictRes.details).includes("unit_cost"));
    assert.ok(JSON.stringify(conflictRes.details).includes(sample.record_id));
  }
  assert.deepEqual(summarizeState(base), before);
});

test("(3) real replay_batch.csv continues to yield exact Section C totals", async () => {
  const pipeline = await runPipeline();
  assert.equal(pipeline.ok, true);
  const base = buildBaseState(pipeline);
  const replayText = fs.readFileSync(
    path.join(process.cwd(), "data_de03", "replay_batch.csv"),
    "utf8"
  );

  const res = applyReplay(base, replayText);
  assert.equal(res.ok, true);
  if (!res.ok) return;

  assert.equal(res.report.newKeys, 1000);
  assert.equal(res.report.duplicatesVsState, 50);
  assert.equal(summarizeState(res.state).totalRevenue, 33164597665);
});
