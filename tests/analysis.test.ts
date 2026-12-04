import assert from "node:assert/strict";
import test from "node:test";
import { POST } from "../app/api/analysis/route";
import { decomposeQ3Q4, verifyDecomposition } from "../lib/decompose";
import type { EnrichedRow } from "../lib/enrich";
import {
  computeKpis,
  MONTHS_2025,
  MONTHS_Q3,
  MONTHS_Q4,
} from "../lib/kpi";
import { runPipeline } from "../lib/pipeline";
import {
  compareReturnRates,
  DESCRIPTIVE_NOTE,
  LEAD_GROUP_DEFINITION,
  returnRateBy,
} from "../lib/returns";
import { loadTargets, makeTargetKey } from "../lib/targets";

function assertNear(actual: number | null, expected: number, eps = 1e-9): void {
  assert.notEqual(actual, null);
  assert.ok(
    Math.abs((actual as number) - expected) <= eps,
    `Expected ${actual} to be within ${eps} of ${expected}`
  );
}

function makeEnrichedRow(overrides: Partial<EnrichedRow> = {}): EnrichedRow {
  return {
    record_id: "D03-SYN-1",
    record_date: "2025-07-15",
    branch_id: "U001",
    product_id: "P001",
    dealer_id: "C00001",
    channel: "DIRECT",
    quantity: 2,
    unit_price: "10000",
    unit_cost: "5000",
    discount_rate: "0",
    status: "COMPLETED",
    lead_days: "5",
    sourceFile: "synthetic.csv",
    sourceRow: 1,
    leadDays: 5,
    month: "2025-07",
    quarter: "Q3",
    region: "BAC",
    category: "CHEESE",
    segment: "NEW",
    revenue: 20000,
    cost: 10000,
    grossProfit: 10000,
    event_count: 0,
    event_score_mean: null,
    ...overrides,
  };
}

test("(1) no COMPLETED rows yields aov=null with reason in naReasons", () => {
  const rows = [
    makeEnrichedRow({
      status: "RETURNED",
      revenue: 0,
      cost: 0,
      grossProfit: 0,
    }),
  ];
  const targets = new Map<string, number>([
    [makeTargetKey("2025-07", "U001"), 100000],
  ]);

  const kpi = computeKpis(rows, targets, MONTHS_Q3);
  assert.equal(kpi.completed, 0);
  assert.equal(kpi.aov, null);
  assert.equal(kpi.grossMargin, null);
  assert.ok(kpi.naReasons.some((r) => r.includes("aov")));
});

test("(2) no COMPLETED + RETURNED rows yields returnRate=null", () => {
  const rows = [
    makeEnrichedRow({
      status: "CANCELLED",
      revenue: 0,
      cost: 0,
      grossProfit: 0,
    }),
  ];
  const targets = new Map<string, number>();

  const kpi = computeKpis(rows, targets, MONTHS_Q3);
  assert.equal(kpi.completed, 0);
  assert.equal(kpi.returned, 0);
  assert.equal(kpi.returnRate, null);
  assert.ok(kpi.naReasons.some((r) => r.includes("returnRate")));

  const ret = returnRateBy(rows, "category", MONTHS_Q3);
  assert.equal(ret.groups[0].returnRate, null);
});

test("(3) empty Q3 returns comparable=false, pctChange=null, and does not throw", () => {
  const rows = [
    makeEnrichedRow({
      record_id: "D03-Q4-ONLY",
      month: "2025-10",
      quarter: "Q4",
      revenue: 50000,
    }),
  ];

  const dec = decomposeQ3Q4(rows, "region");
  assert.equal(dec.comparable, false);
  assert.ok(dec.message?.includes("không đủ dữ liệu để so sánh Q3 và Q4"));
  assert.equal(dec.totalQ3, 0);
  assert.equal(dec.totalQ4, 50000);
  assert.equal(dec.pctChangeTotal, null);
  assert.equal(dec.groups[0].pctChange, null);
});

test("(4) group appearing only in Q4 has delta=q4Revenue, pctChange=null, and reconciles", () => {
  const rows = [
    makeEnrichedRow({
      record_id: "D03-Q3",
      month: "2025-08",
      category: "CHEESE",
      revenue: 100000,
    }),
    makeEnrichedRow({
      record_id: "D03-Q4",
      month: "2025-11",
      category: "ICE_CREAM",
      revenue: 40000,
    }),
  ];

  const dec = decomposeQ3Q4(rows, "category");
  assert.equal(dec.comparable, true);
  assert.equal(dec.totalDelta, -60000);

  const ice = dec.groups.find((g) => g.group === "ICE_CREAM");
  assert.ok(ice);
  assert.equal(ice.q3Revenue, 0);
  assert.equal(ice.q4Revenue, 40000);
  assert.equal(ice.delta, 40000);
  assert.equal(ice.pctChange, null);
});

test("(5) row in month 2026-01 is excluded from Q3, Q4, and year 2025", () => {
  const rows = [
    makeEnrichedRow({
      record_id: "D03-2025",
      month: "2025-07",
      quarter: "Q3",
      revenue: 25000,
      grossProfit: 10000,
    }),
    makeEnrichedRow({
      record_id: "D03-2026",
      record_date: "2026-01-10",
      month: "2026-01",
      quarter: "Q1",
      revenue: 9999999,
      grossProfit: 9999999,
    }),
  ];
  const targets = new Map<string, number>([
    [makeTargetKey("2025-07", "U001"), 50000],
    [makeTargetKey("2026-01", "U001"), 50000],
  ]);

  const kpi2025 = computeKpis(rows, targets, MONTHS_2025);
  assert.equal(kpi2025.rows, 1);
  assert.equal(kpi2025.revenue, 25000);

  const kpiQ3 = computeKpis(rows, targets, MONTHS_Q3);
  assert.equal(kpiQ3.rows, 1);
  assert.equal(kpiQ3.revenue, 25000);

  const kpiQ4 = computeKpis(rows, targets, MONTHS_Q4);
  assert.equal(kpiQ4.rows, 0);
  assert.equal(kpiQ4.revenue, 0);

  const dec = decomposeQ3Q4(rows, "region");
  assert.equal(dec.totalQ3, 25000);
  assert.equal(dec.totalQ4, 0);

  const ret = returnRateBy(rows, "region", MONTHS_2025);
  assert.equal(ret.groups.reduce((s, g) => s + g.completed + g.returned, 0), 1);
});

test("(6) (month, branch_id) without target goes to unmatchedRevenue and stays out of targetAttainment", () => {
  const rows = [
    makeEnrichedRow({
      record_id: "D03-MATCHED",
      month: "2025-07",
      branch_id: "U001",
      revenue: 80000,
    }),
    makeEnrichedRow({
      record_id: "D03-UNMATCHED",
      month: "2025-07",
      branch_id: "U999",
      revenue: 50000,
    }),
  ];
  const targets = new Map<string, number>([
    [makeTargetKey("2025-07", "U001"), 100000],
  ]);

  const kpi = computeKpis(rows, targets, MONTHS_Q3);
  assert.equal(kpi.revenue, 130000);
  assert.equal(kpi.targetRevenue, 100000);
  assert.equal(kpi.targetKeysMatched, 1);
  assert.equal(kpi.unmatchedRevenue, 50000);
  assertNear(kpi.targetAttainment, 0.8);
});

test("(7) duplicate (month, branch_id) in targets throws DUPLICATE_TARGET_KEY", () => {
  const dupCsv =
    "month,branch_id,revenue_target\n" +
    "2025-01,U001,100000\n" +
    "2025-01, u001 ,200000\n";

  assert.throws(() => loadTargets(dupCsv), /DUPLICATE_TARGET_KEY/);
});

test("(8) tampering a group delta causes verifyDecomposition to throw DECOMPOSITION_MISMATCH", () => {
  const rows = [
    makeEnrichedRow({ month: "2025-07", region: "BAC", revenue: 30000 }),
    makeEnrichedRow({ month: "2025-10", region: "BAC", revenue: 10000 }),
  ];
  const dec = decomposeQ3Q4(rows, "region");
  const tampered = dec.groups.map((g, i) =>
    i === 0 ? { ...g, delta: g.delta + 1 } : g
  );

  assert.throws(
    () => verifyDecomposition(tampered, dec.totalDelta),
    /DECOMPOSITION_MISMATCH/
  );
});

test("real De_03 metrics match every expected KPI, decomposition, and return rate in Section F", async () => {
  const pipeline = await runPipeline();
  assert.equal(pipeline.ok, true);
  if (!pipeline.ok) return;

  const targets = loadTargets();
  const rows = pipeline.enriched.rows;

  const y2025 = computeKpis(rows, targets, MONTHS_2025);
  assert.equal(y2025.rows, 45120);
  assert.equal(y2025.revenue, 32418510810);
  assert.equal(y2025.grossProfit, 9134611616);
  assertNear(y2025.grossMargin, 0.2817714752394575);
  assertNear(y2025.aov, 812901.474674022);
  assert.equal(y2025.completed, 39880);
  assert.equal(y2025.returned, 2209);
  assert.equal(y2025.cancelled, 3031);
  assertNear(y2025.returnRate, 0.05248402195347953);
  assert.equal(y2025.targetRevenue, 33787646373);
  assert.equal(y2025.targetKeysMatched, 360);
  assertNear(y2025.targetAttainment, 0.9594782202972834);

  const q3 = computeKpis(rows, targets, MONTHS_Q3);
  assert.equal(q3.revenue, 8489471127);
  assert.equal(q3.grossProfit, 2480329004);
  assertNear(q3.grossMargin, 0.2921653147640183);
  assertNear(q3.aov, 828079.5090714007);
  assert.equal(q3.completed, 10252);
  assert.equal(q3.returned, 544);
  assert.equal(q3.cancelled, 674);
  assertNear(q3.returnRate, 0.05038903297517599);
  assert.equal(q3.targetRevenue, 8777609692);
  assert.equal(q3.targetKeysMatched, 90);
  assertNear(q3.targetAttainment, 0.9671734589357952);

  const q4 = computeKpis(rows, targets, MONTHS_Q4);
  assert.equal(q4.revenue, 7287347118);
  assert.equal(q4.grossProfit, 1801530424);
  assertNear(q4.grossMargin, 0.2472134776659887);
  assertNear(q4.aov, 754461.8612692825);
  assert.equal(q4.completed, 9659);
  assert.equal(q4.returned, 541);
  assert.equal(q4.cancelled, 1033);
  assertNear(q4.returnRate, 0.05303921568627451);
  assert.equal(q4.targetRevenue, 7600810573);
  assert.equal(q4.targetKeysMatched, 90);
  assertNear(q4.targetAttainment, 0.9587592070622702);

  const byRegion = decomposeQ3Q4(rows, "region");
  assert.equal(byRegion.totalDelta, -1202124009);
  assertNear(byRegion.pctChangeTotal, -0.141601754810939);
  assert.equal(byRegion.groups[0].group, "TRUNG");
  assert.equal(byRegion.groups[0].rank, 1);
  assertNear(byRegion.groups[0].shareOfTotalDelta, 0.43098297024362986);
  const regionMap = new Map(byRegion.groups.map((g) => [g.group, g]));
  assert.equal(regionMap.get("NAM")?.q3Revenue, 2817415310);
  assert.equal(regionMap.get("NAM")?.q4Revenue, 2411069272);
  assert.equal(regionMap.get("NAM")?.delta, -406346038);
  assert.equal(regionMap.get("BAC")?.q3Revenue, 2703337181);
  assert.equal(regionMap.get("BAC")?.q4Revenue, 2425654186);
  assert.equal(regionMap.get("BAC")?.delta, -277682995);
  assert.equal(regionMap.get("TRUNG")?.q3Revenue, 2968718636);
  assert.equal(regionMap.get("TRUNG")?.q4Revenue, 2450623660);
  assert.equal(regionMap.get("TRUNG")?.delta, -518094976);

  const byChannel = decomposeQ3Q4(rows, "channel");
  assert.equal(byChannel.totalDelta, -1202124009);
  assert.equal(byChannel.groups[0].group, "DIRECT");
  assert.equal(byChannel.groups[0].rank, 1);
  assertNear(byChannel.groups[0].shareOfTotalDelta, 0.6887027734257656);
  const channelMap = new Map(byChannel.groups.map((g) => [g.group, g]));
  assert.equal(channelMap.get("DIRECT")?.q3Revenue, 2724209603);
  assert.equal(channelMap.get("DIRECT")?.q4Revenue, 1896303464);
  assert.equal(channelMap.get("DIRECT")?.delta, -827906139);
  assert.equal(channelMap.get("MODERN_TRADE")?.q3Revenue, 2903842893);
  assert.equal(channelMap.get("MODERN_TRADE")?.q4Revenue, 2837304701);
  assert.equal(channelMap.get("MODERN_TRADE")?.delta, -66538192);
  assert.equal(channelMap.get("GENERAL_TRADE")?.q3Revenue, 2861418631);
  assert.equal(channelMap.get("GENERAL_TRADE")?.q4Revenue, 2553738953);
  assert.equal(channelMap.get("GENERAL_TRADE")?.delta, -307679678);

  const byCategory = decomposeQ3Q4(rows, "category");
  assert.equal(byCategory.totalDelta, -1202124009);
  assert.equal(byCategory.groups[0].group, "FRESH_MILK");
  assert.equal(byCategory.groups[0].rank, 1);
  assertNear(byCategory.groups[0].shareOfTotalDelta, 0.7175868600424901);
  assertNear(byCategory.groups[0].pctChange, -0.40578154881531936);
  const categoryMap = new Map(byCategory.groups.map((g) => [g.group, g]));
  assert.equal(categoryMap.get("CHEESE")?.q3Revenue, 2132049503);
  assert.equal(categoryMap.get("CHEESE")?.q4Revenue, 2099925793);
  assert.equal(categoryMap.get("CHEESE")?.delta, -32123710);
  assert.equal(categoryMap.get("YOGURT")?.q3Revenue, 2106227441);
  assert.equal(categoryMap.get("YOGURT")?.q4Revenue, 1959419675);
  assert.equal(categoryMap.get("YOGURT")?.delta, -146807766);
  assert.equal(categoryMap.get("NUT_MILK")?.q3Revenue, 2125349882);
  assert.equal(categoryMap.get("NUT_MILK")?.q4Revenue, 1964785742);
  assert.equal(categoryMap.get("NUT_MILK")?.delta, -160564140);
  assert.equal(categoryMap.get("FRESH_MILK")?.q3Revenue, 2125844301);
  assert.equal(categoryMap.get("FRESH_MILK")?.q4Revenue, 1263215908);
  assert.equal(categoryMap.get("FRESH_MILK")?.delta, -862628393);

  const bySegment = decomposeQ3Q4(rows, "segment");
  assert.equal(bySegment.totalDelta, -1202124009);
  const segmentMap = new Map(bySegment.groups.map((g) => [g.group, g]));
  assert.equal(segmentMap.get("REGULAR")?.q3Revenue, 2894251811);
  assert.equal(segmentMap.get("REGULAR")?.q4Revenue, 2385311903);
  assert.equal(segmentMap.get("REGULAR")?.delta, -508939908);
  assert.equal(segmentMap.get("NEW")?.q3Revenue, 2755132448);
  assert.equal(segmentMap.get("NEW")?.q4Revenue, 2434750536);
  assert.equal(segmentMap.get("NEW")?.delta, -320381912);
  assert.equal(segmentMap.get("PRIORITY")?.q3Revenue, 2840086868);
  assert.equal(segmentMap.get("PRIORITY")?.q4Revenue, 2467284679);
  assert.equal(segmentMap.get("PRIORITY")?.delta, -372802189);

  const retCat = compareReturnRates(rows, "category");
  assert.equal(retCat.note, DESCRIPTIVE_NOTE);
  const retCatMap = new Map(retCat.groups.map((g) => [g.group, g]));
  assert.deepEqual(
    [retCatMap.get("CHEESE")?.q3.completed, retCatMap.get("CHEESE")?.q3.returned],
    [2489, 115]
  );
  assert.deepEqual(
    [retCatMap.get("CHEESE")?.q4.completed, retCatMap.get("CHEESE")?.q4.returned],
    [2426, 141]
  );
  assert.deepEqual(
    [
      retCatMap.get("FRESH_MILK")?.q3.completed,
      retCatMap.get("FRESH_MILK")?.q3.returned,
    ],
    [2631, 152]
  );
  assert.deepEqual(
    [
      retCatMap.get("FRESH_MILK")?.q4.completed,
      retCatMap.get("FRESH_MILK")?.q4.returned,
    ],
    [2445, 132]
  );
  assert.deepEqual(
    [
      retCatMap.get("NUT_MILK")?.q3.completed,
      retCatMap.get("NUT_MILK")?.q3.returned,
    ],
    [2621, 150]
  );
  assert.deepEqual(
    [
      retCatMap.get("NUT_MILK")?.q4.completed,
      retCatMap.get("NUT_MILK")?.q4.returned,
    ],
    [2387, 123]
  );
  assert.deepEqual(
    [retCatMap.get("YOGURT")?.q3.completed, retCatMap.get("YOGURT")?.q3.returned],
    [2511, 127]
  );
  assert.deepEqual(
    [retCatMap.get("YOGURT")?.q4.completed, retCatMap.get("YOGURT")?.q4.returned],
    [2401, 145]
  );

  const retLead = compareReturnRates(rows, "leadGroup");
  assert.deepEqual(retLead.leadGroupDefinition, LEAD_GROUP_DEFINITION);
  const retLeadMap = new Map(retLead.groups.map((g) => [g.group, g]));
  assert.deepEqual(
    [retLeadMap.get("0-3")?.q3.completed, retLeadMap.get("0-3")?.q3.returned],
    [759, 40]
  );
  assert.deepEqual(
    [retLeadMap.get("0-3")?.q4.completed, retLeadMap.get("0-3")?.q4.returned],
    [770, 34]
  );
  assert.deepEqual(
    [retLeadMap.get("4-7")?.q3.completed, retLeadMap.get("4-7")?.q3.returned],
    [1024, 48]
  );
  assert.deepEqual(
    [retLeadMap.get("4-7")?.q4.completed, retLeadMap.get("4-7")?.q4.returned],
    [998, 61]
  );
  assert.deepEqual(
    [retLeadMap.get("8-14")?.q3.completed, retLeadMap.get("8-14")?.q3.returned],
    [1772, 98]
  );
  assert.deepEqual(
    [retLeadMap.get("8-14")?.q4.completed, retLeadMap.get("8-14")?.q4.returned],
    [1725, 96]
  );
  assert.deepEqual(
    [
      retLeadMap.get("15-30")?.q3.completed,
      retLeadMap.get("15-30")?.q3.returned,
    ],
    [4048, 220]
  );
  assert.deepEqual(
    [
      retLeadMap.get("15-30")?.q4.completed,
      retLeadMap.get("15-30")?.q4.returned,
    ],
    [3779, 230]
  );
  assert.deepEqual(
    [retLeadMap.get(">30")?.q3.completed, retLeadMap.get(">30")?.q3.returned],
    [2649, 138]
  );
  assert.deepEqual(
    [retLeadMap.get(">30")?.q4.completed, retLeadMap.get(">30")?.q4.returned],
    [2387, 120]
  );

  const retRegion = compareReturnRates(rows, "region");
  const retRegionMap = new Map(retRegion.groups.map((g) => [g.group, g]));
  assert.deepEqual(
    [retRegionMap.get("BAC")?.q3.completed, retRegionMap.get("BAC")?.q3.returned],
    [3378, 189]
  );
  assert.deepEqual(
    [retRegionMap.get("BAC")?.q4.completed, retRegionMap.get("BAC")?.q4.returned],
    [3188, 189]
  );
  assert.deepEqual(
    [retRegionMap.get("NAM")?.q3.completed, retRegionMap.get("NAM")?.q3.returned],
    [3357, 183]
  );
  assert.deepEqual(
    [retRegionMap.get("NAM")?.q4.completed, retRegionMap.get("NAM")?.q4.returned],
    [3150, 194]
  );
  assert.deepEqual(
    [
      retRegionMap.get("TRUNG")?.q3.completed,
      retRegionMap.get("TRUNG")?.q3.returned,
    ],
    [3517, 172]
  );
  assert.deepEqual(
    [
      retRegionMap.get("TRUNG")?.q4.completed,
      retRegionMap.get("TRUNG")?.q4.returned,
    ],
    [3321, 158]
  );

  const retChannel = compareReturnRates(rows, "channel");
  const retChannelMap = new Map(retChannel.groups.map((g) => [g.group, g]));
  assert.deepEqual(
    [
      retChannelMap.get("DIRECT")?.q3.completed,
      retChannelMap.get("DIRECT")?.q3.returned,
    ],
    [3396, 203]
  );
  assert.deepEqual(
    [
      retChannelMap.get("DIRECT")?.q4.completed,
      retChannelMap.get("DIRECT")?.q4.returned,
    ],
    [2955, 173]
  );
  assert.deepEqual(
    [
      retChannelMap.get("GENERAL_TRADE")?.q3.completed,
      retChannelMap.get("GENERAL_TRADE")?.q3.returned,
    ],
    [3466, 172]
  );
  assert.deepEqual(
    [
      retChannelMap.get("GENERAL_TRADE")?.q4.completed,
      retChannelMap.get("GENERAL_TRADE")?.q4.returned,
    ],
    [3390, 189]
  );
  assert.deepEqual(
    [
      retChannelMap.get("MODERN_TRADE")?.q3.completed,
      retChannelMap.get("MODERN_TRADE")?.q3.returned,
    ],
    [3390, 169]
  );
  assert.deepEqual(
    [
      retChannelMap.get("MODERN_TRADE")?.q4.completed,
      retChannelMap.get("MODERN_TRADE")?.q4.returned,
    ],
    [3314, 179]
  );

  const retSegment = compareReturnRates(rows, "segment");
  const retSegmentMap = new Map(retSegment.groups.map((g) => [g.group, g]));
  assert.deepEqual(
    [retSegmentMap.get("NEW")?.q3.completed, retSegmentMap.get("NEW")?.q3.returned],
    [3374, 195]
  );
  assert.deepEqual(
    [retSegmentMap.get("NEW")?.q4.completed, retSegmentMap.get("NEW")?.q4.returned],
    [3243, 201]
  );
  assert.deepEqual(
    [
      retSegmentMap.get("PRIORITY")?.q3.completed,
      retSegmentMap.get("PRIORITY")?.q3.returned,
    ],
    [3408, 170]
  );
  assert.deepEqual(
    [
      retSegmentMap.get("PRIORITY")?.q4.completed,
      retSegmentMap.get("PRIORITY")?.q4.returned,
    ],
    [3230, 170]
  );
  assert.deepEqual(
    [
      retSegmentMap.get("REGULAR")?.q3.completed,
      retSegmentMap.get("REGULAR")?.q3.returned,
    ],
    [3470, 179]
  );
  assert.deepEqual(
    [
      retSegmentMap.get("REGULAR")?.q4.completed,
      retSegmentMap.get("REGULAR")?.q4.returned,
    ],
    [3186, 170]
  );
});

test("POST /api/analysis returns 200 with full KPI, decomposition, returns, and 400 on invalid dataset", async () => {
  const res = await POST(
    new Request("http://localhost/api/analysis", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ dataset: "de03" }),
    })
  );
  assert.equal(res.status, 200);
  const json = (await res.json()) as {
    kpis: {
      year2025: { revenue: number; targetAttainment: number };
      q3: { revenue: number };
      q4: { revenue: number };
    };
    decomposition: {
      region: { totalDelta: number };
      channel: { totalDelta: number };
      category: { totalDelta: number };
      segment: { totalDelta: number };
    };
    note: string;
    durationMs: number;
  };

  assert.equal(json.kpis.year2025.revenue, 32418510810);
  assertNear(json.kpis.year2025.targetAttainment, 0.9594782202972834);
  assert.equal(json.kpis.q3.revenue, 8489471127);
  assert.equal(json.kpis.q4.revenue, 7287347118);
  assert.equal(json.decomposition.region.totalDelta, -1202124009);
  assert.equal(json.decomposition.channel.totalDelta, -1202124009);
  assert.equal(json.decomposition.category.totalDelta, -1202124009);
  assert.equal(json.decomposition.segment.totalDelta, -1202124009);
  assert.equal(json.note, DESCRIPTIVE_NOTE);
  assert.equal(typeof json.durationMs, "number");

  const badRes = await POST(
    new Request("http://localhost/api/analysis", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ dataset: "other" }),
    })
  );
  assert.equal(badRes.status, 400);
});
