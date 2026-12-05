import assert from "node:assert/strict";
import test from "node:test";
import { buildRuleExecutiveSummary } from "../lib/ai/ai_insight";
import { buildFactSheet, collectAllowedNumbers } from "../lib/ai/fact_sheet";
import {
  type AiRewritePayload,
  extractNumberTokens,
  validateAiOutput,
} from "../lib/ai/validate";
import { type InsightReport, runInsights } from "../lib/insights_run";

let cachedBuiltin: InsightReport | null = null;
async function getBuiltinReport(): Promise<InsightReport> {
  if (cachedBuiltin) return cachedBuiltin;
  const res = await runInsights({ source: "builtin" });
  assert.equal(res.ok, true);
  if (!res.ok) throw new Error("Expected builtin runInsights to succeed");
  cachedBuiltin = res;
  return cachedBuiltin;
}

function makeAiPayloadFromRule(report: InsightReport): AiRewritePayload {
  return {
    insights: report.insights.map((i) => ({
      id: i.id,
      headline: i.headline,
      finding: i.finding,
      businessMeaning: i.businessMeaning,
    })),
    actions: report.actions.map((a) => ({
      id: a.id,
      title: a.title,
    })),
    executiveSummary: buildRuleExecutiveSummary(report),
  };
}

test("(1) extractNumberTokens handles Vietnamese formats, signs, percentages, trailing punctuation, and skips Q3/P75/I1", () => {
  assert.deepEqual(extractNumberTokens("1.202.124.009"), ["1.202.124.009"]);
  assert.deepEqual(extractNumberTokens("-14,16%"), ["14,16"]);
  assert.deepEqual(extractNumberTokens("+8,92 điểm phần trăm"), ["8,92"]);
  assert.deepEqual(extractNumberTokens("p = 0,3859."), ["0,3859"]);
  assert.deepEqual(extractNumberTokens("Spearman -0,0063."), ["0,0063"]);
  assert.deepEqual(extractNumberTokens("Q3 sang Q4"), []);
  assert.deepEqual(extractNumberTokens("P75"), []);
  assert.deepEqual(extractNumberTokens("I1"), []);
  assert.deepEqual(extractNumberTokens("15-30"), ["15", "30"]);
});

test("(2) validateAiOutput passes when fed exact rule-based builtin report (B3)", async () => {
  const report = await getBuiltinReport();
  const factSheet = buildFactSheet(report);
  const ruleAsAi = makeAiPayloadFromRule(report);

  const res = validateAiOutput(ruleAsAi, factSheet, report);
  assert.equal(res.passed, true, `Expected rule self-check to pass, got: ${res.errors.join(" | ")}`);
  assert.deepEqual(res.errors, []);
});

test("(3) inventing a number not present in factSheet fails with SO_BIA", async () => {
  const report = await getBuiltinReport();
  const factSheet = buildFactSheet(report);
  const bad = makeAiPayloadFromRule(report);
  bad.insights[0].headline = bad.insights[0].headline.replace("14,16%", "99,99%");

  const res = validateAiOutput(bad, factSheet, report);
  assert.equal(res.passed, false);
  assert.ok(res.errors.some((e) => e.includes("SO_BIA") && e.includes("99,99")));
});

test("(4) dropping uppercase identifier DIRECT from I2 headline fails with MAT_NEO", async () => {
  const report = await getBuiltinReport();
  const factSheet = buildFactSheet(report);
  const bad = makeAiPayloadFromRule(report);
  bad.insights[1].headline = bad.insights[1].headline.replace("DIRECT", "trực tiếp");

  const res = validateAiOutput(bad, factSheet, report);
  assert.equal(res.passed, false);
  assert.ok(res.errors.some((e) => e.includes("MAT_NEO: DIRECT trong I2.headline")));
});

test("(5) inserting forbidden causal phrases ('gây ra', 'làm giảm') fails with causal error", async () => {
  const report = await getBuiltinReport();
  const factSheet = buildFactSheet(report);

  const bad1 = makeAiPayloadFromRule(report);
  bad1.insights[0].businessMeaning += " Điều này gây ra biến động lớn.";
  const res1 = validateAiOutput(bad1, factSheet, report);
  assert.equal(res1.passed, false);
  assert.ok(res1.errors.some((e) => e.includes("NHAN_QUA") && e.includes("gây ra")));

  const bad2 = makeAiPayloadFromRule(report);
  bad2.insights[1].businessMeaning += " Chiết khấu làm giảm biên lợi nhuận.";
  const res2 = validateAiOutput(bad2, factSheet, report);
  assert.equal(res2.passed, false);
  assert.ok(res2.errors.some((e) => e.includes("NHAN_QUA") && e.includes("làm giảm")));
});

test("(6) I3 claiming 'có ý nghĩa thống kê' when rule says 'chưa đạt ý nghĩa thống kê' fails", async () => {
  const report = await getBuiltinReport();
  const factSheet = buildFactSheet(report);
  const bad = makeAiPayloadFromRule(report);
  bad.insights[2].headline =
    "Tỷ lệ trả lại (5,04% → 5,30%) có ý nghĩa thống kê rõ rệt";
  bad.insights[2].finding = bad.insights[2].finding.replace(
    "chưa đạt ý nghĩa thống kê ở mức 5%",
    "đã đạt mức kiểm định"
  );

  const res = validateAiOutput(bad, factSheet, report);
  assert.equal(res.passed, false);
  assert.ok(res.errors.some((e) => e.includes("I3.finding")));
  assert.ok(res.errors.some((e) => e.includes("I3.headline")));
});

test("(7) I1 headline flipping direction from 'giảm' to 'tăng' fails", async () => {
  const report = await getBuiltinReport();
  const factSheet = buildFactSheet(report);
  const bad = makeAiPayloadFromRule(report);
  bad.insights[0].headline =
    "Doanh thu Q4 tăng 14,16% so với Q3 tại FRESH_MILK và DIRECT";

  const res = validateAiOutput(bad, factSheet, report);
  assert.equal(res.passed, false);
  assert.ok(res.errors.some((e) => e.includes("SAI_HUONG")));
});

test("(8) schema structure, missing/misordered IDs, empty fields, max lengths, and extra fields", async () => {
  const report = await getBuiltinReport();
  const factSheet = buildFactSheet(report);

  // Extra field allowed
  const withExtra = { ...makeAiPayloadFromRule(report), extraField: 123 };
  assert.equal(validateAiOutput(withExtra, factSheet, report).passed, true);

  // Misordered IDs
  const swapped = makeAiPayloadFromRule(report);
  [swapped.insights[0], swapped.insights[1]] = [
    swapped.insights[1],
    swapped.insights[0],
  ];
  const rSwapped = validateAiOutput(swapped, factSheet, report);
  assert.equal(rSwapped.passed, false);
  assert.ok(rSwapped.errors.some((e) => e.includes("CAU_TRUC")));

  // Missing action + empty headline + oversized summary
  const broken = makeAiPayloadFromRule(report);
  broken.actions.pop();
  broken.insights[0].headline = "   ";
  broken.executiveSummary = "a".repeat(801);
  const rBroken = validateAiOutput(broken, factSheet, report);
  assert.equal(rBroken.passed, false);
  assert.ok(rBroken.errors.filter((e) => e.includes("CAU_TRUC")).length >= 3);
});

test("(9) forbidden substrings 'NaN', 'undefined', 'null', markdown fences, http, and angle brackets fail", async () => {
  const report = await getBuiltinReport();
  const factSheet = buildFactSheet(report);

  for (const token of ["NaN", "undefined", "null", "```", "http://x", "<script>"]) {
    const bad = makeAiPayloadFromRule(report);
    bad.executiveSummary = `${bad.executiveSummary} ${token}`;
    const res = validateAiOutput(bad, factSheet, report);
    assert.equal(res.passed, false, `Expected failure for forbidden token: ${token}`);
    assert.ok(res.errors.some((e) => e.includes("CHUOI_CAM")));
  }
});

test("(10) builtin factSheet leaks zero transaction/dealer IDs and stays under 30.000 chars", async () => {
  const report = await getBuiltinReport();
  const factSheet = buildFactSheet(report);
  const json = JSON.stringify(factSheet);

  assert.equal(/D03-\d{4,}/.test(json), false);
  assert.equal(/\bC\d{5}\b/.test(json), false);
  assert.ok(json.length < 30_000, `FactSheet length ${json.length} >= 30000`);

  const allowed = collectAllowedNumbers(factSheet);
  assert.ok(allowed.has("1.202.124.009"));
  assert.ok(allowed.has("14,16"));
  assert.ok(allowed.has("0,3859"));
});
