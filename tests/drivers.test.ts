import assert from "node:assert/strict";
import test from "node:test";
import { computeDrivers, verifyDrivers } from "../lib/drivers";
import type { EnrichedRow, Quarter } from "../lib/enrich";
import { runPipeline } from "../lib/pipeline";

function assertClose(
  actual: number | null,
  expected: number,
  eps: number,
  label = ""
): void {
  assert.notEqual(actual, null, `Expected non-null for ${label}`);
  assert.ok(
    Math.abs((actual as number) - expected) <= eps,
    `${label}: expected ${actual} within ${eps} of ${expected}`
  );
}

function makeRow(overrides: Partial<EnrichedRow> = {}): EnrichedRow {
  const month = overrides.month ?? "2025-07";
  const m = Number(month.slice(5, 7));
  const quarter: Quarter =
    m <= 3 ? "Q1" : m <= 6 ? "Q2" : m <= 9 ? "Q3" : "Q4";

  return {
    record_id: "R_TEST",
    record_date: `${month}-15`,
    branch_id: "B01",
    product_id: "P01",
    dealer_id: "D01",
    channel: "DIRECT",
    quantity: 10,
    unit_price: "100",
    unit_cost: "60",
    discount_rate: "0.1",
    status: "COMPLETED",
    lead_days: "3",
    sourceFile: "test.csv",
    sourceRow: 1,
    leadDays: 3,
    month,
    quarter,
    region: "BAC",
    category: "FRESH_MILK",
    segment: "REGULAR",
    revenue: 100,
    cost: 60,
    grossProfit: 40,
    event_count: 0,
    event_score_mean: null,
    ...overrides,
  };
}

test("(1) synthetic hand-computed volumeEffect and valueEffect match deltaRevenue", () => {
  const rows: EnrichedRow[] = [
    makeRow({
      record_id: "R1",
      month: "2025-07",
      category: "FRESH_MILK",
      channel: "DIRECT",
      revenue: 100,
    }),
    makeRow({
      record_id: "R2",
      month: "2025-08",
      category: "FRESH_MILK",
      channel: "DIRECT",
      revenue: 300,
    }),
    makeRow({
      record_id: "R3",
      month: "2025-10",
      category: "FRESH_MILK",
      channel: "DIRECT",
      revenue: 120,
    }),
    makeRow({
      record_id: "R4",
      month: "2025-09",
      category: "CHEESE",
      channel: "GENERAL_TRADE",
      revenue: 500,
    }),
    makeRow({
      record_id: "R5",
      month: "2025-11",
      category: "CHEESE",
      channel: "GENERAL_TRADE",
      revenue: 650,
    }),
  ];

  const drivers = computeDrivers(rows);
  assert.equal(drivers.comparable, true);

  const fresh = drivers.dimensions.category.find((g) => g.group === "FRESH_MILK");
  assert.ok(fresh);
  assert.equal(fresh.q3.completed, 2);
  assert.equal(fresh.q4.completed, 1);
  assert.equal(fresh.q3.revenue, 400);
  assert.equal(fresh.q4.revenue, 120);
  assert.equal(fresh.q3.aov, 200);
  assert.equal(fresh.q4.aov, 120);
  assert.equal(fresh.volumeEffect, -200);
  assert.equal(fresh.valueEffect, -80);
  assert.equal(fresh.deltaRevenue, -280);
  assert.equal((fresh.volumeEffect ?? 0) + (fresh.valueEffect ?? 0), -280);
});

test("(2) q3.completed = 0 yields null aovPct, volumeEffect, valueEffect with reason and no NaN", () => {
  const rows: EnrichedRow[] = [
    makeRow({
      record_id: "Q3_CANCEL_ONLY",
      month: "2025-07",
      category: "FRESH_MILK",
      status: "CANCELLED",
      revenue: 0,
    }),
    makeRow({
      record_id: "Q4_OK",
      month: "2025-10",
      category: "FRESH_MILK",
      status: "COMPLETED",
      revenue: 250,
    }),
  ];

  const drivers = computeDrivers(rows);
  const g = drivers.dimensions.category[0];
  assert.equal(g.q3.completed, 0);
  assert.equal(g.aovPct, null);
  assert.equal(g.volumeEffect, null);
  assert.equal(g.valueEffect, null);
  assert.ok(g.reason && g.reason.length > 0);
  const serialized = JSON.stringify(drivers);
  assert.equal(serialized.includes("NaN"), false);
  assert.equal(serialized.includes("Infinity"), false);
});

test("(3)-(4) cancelRate divides by all rows, avgDiscount averages COMPLETED only, non-COMPLETED excluded from revenue, out-of-Q3/Q4 months excluded", () => {
  const rows: EnrichedRow[] = [
    makeRow({
      record_id: "Q3_C1",
      month: "2025-07",
      status: "COMPLETED",
      discount_rate: "0.20",
      revenue: 200,
    }),
    makeRow({
      record_id: "Q3_RET",
      month: "2025-08",
      status: "RETURNED",
      discount_rate: "0.90",
      revenue: 9999,
    }),
    makeRow({
      record_id: "Q3_CAN",
      month: "2025-09",
      status: "CANCELLED",
      discount_rate: "0.50",
      revenue: 8888,
    }),
    makeRow({
      record_id: "Q4_C1",
      month: "2025-10",
      status: "COMPLETED",
      discount_rate: "0.10",
      revenue: 300,
    }),
    makeRow({
      record_id: "Q4_C2",
      month: "2025-12",
      status: "COMPLETED",
      discount_rate: "0.30",
      revenue: 500,
    }),
    // Outside Q3/Q4: must not affect anything even with misleading quarter field
    makeRow({
      record_id: "OUT_2026",
      month: "2026-01",
      quarter: "Q3",
      status: "COMPLETED",
      discount_rate: "0.0",
      revenue: 1_000_000,
    }),
  ];

  const drivers = computeDrivers(rows);
  assert.equal(drivers.totals.q3.rows, 3);
  assert.equal(drivers.totals.q3.completed, 1);
  assert.equal(drivers.totals.q3.returned, 1);
  assert.equal(drivers.totals.q3.cancelled, 1);
  assert.equal(drivers.totals.q3.revenue, 200);
  assertClose(drivers.totals.q3.cancelRate, 1 / 3, 1e-9, "q3.cancelRate");
  assertClose(drivers.totals.q3.avgDiscount, 0.2, 1e-9, "q3.avgDiscount");

  assert.equal(drivers.totals.q4.rows, 2);
  assert.equal(drivers.totals.q4.completed, 2);
  assert.equal(drivers.totals.q4.revenue, 800);
  assert.equal(drivers.totals.q4.cancelRate, 0);
  assertClose(drivers.totals.q4.avgDiscount, 0.2, 1e-9, "q4.avgDiscount");
});

test("(5) missing Q4 yields comparable=false cleanly without throwing", () => {
  const rows: EnrichedRow[] = [
    makeRow({ record_id: "Q3_1", month: "2025-07", revenue: 500 }),
  ];

  const drivers = computeDrivers(rows);
  assert.equal(drivers.comparable, false);
  assert.ok(drivers.reason && drivers.reason.length > 0);
  assert.equal(drivers.totals.q4.rows, 0);
  assert.equal(drivers.totals.q4.completed, 0);
  assert.equal(drivers.totals.q4.aov, null);
});

test("(6) tampering deltaRevenue or effect throws DRIVERS_DELTA_MISMATCH and DRIVERS_EFFECT_MISMATCH", () => {
  const rows: EnrichedRow[] = [
    makeRow({ record_id: "Q3_1", month: "2025-07", revenue: 100 }),
    makeRow({ record_id: "Q4_1", month: "2025-10", revenue: 150 }),
  ];

  const tamperedDelta = computeDrivers(rows);
  tamperedDelta.dimensions.category[0].deltaRevenue += 1;
  assert.throws(() => verifyDrivers(tamperedDelta), /DRIVERS_DELTA_MISMATCH/);

  const tamperedEffect = computeDrivers(rows);
  tamperedEffect.dimensions.category[0].valueEffect =
    (tamperedEffect.dimensions.category[0].valueEffect ?? 0) + 5;
  assert.throws(() => verifyDrivers(tamperedEffect), /DRIVERS_EFFECT_MISMATCH/);
});

test("(7) real data_de03 computeDrivers matches every Section H expectation", async () => {
  const pipe = await runPipeline();
  assert.equal(pipe.ok, true);
  if (!pipe.ok) return;

  const drivers = computeDrivers(pipe.enriched.rows);
  assert.equal(drivers.comparable, true);

  // Totals
  assert.equal(drivers.totals.q3.rows, 11470);
  assert.equal(drivers.totals.q3.completed, 10252);
  assert.equal(drivers.totals.q3.returned, 544);
  assert.equal(drivers.totals.q3.cancelled, 674);
  assertClose(drivers.totals.q3.cancelRate, 0.058762, 1e-6, "tot.q3.cancelRate");
  assertClose(drivers.totals.q3.avgDiscount, 0.068341, 1e-6, "tot.q3.avgDiscount");
  assertClose(drivers.totals.q3.avgQuantity, 23.4772, 1e-4, "tot.q3.avgQuantity");
  assertClose(drivers.totals.q3.avgUnitPrice, 37928.44, 1e-2, "tot.q3.avgUnitPrice");

  assert.equal(drivers.totals.q4.rows, 11233);
  assert.equal(drivers.totals.q4.completed, 9659);
  assert.equal(drivers.totals.q4.returned, 541);
  assert.equal(drivers.totals.q4.cancelled, 1033);
  assertClose(drivers.totals.q4.cancelRate, 0.091961, 1e-6, "tot.q4.cancelRate");
  assertClose(drivers.totals.q4.avgDiscount, 0.105397, 1e-6, "tot.q4.avgDiscount");
  assertClose(drivers.totals.q4.avgQuantity, 22.2274, 1e-4, "tot.q4.avgQuantity");
  assertClose(drivers.totals.q4.avgUnitPrice, 37819.72, 1e-2, "tot.q4.avgUnitPrice");

  // Channels
  const chMap = new Map(drivers.dimensions.channel.map((c) => [c.group, c]));
  const direct = chMap.get("DIRECT")!;
  assert.equal(direct.q3.rows, 3833);
  assert.equal(direct.q4.rows, 3681);
  assert.equal(direct.q3.completed, 3396);
  assert.equal(direct.q4.completed, 2955);
  assert.equal(direct.q3.cancelled, 234);
  assert.equal(direct.q4.cancelled, 553);
  assertClose(direct.q3.cancelRate, 0.061049, 1e-6, "DIRECT q3 cr");
  assertClose(direct.q4.cancelRate, 0.150231, 1e-6, "DIRECT q4 cr");
  assertClose(direct.q3.avgDiscount, 0.069317, 1e-6, "DIRECT q3 disc");
  assertClose(direct.q4.avgDiscount, 0.189272, 1e-6, "DIRECT q4 disc");
  assertClose(direct.q3.avgQuantity, 22.6425, 1e-4, "DIRECT q3 qty");
  assertClose(direct.q4.avgQuantity, 20.8176, 1e-4, "DIRECT q4 qty");
  assertClose(direct.q3.avgUnitPrice, 37995.32, 1e-2, "DIRECT q3 price");
  assertClose(direct.q4.avgUnitPrice, 37939.15, 1e-2, "DIRECT q4 price");
  assertClose(direct.q3.aov, 802181.86, 1e-2, "DIRECT q3 aov");
  assertClose(direct.q4.aov, 641727.06, 1e-2, "DIRECT q4 aov");
  assertClose(direct.volumeEffect, -353762201, 1, "DIRECT volEff");
  assertClose(direct.valueEffect, -474143938, 1, "DIRECT valEff");
  assert.equal(direct.deltaRevenue, -827906139);

  const gt = chMap.get("GENERAL_TRADE")!;
  assert.equal(gt.q3.rows, 3855);
  assert.equal(gt.q4.rows, 3842);
  assert.equal(gt.q3.completed, 3466);
  assert.equal(gt.q4.completed, 3390);
  assert.equal(gt.q3.cancelled, 217);
  assert.equal(gt.q4.cancelled, 263);
  assertClose(gt.q3.cancelRate, 0.056291, 1e-6, "GT q3 cr");
  assertClose(gt.q4.cancelRate, 0.068454, 1e-6, "GT q4 cr");
  assertClose(gt.q3.avgDiscount, 0.068078, 1e-6, "GT q3 disc");
  assertClose(gt.q4.avgDiscount, 0.06841, 1e-6, "GT q4 disc");
  assertClose(gt.q3.avgQuantity, 23.3113, 1e-4, "GT q3 qty");
  assertClose(gt.q4.avgQuantity, 21.3708, 1e-4, "GT q4 qty");
  assertClose(gt.q3.aov, 825567.98, 1e-2, "GT q3 aov");
  assertClose(gt.q4.aov, 753315.33, 1e-2, "GT q4 aov");
  assertClose(gt.volumeEffect, -62743167, 1, "GT volEff");
  assertClose(gt.valueEffect, -244936511, 1, "GT valEff");
  assert.equal(gt.deltaRevenue, -307679678);

  const mt = chMap.get("MODERN_TRADE")!;
  assert.equal(mt.q3.rows, 3782);
  assert.equal(mt.q4.rows, 3710);
  assert.equal(mt.q3.completed, 3390);
  assert.equal(mt.q4.completed, 3314);
  assert.equal(mt.q3.cancelled, 223);
  assert.equal(mt.q4.cancelled, 217);
  assertClose(mt.q3.cancelRate, 0.058964, 1e-6, "MT q3 cr");
  assertClose(mt.q4.cancelRate, 0.058491, 1e-6, "MT q4 cr");
  assertClose(mt.q3.avgDiscount, 0.067631, 1e-6, "MT q3 disc");
  assertClose(mt.q4.avgDiscount, 0.068443, 1e-6, "MT q4 disc");
  assertClose(mt.q3.avgQuantity, 24.4829, 1e-4, "MT q3 qty");
  assertClose(mt.q4.avgQuantity, 24.3606, 1e-4, "MT q4 qty");
  assertClose(mt.q3.aov, 856590.82, 1e-2, "MT q3 aov");
  assertClose(mt.q4.aov, 856157.12, 1e-2, "MT q4 aov");
  assertClose(mt.volumeEffect, -65100903, 1, "MT volEff");
  assertClose(mt.valueEffect, -1437289, 1, "MT valEff");
  assert.equal(mt.deltaRevenue, -66538192);

  // Categories
  const catMap = new Map(drivers.dimensions.category.map((c) => [c.group, c]));
  const cheese = catMap.get("CHEESE")!;
  assert.equal(cheese.q3.rows, 2785);
  assert.equal(cheese.q4.rows, 2828);
  assert.equal(cheese.q3.completed, 2489);
  assert.equal(cheese.q4.completed, 2426);
  assert.equal(cheese.q3.cancelled, 181);
  assert.equal(cheese.q4.cancelled, 261);
  assertClose(cheese.q3.cancelRate, 0.064991, 1e-6, "CHEESE q3 cr");
  assertClose(cheese.q4.cancelRate, 0.092291, 1e-6, "CHEESE q4 cr");
  assertClose(cheese.q3.avgDiscount, 0.069506, 1e-6, "CHEESE q3 disc");
  assertClose(cheese.q4.avgDiscount, 0.106257, 1e-6, "CHEESE q4 disc");
  assertClose(cheese.q3.avgQuantity, 24.2993, 1e-4, "CHEESE q3 qty");
  assertClose(cheese.q4.avgQuantity, 24.8075, 1e-4, "CHEESE q4 qty");
  assertClose(cheese.q3.aov, 856588.79, 1e-2, "CHEESE q3 aov");
  assertClose(cheese.q4.aov, 865591.84, 1e-2, "CHEESE q4 aov");
  assertClose(cheese.volumeEffect, -53965094, 1, "CHEESE volEff");
  assertClose(cheese.valueEffect, 21841384, 1, "CHEESE valEff");
  assert.equal(cheese.deltaRevenue, -32123710);

  const fresh = catMap.get("FRESH_MILK")!;
  assert.equal(fresh.q3.rows, 2933);
  assert.equal(fresh.q4.rows, 2808);
  assert.equal(fresh.q3.completed, 2631);
  assert.equal(fresh.q4.completed, 2445);
  assert.equal(fresh.q3.cancelled, 150);
  assert.equal(fresh.q4.cancelled, 231);
  assertClose(fresh.q3.cancelRate, 0.051142, 1e-6, "FRESH q3 cr");
  assertClose(fresh.q4.cancelRate, 0.082265, 1e-6, "FRESH q4 cr");
  assertClose(fresh.q3.avgDiscount, 0.067963, 1e-6, "FRESH q3 disc");
  assertClose(fresh.q4.avgDiscount, 0.104458, 1e-6, "FRESH q4 disc");
  assertClose(fresh.q3.avgQuantity, 22.954, 1e-4, "FRESH q3 qty");
  assertClose(fresh.q4.avgQuantity, 15.6986, 1e-4, "FRESH q4 qty");
  assertClose(fresh.q3.avgUnitPrice, 37508.63, 1e-2, "FRESH q3 price");
  assertClose(fresh.q4.avgUnitPrice, 37428.26, 1e-2, "FRESH q4 price");
  assertClose(fresh.q3.aov, 807998.59, 1e-2, "FRESH q3 aov");
  assertClose(fresh.q4.aov, 516652.72, 1e-2, "FRESH q4 aov");
  assertClose(fresh.volumeEffect, -150287739, 1, "FRESH volEff");
  assertClose(fresh.valueEffect, -712340655, 1, "FRESH valEff");
  assert.equal(fresh.deltaRevenue, -862628393);

  const nut = catMap.get("NUT_MILK")!;
  assert.equal(nut.q3.rows, 2948);
  assert.equal(nut.q4.rows, 2799);
  assert.equal(nut.q3.completed, 2621);
  assert.equal(nut.q4.completed, 2387);
  assert.equal(nut.q3.cancelled, 177);
  assert.equal(nut.q4.cancelled, 289);
  assertClose(nut.q3.cancelRate, 0.060041, 1e-6, "NUT q3 cr");
  assertClose(nut.q4.cancelRate, 0.103251, 1e-6, "NUT q4 cr");
  assertClose(nut.q3.avgDiscount, 0.067257, 1e-6, "NUT q3 disc");
  assertClose(nut.q4.avgDiscount, 0.106602, 1e-6, "NUT q4 disc");
  assertClose(nut.q3.avgQuantity, 22.9294, 1e-4, "NUT q3 qty");
  assertClose(nut.q4.avgQuantity, 24.0926, 1e-4, "NUT q4 qty");
  assertClose(nut.q3.aov, 810892.74, 1e-2, "NUT q3 aov");
  assertClose(nut.q4.aov, 823119.29, 1e-2, "NUT q4 aov");
  assertClose(nut.volumeEffect, -189748902, 1, "NUT volEff");
  assertClose(nut.valueEffect, 29184762, 1, "NUT valEff");
  assert.equal(nut.deltaRevenue, -160564140);

  const yogurt = catMap.get("YOGURT")!;
  assert.equal(yogurt.q3.rows, 2804);
  assert.equal(yogurt.q4.rows, 2798);
  assert.equal(yogurt.q3.completed, 2511);
  assert.equal(yogurt.q4.completed, 2401);
  assert.equal(yogurt.q3.cancelled, 166);
  assert.equal(yogurt.q4.cancelled, 252);
  assertClose(yogurt.q3.cancelRate, 0.059201, 1e-6, "YOGURT q3 cr");
  assertClose(yogurt.q4.cancelRate, 0.090064, 1e-6, "YOGURT q4 cr");
  assertClose(yogurt.q3.avgDiscount, 0.068714, 1e-6, "YOGURT q3 disc");
  assertClose(yogurt.q4.avgDiscount, 0.104286, 1e-6, "YOGURT q4 disc");
  assertClose(yogurt.q3.avgQuantity, 23.7822, 1e-4, "YOGURT q3 qty");
  assertClose(yogurt.q4.avgQuantity, 24.4144, 1e-4, "YOGURT q4 qty");
  assertClose(yogurt.q3.aov, 838800.26, 1e-2, "YOGURT q3 aov");
  assertClose(yogurt.q4.aov, 816084.83, 1e-2, "YOGURT q4 aov");
  assertClose(yogurt.volumeEffect, -92268028, 1, "YOGURT volEff");
  assertClose(yogurt.valueEffect, -54539738, 1, "YOGURT valEff");
  assert.equal(yogurt.deltaRevenue, -146807766);

  // Region & segment
  const regMap = new Map(drivers.dimensions.region.map((r) => [r.group, r]));
  assertClose(regMap.get("BAC")!.q3.cancelRate, 0.06181, 1e-6, "BAC q3 cr");
  assertClose(regMap.get("BAC")!.q4.cancelRate, 0.093179, 1e-6, "BAC q4 cr");
  assertClose(regMap.get("NAM")!.q3.cancelRate, 0.056503, 1e-6, "NAM q3 cr");
  assertClose(regMap.get("NAM")!.q4.cancelRate, 0.101558, 1e-6, "NAM q4 cr");
  assertClose(regMap.get("TRUNG")!.q3.cancelRate, 0.057967, 1e-6, "TRUNG q3 cr");
  assertClose(regMap.get("TRUNG")!.q4.cancelRate, 0.081331, 1e-6, "TRUNG q4 cr");

  const segMap = new Map(drivers.dimensions.segment.map((s) => [s.group, s]));
  assertClose(segMap.get("NEW")!.q3.cancelRate, 0.061284, 1e-6, "NEW q3 cr");
  assertClose(segMap.get("NEW")!.q4.cancelRate, 0.085259, 1e-6, "NEW q4 cr");
  assertClose(segMap.get("PRIORITY")!.q3.cancelRate, 0.060646, 1e-6, "PRI q3 cr");
  assertClose(segMap.get("PRIORITY")!.q4.cancelRate, 0.097185, 1e-6, "PRI q4 cr");
  assertClose(segMap.get("REGULAR")!.q3.cancelRate, 0.054418, 1e-6, "REG q3 cr");
  assertClose(segMap.get("REGULAR")!.q4.cancelRate, 0.093463, 1e-6, "REG q4 cr");

  // Cells: DIRECT x FRESH_MILK
  const cell = drivers.cells.find(
    (c) => c.channel === "DIRECT" && c.category === "FRESH_MILK"
  );
  assert.ok(cell);
  assert.equal(cell.q3.rows, 990);
  assert.equal(cell.q4.rows, 910);
  assert.equal(cell.q3.completed, 888);
  assert.equal(cell.q4.completed, 747);
  assert.equal(cell.q3.cancelled, 48);
  assert.equal(cell.q4.cancelled, 124);
  assert.equal(cell.q3.revenue, 690124854);
  assert.equal(cell.q4.revenue, 330809727);
  assertClose(cell.q3.avgQuantity, 21.9944, 1e-4, "cell q3 qty");
  assertClose(cell.q4.avgQuantity, 14.6145, 1e-4, "cell q4 qty");
  assertClose(cell.q3.avgDiscount, 0.0683, 1e-4, "cell q3 disc");
  assertClose(cell.q4.avgDiscount, 0.1893, 1e-4, "cell q4 disc");

  console.log(
    "[drivers real summary]",
    JSON.stringify(
      {
        totals: drivers.totals,
        channel: drivers.dimensions.channel,
        category: drivers.dimensions.category,
        freshMilkDirectCell: cell,
      },
      null,
      2
    )
  );
});
