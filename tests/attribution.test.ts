import assert from "node:assert/strict";
import test from "node:test";
import { POST } from "../app/api/returns-attribution/route";
import {
  ATTRIBUTION_NOTE,
  attributeReturnRateChange,
  type AttributionResult,
  verifyAttribution,
} from "../lib/attribution";
import type { EnrichedRow } from "../lib/enrich";
import { runPipeline } from "../lib/pipeline";

function assertNear(actual: number | null, expected: number, eps: number): void {
  assert.notEqual(actual, null);
  assert.ok(
    Math.abs((actual as number) - expected) <= eps,
    `Expected ${actual} to be within ${eps} of ${expected}`
  );
}

function makeRow(overrides: Partial<EnrichedRow> = {}): EnrichedRow {
  return {
    record_id: "D03-A-1",
    record_date: "2025-07-10",
    branch_id: "U001",
    product_id: "P001",
    dealer_id: "C00001",
    channel: "DIRECT",
    quantity: 1,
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
    revenue: 10000,
    cost: 5000,
    grossProfit: 5000,
    event_count: 0,
    event_score_mean: null,
    ...overrides,
  };
}

test("(1)-(2) synthetic attribution sums contributionPP to deltaTotalPP and rateEffectPP + mixEffectPP = contributionPP", () => {
  const rows: EnrichedRow[] = [
    ...Array.from({ length: 90 }, (_, i) =>
      makeRow({ record_id: `Q3-C-${i}`, month: "2025-07", region: "BAC", status: "COMPLETED" })
    ),
    ...Array.from({ length: 10 }, (_, i) =>
      makeRow({ record_id: `Q3-R-${i}`, month: "2025-07", region: "BAC", status: "RETURNED" })
    ),
    ...Array.from({ length: 100 }, (_, i) =>
      makeRow({ record_id: `Q3-N-${i}`, month: "2025-08", region: "NAM", status: "COMPLETED" })
    ),
    ...Array.from({ length: 80 }, (_, i) =>
      makeRow({ record_id: `Q4-C-${i}`, month: "2025-10", region: "BAC", status: "COMPLETED" })
    ),
    ...Array.from({ length: 20 }, (_, i) =>
      makeRow({ record_id: `Q4-R-${i}`, month: "2025-10", region: "BAC", status: "RETURNED" })
    ),
    ...Array.from({ length: 95 }, (_, i) =>
      makeRow({ record_id: `Q4-N-C-${i}`, month: "2025-11", region: "NAM", status: "COMPLETED" })
    ),
    ...Array.from({ length: 5 }, (_, i) =>
      makeRow({ record_id: `Q4-N-R-${i}`, month: "2025-11", region: "NAM", status: "RETURNED" })
    ),
  ];

  const res = attributeReturnRateChange(rows, "region");
  assert.equal(res.comparable, true);
  const sumContrib = res.groups.reduce(
    (acc, g) => acc + (g.contributionPP ?? 0),
    0
  );
  assertNear(sumContrib, res.deltaTotalPP as number, 1e-9);

  for (const g of res.groups) {
    assertNear(
      (g.rateEffectPP ?? 0) + (g.mixEffectPP ?? 0),
      g.contributionPP as number,
      1e-9
    );
  }
});

test("(3) group appearing only in Q4 has only mixEffectPP (rateEffectPP=0) and reconciles total", () => {
  const rows: EnrichedRow[] = [
    makeRow({ record_id: "Q3-1", month: "2025-07", category: "CHEESE", status: "COMPLETED" }),
    makeRow({ record_id: "Q3-2", month: "2025-07", category: "CHEESE", status: "RETURNED" }),
    makeRow({ record_id: "Q4-1", month: "2025-10", category: "CHEESE", status: "COMPLETED" }),
    makeRow({ record_id: "Q4-2", month: "2025-10", category: "ICE_CREAM", status: "RETURNED" }),
  ];

  const res = attributeReturnRateChange(rows, "category");
  assert.equal(res.comparable, true);
  const ice = res.groups.find((g) => g.group === "ICE_CREAM");
  assert.ok(ice);
  assert.equal(ice.d3, 0);
  assert.equal(ice.r3, null);
  assert.equal(ice.rateEffectPP, 0);
  assertNear(ice.mixEffectPP, ice.contributionPP as number, 1e-9);

  const sumContrib = res.groups.reduce(
    (acc, g) => acc + (g.contributionPP ?? 0),
    0
  );
  assertNear(sumContrib, res.deltaTotalPP as number, 1e-9);
});

test("(4) missing Q3 or Q4 returns comparable=false without errors or NaN", () => {
  const onlyQ4 = [
    makeRow({ record_id: "Q4-1", month: "2025-10", status: "COMPLETED" }),
    makeRow({ record_id: "Q4-2", month: "2025-11", status: "RETURNED" }),
  ];

  const res = attributeReturnRateChange(onlyQ4, "category");
  assert.equal(res.comparable, false);
  assert.ok(res.message?.includes("không đủ dữ liệu để so sánh Q3 và Q4"));
  assert.equal(res.deltaTotalPP, null);
  assert.equal(res.overallTest.z, null);
  assert.equal(res.overallTest.pValue, null);
  assert.equal(Number.isNaN(res.rate3), false);
});

test("(5) rows in month 2026-01 and CANCELLED rows do not affect attribution", () => {
  const baseRows: EnrichedRow[] = [
    makeRow({ record_id: "Q3-1", month: "2025-07", status: "COMPLETED" }),
    makeRow({ record_id: "Q3-2", month: "2025-08", status: "RETURNED" }),
    makeRow({ record_id: "Q4-1", month: "2025-10", status: "COMPLETED" }),
    makeRow({ record_id: "Q4-2", month: "2025-11", status: "COMPLETED" }),
  ];

  const withIgnored: EnrichedRow[] = [
    ...baseRows,
    makeRow({ record_id: "Q3-CAN", month: "2025-07", status: "CANCELLED" }),
    makeRow({ record_id: "Q4-CAN", month: "2025-10", status: "CANCELLED" }),
    makeRow({ record_id: "FUT-1", month: "2026-01", quarter: "Q3", status: "RETURNED" }),
  ];

  const resBase = attributeReturnRateChange(baseRows, "region");
  const resExtra = attributeReturnRateChange(withIgnored, "region");
  assert.equal(resExtra.D3, resBase.D3);
  assert.equal(resExtra.R3, resBase.R3);
  assert.equal(resExtra.D4, resBase.D4);
  assert.equal(resExtra.R4, resBase.R4);
  assert.equal(resExtra.deltaTotalPP, resBase.deltaTotalPP);
});

test("(6) tampering contributionPP triggers ATTRIBUTION_MISMATCH", () => {
  const rows: EnrichedRow[] = [
    makeRow({ record_id: "Q3-1", month: "2025-07", status: "COMPLETED" }),
    makeRow({ record_id: "Q3-2", month: "2025-07", status: "RETURNED" }),
    makeRow({ record_id: "Q4-1", month: "2025-10", status: "COMPLETED" }),
  ];
  const res = attributeReturnRateChange(rows, "region");
  const tampered = res.groups.map((g, i) =>
    i === 0 ? { ...g, contributionPP: (g.contributionPP ?? 0) + 1 } : g
  );

  assert.throws(
    () => verifyAttribution(tampered, res.deltaTotalPP as number),
    /ATTRIBUTION_MISMATCH/
  );
});

function assertExpectedDimension(
  actual: AttributionResult,
  expectedGroups: Record<
    string,
    { c: number; rate: number; mix: number; z: number; p: number }
  >
): void {
  assert.equal(actual.comparable, true);
  assert.equal(actual.D3, 10796);
  assert.equal(actual.R3, 544);
  assert.equal(actual.D4, 10200);
  assert.equal(actual.R4, 541);
  assertNear(actual.deltaTotalPP, 0.2650182711098521, 1e-6);
  assertNear(actual.overallTest.z, 0.8669902570746937, 1e-5);
  assertNear(actual.overallTest.pValue, 0.38594734800860786, 1e-6);
  assert.equal(actual.numGroupsSignificant, 0);
  assert.equal(actual.note, ATTRIBUTION_NOTE);

  const sumContrib = actual.groups.reduce(
    (acc, g) => acc + (g.contributionPP ?? 0),
    0
  );
  assertNear(sumContrib, 0.265018, 1e-6);

  const byName = new Map(actual.groups.map((g) => [g.group, g]));
  assert.equal(byName.size, Object.keys(expectedGroups).length);

  for (const [name, exp] of Object.entries(expectedGroups)) {
    const g = byName.get(name);
    assert.ok(g, `Missing group ${name}`);
    assertNear(g.contributionPP, exp.c, 1e-6);
    assertNear(g.rateEffectPP, exp.rate, 1e-6);
    assertNear(g.mixEffectPP, exp.mix, 1e-6);
    assertNear(g.test.z, exp.z, 1e-5);
    assertNear(g.test.pValue, exp.p, 1e-6);
  }
}

test("real De_03 matches all expected attribution and z-test metrics in Section D across 5 dimensions", async () => {
  const pipeline = await runPipeline();
  assert.equal(pipeline.ok, true);
  if (!pipeline.ok) return;

  const rows = pipeline.enriched.rows;

  assertExpectedDimension(attributeReturnRateChange(rows, "category"), {
    CHEESE: { c: 0.317144, rate: 0.270922, mix: 0.046222, z: 1.784256, p: 0.074382 },
    FRESH_MILK: { c: -0.113811, rate: -0.085773, mix: -0.028038, z: -0.554386, p: 0.579315 },
    NUT_MILK: { c: -0.183521, rate: -0.126191, mix: -0.057330, z: -0.840535, p: 0.400608 },
    YOGURT: { c: 0.245207, rate: 0.219893, mix: 0.025314, z: 1.422130, p: 0.154989 },
  });

  assertExpectedDimension(attributeReturnRateChange(rows, "region"), {
    BAC: { c: 0.102293, rate: 0.098699, mix: 0.003594, z: 0.547277, p: 0.584189 },
    NAM: { c: 0.206889, rate: 0.207178, mix: -0.000290, z: 1.151788, p: 0.249408 },
    TRUNG: { c: -0.044163, rate: -0.041262, mix: -0.002901, z: -0.244262, p: 0.807028 },
  });

  assertExpectedDimension(attributeReturnRateChange(rows, "channel"), {
    DIRECT: { c: -0.184248, rate: -0.033661, mix: -0.150586, z: -0.195472, p: 0.845023 },
    GENERAL_TRADE: { c: 0.259759, rate: 0.194014, mix: 0.065744, z: 1.077391, p: 0.281306 },
    MODERN_TRADE: { c: 0.189507, rate: 0.128765, mix: 0.060742, z: 0.728890, p: 0.466069 },
  });

  assertExpectedDimension(attributeReturnRateChange(rows, "segment"), {
    NEW: { c: 0.164364, rate: 0.125781, mix: 0.038583, z: 0.675663, p: 0.499255 },
    PRIORITY: { c: 0.092009, rate: 0.082914, mix: 0.009095, z: 0.482410, p: 0.629514 },
    REGULAR: { c: 0.008645, rate: 0.052676, mix: -0.044031, z: 0.307663, p: 0.758338 },
  });

  assertExpectedDimension(attributeReturnRateChange(rows, "leadGroup"), {
    "0-3": { c: -0.037174, rate: -0.061278, mix: 0.024103, z: -0.741642, p: 0.458304 },
    "4-7": { c: 0.153430, rate: 0.133158, mix: 0.020272, z: 1.343705, p: 0.179044 },
    "8-14": { c: 0.033433, rate: 0.005568, mix: 0.027865, z: 0.042449, p: 0.966140 },
    "15-30": { c: 0.217110, rate: 0.228927, mix: -0.011816, z: 1.167947, p: 0.242828 },
    ">30": { c: -0.101781, rate: -0.040545, mix: -0.061235, z: -0.278338, p: 0.780753 },
  });
});

test("POST /api/returns-attribution returns 200 with all 5 dimensions and 400 on invalid dataset", async () => {
  const res = await POST(
    new Request("http://localhost/api/returns-attribution", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ dataset: "de03" }),
    })
  );
  assert.equal(res.status, 200);
  const json = (await res.json()) as {
    attribution: Record<string, AttributionResult>;
    durationMs: number;
  };

  assertExpectedDimension(json.attribution.category, {
    CHEESE: { c: 0.317144, rate: 0.270922, mix: 0.046222, z: 1.784256, p: 0.074382 },
    FRESH_MILK: { c: -0.113811, rate: -0.085773, mix: -0.028038, z: -0.554386, p: 0.579315 },
    NUT_MILK: { c: -0.183521, rate: -0.126191, mix: -0.057330, z: -0.840535, p: 0.400608 },
    YOGURT: { c: 0.245207, rate: 0.219893, mix: 0.025314, z: 1.422130, p: 0.154989 },
  });
  assert.equal(json.attribution.region.numGroupsSignificant, 0);
  assert.equal(json.attribution.channel.numGroupsSignificant, 0);
  assert.equal(json.attribution.segment.numGroupsSignificant, 0);
  assert.equal(json.attribution.leadGroup.numGroupsSignificant, 0);
  assert.equal(typeof json.durationMs, "number");

  const badRes = await POST(
    new Request("http://localhost/api/returns-attribution", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ dataset: "invalid" }),
    })
  );
  assert.equal(badRes.status, 400);
});
