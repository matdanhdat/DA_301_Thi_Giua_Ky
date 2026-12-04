import assert from "node:assert/strict";
import test from "node:test";
import { POST } from "../app/api/quality/route";
import { gate2 } from "../lib/gate2";
import { runPipeline } from "../lib/pipeline";
import { buildQualityReport, type QualityReport } from "../lib/quality";

test("gate2 blocks CLEAN_TOO_FEW when clean < 100", () => {
  const res = gate2({
    rawTotal: 100,
    clean: 50,
    completedClean: 40,
    cleanByQuarter: { Q3: 25, Q4: 25 },
  });
  assert.equal(res.ok, false);
  assert.ok(res.blockers.some((b) => b.code === "CLEAN_TOO_FEW"));
});

test("gate2 blocks CLEAN_RATIO_TOO_LOW when clean/rawTotal < 0.20", () => {
  const res = gate2({
    rawTotal: 1000,
    clean: 100,
    completedClean: 80,
    cleanByQuarter: { Q3: 50, Q4: 50 },
  });
  assert.equal(res.ok, false);
  assert.ok(res.blockers.some((b) => b.code === "CLEAN_RATIO_TOO_LOW"));
});

test("gate2 blocks NO_COMPLETED when completedClean = 0", () => {
  const res = gate2({
    rawTotal: 200,
    clean: 180,
    completedClean: 0,
    cleanByQuarter: { Q3: 90, Q4: 90 },
  });
  assert.equal(res.ok, false);
  assert.ok(res.blockers.some((b) => b.code === "NO_COMPLETED"));
});

test("gate2 returns ok=true with CLEAN_RATIO_LOW warning at ratio 0.5", () => {
  const res = gate2({
    rawTotal: 1000,
    clean: 500,
    completedClean: 400,
    cleanByQuarter: { Q3: 200, Q4: 200 },
  });
  assert.equal(res.ok, true);
  assert.equal(res.blockers.length, 0);
  assert.ok(res.warnings.some((w) => w.code === "CLEAN_RATIO_LOW"));
});

test("gate2 returns ok=true with INSUFFICIENT_Q3_Q4 warning when Q3 or Q4 < 100", () => {
  const res = gate2({
    rawTotal: 500,
    clean: 450,
    completedClean: 400,
    cleanByQuarter: { Q3: 80, Q4: 150 },
  });
  assert.equal(res.ok, true);
  assert.equal(res.blockers.length, 0);
  const warning = res.warnings.find((w) => w.code === "INSUFFICIENT_Q3_Q4");
  assert.ok(warning);
  assert.ok(warning.message.includes("không đủ dữ liệu để so sánh Q3 và Q4"));
});

test("gate2 passes with 0 blockers and 0 warnings on De_03 real metrics", () => {
  const res = gate2({
    rawTotal: 48480,
    clean: 45120,
    completedClean: 39880,
    cleanByQuarter: { Q3: 11470, Q4: 11233 },
  });
  assert.equal(res.ok, true);
  assert.equal(res.blockers.length, 0);
  assert.equal(res.warnings.length, 0);
});

test("gate2 handles rawTotal = 0 without division by zero", () => {
  const res = gate2({
    rawTotal: 0,
    clean: 0,
    completedClean: 0,
    cleanByQuarter: { Q3: 0, Q4: 0 },
  });
  assert.equal(res.ok, false);
  assert.equal(res.blockers.length, 1);
  assert.equal(res.blockers[0].code, "CLEAN_TOO_FEW");
});

test("buildQualityReport throws RECONCILIATION_FAILED when counts are unbalanced", async () => {
  const pipeline = await runPipeline();
  assert.equal(pipeline.ok, true);
  if (!pipeline.ok) return;

  const badPrep = {
    ...pipeline.prep,
    reconciliation: {
      ...pipeline.prep.reconciliation,
      clean: pipeline.prep.reconciliation.clean + 1,
    },
  };

  assert.throws(
    () =>
      buildQualityReport(
        pipeline.rawTexts.sources,
        badPrep,
        pipeline.enriched,
        pipeline.durationMs
      ),
    /RECONCILIATION_FAILED/
  );
});

test("buildQualityReport matches exact expected De_03 metrics", async () => {
  const pipeline = await runPipeline();
  assert.equal(pipeline.ok, true);
  if (!pipeline.ok) return;

  const report = buildQualityReport(
    pipeline.rawTexts.sources,
    pipeline.prep,
    pipeline.enriched,
    pipeline.durationMs
  );

  assert.deepEqual(report.reconciliation, {
    rawBySource: {
      "source_A.csv": 24000,
      "source_B.csv": 24480,
    },
    rawTotal: 48480,
    clean: 45120,
    quarantine: 2880,
    duplicates: 480,
    balanced: true,
    cleanRatio: 0.9307,
  });

  assert.deepEqual(report.byFile, {
    "source_A.csv": { clean: 22560, quarantine: 1440, duplicates: 0 },
    "source_B.csv": { clean: 22560, quarantine: 1440, duplicates: 480 },
  });

  assert.deepEqual(report.quarantineByReason, {
    FK_product_id: 480,
    NOT_NUMERIC_unit_price: 480,
    BAD_discount_rate: 480,
    BAD_quantity: 480,
    BAD_DATE: 480,
    MISSING_branch_id: 480,
  });

  assert.deepEqual(report.quarantineByReasonAndFile, {
    "source_A.csv": {
      FK_product_id: 480,
      NOT_NUMERIC_unit_price: 480,
      BAD_discount_rate: 480,
    },
    "source_B.csv": {
      BAD_quantity: 480,
      BAD_DATE: 480,
      MISSING_branch_id: 480,
    },
  });

  assert.deepEqual(report.before.blankRequiredCells, {
    "source_B.csv": { branch_id: 480 },
  });

  assert.deepEqual(report.before.normalization["source_A.csv"], {
    dateNotIso: 0,
    numericWithComma: {
      quantity: 0,
      unit_price: 480,
      unit_cost: 0,
      discount_rate: 0,
      lead_days: 0,
    },
    codeWhitespace: {
      record_id: 0,
      branch_id: 480,
      product_id: 0,
      dealer_id: 0,
      channel: 0,
      status: 0,
    },
    codeNotUppercase: {
      record_id: 0,
      branch_id: 480,
      product_id: 0,
      dealer_id: 0,
      channel: 0,
      status: 0,
    },
  });

  assert.deepEqual(report.before.normalization["source_B.csv"], {
    dateNotIso: 480,
    numericWithComma: {
      quantity: 0,
      unit_price: 0,
      unit_cost: 0,
      discount_rate: 0,
      lead_days: 0,
    },
    codeWhitespace: {
      record_id: 0,
      branch_id: 0,
      product_id: 0,
      dealer_id: 0,
      channel: 0,
      status: 0,
    },
    codeNotUppercase: {
      record_id: 0,
      branch_id: 0,
      product_id: 0,
      dealer_id: 0,
      channel: 0,
      status: 480,
    },
  });

  assert.deepEqual(report.after, {
    cleanRows: 45120,
    statusCounts: {
      COMPLETED: 39880,
      RETURNED: 2209,
      CANCELLED: 3031,
    },
    cleanRowsByMonth: {
      "2025-01": 3728,
      "2025-02": 3487,
      "2025-03": 3897,
      "2025-04": 3782,
      "2025-05": 3795,
      "2025-06": 3728,
      "2025-07": 3788,
      "2025-08": 3892,
      "2025-09": 3790,
      "2025-10": 3784,
      "2025-11": 3593,
      "2025-12": 3856,
    },
    cleanRowsByQuarter: {
      Q1: 11112,
      Q2: 11305,
      Q3: 11470,
      Q4: 11233,
    },
    completedRows: 39880,
  });

  assert.equal(report.gate2.ok, true);
  assert.equal(report.gate2.blockers.length, 0);
  assert.equal(report.gate2.warnings.length, 0);
});

test("POST /api/quality returns 200 with report on de03 and 400 on invalid dataset", async () => {
  const res = await POST(
    new Request("http://localhost/api/quality", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ dataset: "de03" }),
    })
  );
  assert.equal(res.status, 200);
  const report = (await res.json()) as QualityReport;
  assert.equal(report.reconciliation.rawTotal, 48480);
  assert.equal(report.reconciliation.clean, 45120);
  assert.equal(report.reconciliation.quarantine, 2880);
  assert.equal(report.reconciliation.duplicates, 480);
  assert.equal(report.gate2.ok, true);
  assert.equal(typeof report.durationMs, "number");

  const badRes = await POST(
    new Request("http://localhost/api/quality", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ dataset: "invalid" }),
    })
  );
  assert.equal(badRes.status, 400);
});
