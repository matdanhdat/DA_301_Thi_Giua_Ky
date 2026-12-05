import assert from "node:assert/strict";
import test from "node:test";
import { POST } from "../app/api/eda/route";
import {
  computeAverageRanks,
  computeEda,
  computePearson,
  computeSpearman,
  CORRELATION_JUSTIFICATION,
  DDOF_NOTE,
  HYPOTHESIS_LIMITATION,
  OUTLIER_POLICY,
  PERCENTILE_METHOD,
  verifyHistogram,
} from "../lib/eda";
import type { EnrichedRow } from "../lib/enrich";
import { runPipeline } from "../lib/pipeline";

function assertClose(
  actual: number | null,
  expected: number,
  absEps: number,
  relEps = 0
): void {
  assert.notEqual(actual, null);
  const act = actual as number;
  const diff = Math.abs(act - expected);
  const allowed = Math.max(absEps, Math.abs(expected) * relEps);
  assert.ok(
    diff <= allowed,
    `Expected ${act} to match ${expected} within ${allowed} (diff=${diff})`
  );
}

function makeRow(overrides: Partial<EnrichedRow> = {}): EnrichedRow {
  return {
    record_id: "D03-SYN-1",
    record_date: "2025-07-10",
    branch_id: "U001",
    product_id: "P001",
    dealer_id: "C00001",
    channel: "DIRECT",
    quantity: 10,
    unit_price: "10000",
    unit_cost: "5000",
    discount_rate: "0",
    status: "COMPLETED",
    lead_days: "5",
    sourceFile: "syn.csv",
    sourceRow: 1,
    leadDays: 5,
    month: "2025-07",
    quarter: "Q3",
    region: "BAC",
    category: "CHEESE",
    segment: "NEW",
    revenue: 100000,
    cost: 50000,
    grossProfit: 50000,
    event_count: 1,
    event_score_mean: 3,
    ...overrides,
  };
}

test("(1) synthetic small dataset [1,2,3,4,100] matches hand calculation, edge cases n=0/1 and non-finite throw", () => {
  const rows = [1, 2, 3, 4, 100].map((rev, idx) =>
    makeRow({
      record_id: `SYN-${idx}`,
      revenue: rev,
      leadDays: idx + 1,
      event_score_mean: idx + 1,
    })
  );

  const eda = computeEda(rows);
  assert.equal(eda.summary.n, 5);
  assert.equal(eda.summary.mean, 22);
  assert.equal(eda.summary.median, 3);
  assert.equal(eda.summary.p25, 2);
  assert.equal(eda.summary.p75, 4);
  assert.equal(eda.summary.iqr, 2);
  assert.equal(eda.summary.min, 1);
  assert.equal(eda.summary.max, 100);
  assert.equal(eda.summary.lowerFence, -1);
  assert.equal(eda.summary.upperFence, 7);
  assert.equal(eda.summary.nBelowLowerFence, 0);
  assert.equal(eda.summary.nAboveUpperFence, 1);
  assert.equal(eda.summary.ddofNote, DDOF_NOTE);
  assert.equal(eda.summary.percentileMethod, PERCENTILE_METHOD);

  const expectedSumSq = 21 ** 2 + 20 ** 2 + 19 ** 2 + 18 ** 2 + 78 ** 2;
  assertClose(eda.summary.stdDdof1, Math.sqrt(expectedSumSq / 4), 1e-12);
  assertClose(eda.summary.stdDdof0, Math.sqrt(expectedSumSq / 5), 1e-12);

  // n = 0 returns null with reason, no NaN
  const emptyEda = computeEda([]);
  assert.equal(emptyEda.summary.n, 0);
  assert.equal(emptyEda.summary.mean, null);
  assert.equal(emptyEda.summary.stdDdof1, null);
  assert.ok(emptyEda.summary.reason && emptyEda.summary.reason.length > 0);
  assert.equal(emptyEda.correlation.pearson, null);
  assert.equal(emptyEda.correlation.spearman, null);
  assert.ok(emptyEda.correlation.reason && emptyEda.correlation.reason.length > 0);

  // n = 1 returns stdDdof1 = null with reason, stdDdof0 = 0
  const oneEda = computeEda([makeRow({ revenue: 500 })]);
  assert.equal(oneEda.summary.n, 1);
  assert.equal(oneEda.summary.mean, 500);
  assert.equal(oneEda.summary.stdDdof0, 0);
  assert.equal(oneEda.summary.stdDdof1, null);
  assert.ok(oneEda.summary.reason && oneEda.summary.reason.length > 0);

  // Non-finite revenue throws clearly
  assert.throws(
    () => computeEda([makeRow({ revenue: Number.NaN })]),
    /INVALID_REVENUE/
  );
  assert.throws(
    () => computeEda([makeRow({ revenue: Number.POSITIVE_INFINITY })]),
    /INVALID_REVENUE/
  );
});

test("(2) Spearman with tied ranks, perfect linear monotonicity, pairs < 3 and zero variance", () => {
  const x = [1, 2, 2, 3];
  const y = [1, 3, 2, 4];

  assert.deepEqual(computeAverageRanks(x), [1, 2.5, 2.5, 4]);
  assert.deepEqual(computeAverageRanks(y), [1, 3, 2, 4]);

  // Hand calc: sxx=4.5, syy=5.0, sxy=4.5 -> 4.5 / sqrt(22.5) = sqrt(0.9)
  const sp = computeSpearman(x, y);
  assertClose(sp.value, Math.sqrt(0.9), 1e-12);

  // Via computeEda as well
  const tiedRows = x.map((xv, i) =>
    makeRow({
      record_id: `TIE-${i}`,
      leadDays: xv,
      event_score_mean: y[i],
    })
  );
  const tiedEda = computeEda(tiedRows);
  assert.equal(tiedEda.correlation.pairs, 4);
  assertClose(tiedEda.correlation.spearman, Math.sqrt(0.9), 1e-12);

  // Perfect monotonic linear relationship -> Pearson = 1, Spearman = 1
  const lx = [1, 5, 10, 20];
  const ly = [2, 10, 20, 40];
  assertClose(computePearson(lx, ly).value, 1, 1e-12);
  assertClose(computeSpearman(lx, ly).value, 1, 1e-12);

  // pairs < 3 -> null + reason, no NaN
  const twoPairs = computeEda([
    makeRow({ record_id: "P1", leadDays: 1, event_score_mean: 2 }),
    makeRow({ record_id: "P2", leadDays: 3, event_score_mean: 4 }),
  ]);
  assert.equal(twoPairs.correlation.pairs, 2);
  assert.equal(twoPairs.correlation.pearson, null);
  assert.equal(twoPairs.correlation.spearman, null);
  assert.ok(twoPairs.correlation.reason && twoPairs.correlation.reason.length > 0);

  // Zero variance -> null + reason, no NaN
  const constX = computeEda([
    makeRow({ record_id: "Z1", leadDays: 5, event_score_mean: 1 }),
    makeRow({ record_id: "Z2", leadDays: 5, event_score_mean: 2 }),
    makeRow({ record_id: "Z3", leadDays: 5, event_score_mean: 3 }),
    makeRow({ record_id: "Z4", leadDays: 5, event_score_mean: 4 }),
  ]);
  assert.equal(constX.correlation.pairs, 4);
  assert.equal(constX.correlation.pearson, null);
  assert.equal(constX.correlation.spearman, null);
  assert.ok(constX.correlation.reason && constX.correlation.reason.length > 0);
});

test("(3) null event_score_mean is NOT treated as 0 (correlation and pairs stay unchanged)", () => {
  const baseRows = [
    makeRow({ record_id: "B1", leadDays: 2, event_score_mean: 1, discount_rate: "0" }),
    makeRow({ record_id: "B2", leadDays: 5, event_score_mean: 2, discount_rate: "0" }),
    makeRow({ record_id: "B3", leadDays: 10, event_score_mean: 4, discount_rate: "0" }),
    makeRow({ record_id: "B4", leadDays: 20, event_score_mean: 5, discount_rate: "0" }),
  ];
  const withNullRows = [
    ...baseRows,
    makeRow({ record_id: "N1", leadDays: 35, event_score_mean: null, discount_rate: "0" }),
    makeRow({ record_id: "N2", leadDays: 40, event_score_mean: null, discount_rate: "0" }),
  ];

  const base = computeEda(baseRows);
  const withNull = computeEda(withNullRows);

  assert.equal(withNull.summary.n, base.summary.n + 2);
  assert.equal(withNull.correlation.pairs, base.correlation.pairs);
  assert.equal(withNull.correlation.pairs, 4);
  assert.equal(withNull.correlation.pearson, base.correlation.pearson);
  assert.equal(withNull.correlation.spearman, base.correlation.spearman);
  assert.equal(withNull.byDiscountBand.bands[0].pairs, 4);
  assert.equal(withNull.byDiscountBand.bands[0].meanScore, 3);
});

test("(4) CANCELLED/RETURNED are excluded from EDA; 2026-01 COMPLETED is excluded from monthlyRevenue", () => {
  const rows = [
    makeRow({ record_id: "C1", status: "COMPLETED", month: "2025-07", quarter: "Q3", revenue: 100000 }),
    makeRow({ record_id: "C2", status: "COMPLETED", month: "2025-10", quarter: "Q4", revenue: 200000 }),
    makeRow({ record_id: "C2026", status: "COMPLETED", month: "2026-01", quarter: "Q1", revenue: 999999 }),
    makeRow({ record_id: "RET1", status: "RETURNED", month: "2025-07", quarter: "Q3", revenue: 555555 }),
    makeRow({ record_id: "CAN1", status: "CANCELLED", month: "2025-10", quarter: "Q4", revenue: 777777 }),
  ];

  const eda = computeEda(rows);
  assert.equal(eda.summary.n, 3);
  assert.equal(eda.summary.max, 999999);
  assert.equal(eda.monthlyRevenue.length, 12);
  assert.equal(eda.monthlyRevenue[0].month, "2025-01");
  assert.equal(eda.monthlyRevenue[11].month, "2025-12");

  const monthlyTotal = eda.monthlyRevenue.reduce((acc, m) => acc + m.revenue, 0);
  assert.equal(monthlyTotal, 300000);
  assert.equal(eda.monthlyRevenue.find((m) => m.month === "2025-07")?.revenue, 100000);
  assert.equal(eda.monthlyRevenue.find((m) => m.month === "2025-10")?.revenue, 200000);
});

test("(5) histogram total count equals n and left-closed boundary puts 250000 in bin index 1", () => {
  const boundaryRevenues = [
    0,
    249999,
    250000, // bin 1: [250k, 500k)
    499999,
    500000, // bin 2: [500k, 750k)
    5000000, // bin 8: >= 5M (to: null)
  ];
  const rows = boundaryRevenues.map((rev, i) =>
    makeRow({ record_id: `BIN-${i}`, revenue: rev })
  );

  const eda = computeEda(rows);
  const sumCounts = eda.histogram.reduce((acc, b) => acc + b.count, 0);
  assert.equal(sumCounts, rows.length);
  assert.equal(eda.histogram.length, 9);
  assert.equal(eda.histogram[0].count, 2); // 0, 249999
  assert.equal(eda.histogram[1].from, 250000);
  assert.equal(eda.histogram[1].to, 500000);
  assert.equal(eda.histogram[1].count, 2); // 250000, 499999
  assert.equal(eda.histogram[2].count, 1); // 500000
  assert.equal(eda.histogram[8].to, null);
  assert.equal(eda.histogram[8].count, 1); // 5000000
});

test("(6) deliberately corrupting a histogram bin count throws HISTOGRAM_MISMATCH", () => {
  const eda = computeEda([
    makeRow({ record_id: "H1", revenue: 100000 }),
    makeRow({ record_id: "H2", revenue: 300000 }),
  ]);
  const mutated = eda.histogram.map((b, idx) =>
    idx === 0 ? { ...b, count: b.count + 1 } : { ...b }
  );
  assert.throws(() => verifyHistogram(mutated, 2), /HISTOGRAM_MISMATCH/);
});

test("(7) real De_03 dataset matches every Section C number, 5 outliers, correlation & hypotheses", async () => {
  const pipe = await runPipeline();
  assert.equal(pipe.ok, true);
  if (!pipe.ok) return;

  const eda = computeEda(pipe.enriched.rows);

  // Summary exact Section C check
  assert.equal(eda.summary.n, 39880);
  assertClose(eda.summary.mean, 812901.474674022, 1e-6, 1e-9);
  assert.equal(eda.summary.median, 617500);
  assertClose(eda.summary.stdDdof1, 1455730.2009281954, 1e-6, 1e-9);
  assertClose(eda.summary.stdDdof0, 1455711.949432123, 1e-6, 1e-9);
  assert.equal(eda.summary.min, 33440);
  assert.equal(eda.summary.max, 79744500);
  assert.equal(eda.summary.p25, 340860);
  assert.equal(eda.summary.p75, 1044767.5);
  assert.equal(eda.summary.iqr, 703907.5);
  assert.equal(eda.summary.upperFence, 2100628.75);
  assert.equal(eda.summary.nAboveUpperFence, 1322);
  assert.equal(eda.summary.nBelowLowerFence, 0);
  assert.ok((eda.summary.lowerFence ?? 0) < 0);

  // Histogram counts
  assert.deepEqual(
    eda.histogram.map((b) => b.count),
    [6053, 10008, 7443, 5508, 6361, 2845, 1538, 50, 74]
  );
  assert.equal(
    eda.histogram.reduce((acc, b) => acc + b.count, 0),
    39880
  );

  // Monthly revenue 2025-01..12
  assert.deepEqual(
    eda.monthlyRevenue.map((m) => m.revenue),
    [
      2788466373,
      2576636937,
      2974320253,
      2743513548,
      2768018671,
      2790736783,
      2783786218,
      2904728394,
      2800956515,
      2448621522,
      2455898675,
      2382826921,
    ]
  );
  assert.equal(
    eda.monthlyRevenue.reduce((acc, m) => acc + m.revenue, 0),
    32418510810
  );

  // byCategory
  const expectedCats = [
    { category: "CHEESE", n: 10077, sumRevenue: 8731793512, mean: 866507.25, median: 658350, p25: 362880, p75: 1096488, min: 52800, max: 79744500 },
    { category: "FRESH_MILK", n: 9934, sumRevenue: 7366613271, mean: 741555.59, median: 561600, p25: 306720, p75: 960435, min: 33440, max: 57996000 },
    { category: "NUT_MILK", n: 9932, sumRevenue: 8134096536, mean: 818978.71, median: 633600, p25: 348027, p75: 1060367, min: 54093, max: 77760000 },
    { category: "YOGURT", n: 9937, sumRevenue: 8186007491, mean: 823790.63, median: 626220, p25: 349360, p75: 1066230, min: 51480, max: 66555000 },
  ];
  assert.equal(eda.byCategory.length, 4);
  for (let i = 0; i < expectedCats.length; i++) {
    const got = eda.byCategory[i];
    const exp = expectedCats[i];
    assert.equal(got.category, exp.category);
    assert.equal(got.n, exp.n);
    assert.equal(got.sumRevenue, exp.sumRevenue);
    assertClose(got.mean, exp.mean, 0.01, 1e-4);
    assert.equal(got.median, exp.median);
    assert.equal(got.p25, exp.p25);
    assert.equal(got.p75, exp.p75);
    assert.equal(got.min, exp.min);
    assert.equal(got.max, exp.max);
  }

  // leadVsScore
  const expectedLeads = [
    { group: "0-3", n: 3054, pairs: 2269, meanScore: 3.040473, medianScore: 3.0, meanRevenue: 828492.52 },
    { group: "4-7", n: 3983, pairs: 2959, meanScore: 2.996508, medianScore: 3.0, meanRevenue: 819049.81 },
    { group: "8-14", n: 7037, pairs: 5271, meanScore: 3.001866, medianScore: 3.0, meanRevenue: 827735.79 },
    { group: "15-30", n: 15867, pairs: 11891, meanScore: 2.984134, medianScore: 3.0, meanRevenue: 804095.42 },
    { group: ">30", n: 9939, pairs: 7497, meanScore: 2.996354, medianScore: 3.0, meanRevenue: 809202.19 },
  ];
  assert.equal(eda.leadVsScore.groups.length, 5);
  for (let i = 0; i < expectedLeads.length; i++) {
    const got = eda.leadVsScore.groups[i];
    const exp = expectedLeads[i];
    assert.equal(got.group, exp.group);
    assert.equal(got.n, exp.n);
    assert.equal(got.pairs, exp.pairs);
    assertClose(got.meanScore, exp.meanScore, 1e-6, 1e-4);
    assert.equal(got.medianScore, exp.medianScore);
    assertClose(got.meanRevenue, exp.meanRevenue, 0.01, 1e-4);
  }

  // byDiscountBand
  const expectedBands = [
    { band: "B0: 0", n: 6079, meanRevenue: 860249.81, meanQuantity: 22.7959, pairs: 4535, meanScore: 2.986512 },
    { band: "B1: (0,0.05]", n: 12496, meanRevenue: 850236.66, meanQuantity: 23.3618, pairs: 9454, meanScore: 2.990339 },
    { band: "B2: (0.05,0.10]", n: 12301, meanRevenue: 821253.49, meanQuantity: 23.8396, pairs: 9207, meanScore: 3.012599 },
    { band: "B3: (0.10,0.15]", n: 7010, meanRevenue: 743491.56, meanQuantity: 23.194, pairs: 5225, meanScore: 2.979011 },
    { band: "B4: >0.15", n: 1994, meanRevenue: 627071.13, meanQuantity: 20.8501, pairs: 1466, meanScore: 3.014666 },
  ];
  assert.equal(eda.byDiscountBand.bands.length, 5);
  assert.ok(eda.byDiscountBand.note.includes("discount_rate"));
  for (let i = 0; i < expectedBands.length; i++) {
    const got = eda.byDiscountBand.bands[i];
    const exp = expectedBands[i];
    assert.equal(got.band, exp.band);
    assert.equal(got.n, exp.n);
    assertClose(got.meanRevenue, exp.meanRevenue, 0.01, 1e-4);
    assertClose(got.meanQuantity, exp.meanQuantity, 1e-4, 1e-4);
    assert.equal(got.pairs, exp.pairs);
    assertClose(got.meanScore, exp.meanScore, 1e-6, 1e-4);
  }

  // correlation
  assert.equal(eda.correlation.pairs, 29887);
  assertClose(eda.correlation.pearson, -0.005857819200752367, 1e-6);
  assertClose(eda.correlation.spearman, -0.006295207362095331, 1e-6);
  assert.equal(eda.correlation.justification, CORRELATION_JUSTIFICATION);
  assert.ok(eda.correlation.interpretation.includes("tương quan rất yếu"));

  // top 5 outliers
  const expectedOutliers = [
    { record_id: "D03-003647", revenue: 79744500, quantity: 1650, unit_price: 53700, discount_rate: 0.1, category: "CHEESE", channel: "MODERN_TRADE", region: "BAC" },
    { record_id: "D03-007294", revenue: 77760000, quantity: 1800, unit_price: 48000, discount_rate: 0.1, category: "NUT_MILK", channel: "DIRECT", region: "TRUNG" },
    { record_id: "D03-017714", revenue: 75543600, quantity: 1650, unit_price: 47200, discount_rate: 0.03, category: "CHEESE", channel: "MODERN_TRADE", region: "BAC" },
    { record_id: "D03-002084", revenue: 66555000, quantity: 1800, unit_price: 43500, discount_rate: 0.15, category: "YOGURT", channel: "MODERN_TRADE", region: "BAC" },
    { record_id: "D03-004689", revenue: 57996000, quantity: 1200, unit_price: 53700, discount_rate: 0.1, category: "FRESH_MILK", channel: "MODERN_TRADE", region: "BAC" },
  ];
  assert.equal(eda.outliers.length, 5);
  assert.equal(eda.outlierPolicy, OUTLIER_POLICY);
  for (let i = 0; i < expectedOutliers.length; i++) {
    const got = eda.outliers[i];
    const exp = expectedOutliers[i];
    assert.equal(got.record_id, exp.record_id);
    assert.equal(got.revenue, exp.revenue);
    assert.equal(got.quantity, exp.quantity);
    assert.equal(got.unit_price, exp.unit_price);
    assert.equal(got.discount_rate, exp.discount_rate);
    assert.equal(got.category, exp.category);
    assert.equal(got.channel, exp.channel);
    assert.equal(got.region, exp.region);
    assert.ok(got.multipleOfMedian !== null && got.multipleOfMedian > 90);
    assert.ok(got.reasonText.includes("GIỮ"));
  }

  // hypotheses: exact 3 items with fixed limitation & numeric observations
  assert.equal(eda.hypotheses.length, 3);
  assert.deepEqual(
    eda.hypotheses.map((h) => h.id),
    ["H1", "H2", "H3"]
  );
  for (const h of eda.hypotheses) {
    assert.equal(h.limitation, HYPOTHESIS_LIMITATION);
    assert.ok(h.observation.length > 20);
  }
  assert.ok(eda.hypotheses[1].observation.includes("561600"));
});

test("(8) POST /api/eda returns 200 with exact numbers on valid request and 400 on invalid dataset", async () => {
  const okRes = await POST(
    new Request("http://localhost/api/eda", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ dataset: "de03" }),
    })
  );
  assert.equal(okRes.status, 200);
  const okJson = await okRes.json();
  assert.equal(okJson.summary.n, 39880);
  assert.equal(okJson.correlation.pairs, 29887);
  assert.equal(okJson.outliers.length, 5);
  assert.equal(okJson.hypotheses.length, 3);
  assert.equal(typeof okJson.durationMs, "number");

  const badDatasetRes = await POST(
    new Request("http://localhost/api/eda", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ dataset: "wrong" }),
    })
  );
  assert.equal(badDatasetRes.status, 400);

  const badJsonRes = await POST(
    new Request("http://localhost/api/eda", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{bad-json",
    })
  );
  assert.equal(badJsonRes.status, 400);
});
