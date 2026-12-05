import { fmtInt, fmtPct } from "../format_vi";
import { FORBIDDEN_CAUSAL_PHRASES } from "../insights";
import type { ReportBundleSuccess } from "./bundle";

export interface ReportCheckItem {
  id: string;
  name: string;
  passed: boolean;
  detail: string;
}

export class ReportSelfCheckError extends Error {
  readonly checks: ReportCheckItem[];

  constructor(checks: ReportCheckItem[]) {
    const failed = checks
      .filter((c) => !c.passed)
      .map((c) => `${c.id}: ${c.detail}`)
      .join(" | ");
    super(`REPORT_SELF_CHECK_FAILED: ${failed}`);
    this.name = "ReportSelfCheckError";
    this.checks = checks;
  }
}

const FORBIDDEN_TECH_WORDS = [
  "undefined",
  "NaN",
  "Infinity",
  "null",
] as const;

const EXTERNAL_URL_REGEX =
  /https?:\/\/|\/\/[A-Za-z0-9.-]+\.[A-Za-z]{2,}/i;

function scanForbiddenInTexts(texts: string[]): string[] {
  const issues: string[] = [];
  for (const t of texts) {
    const lower = t.toLowerCase();
    for (const phrase of FORBIDDEN_CAUSAL_PHRASES) {
      if (lower.includes(phrase.toLowerCase())) {
        issues.push(`Cụm nhân quả "${phrase}"`);
      }
    }
    for (const tok of FORBIDDEN_TECH_WORDS) {
      if (t.includes(tok)) {
        issues.push(`Chuỗi kỹ thuật "${tok}"`);
      }
    }
  }
  return issues;
}

function stripTagsAndStyle(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ");
}

/**
 * Run self-consistency checks R1..R8 across Agent outputs, Insights/Actions,
 * and (when provided) the final rendered HTML string.
 * Throws ReportSelfCheckError (code REPORT_SELF_CHECK_FAILED) if any check fails.
 */
export function buildReportChecks(
  bundle: ReportBundleSuccess,
  renderedHtml?: string
): ReportCheckItem[] {
  const checks: ReportCheckItem[] = [];
  const { edaOutput, kpiOutput, diagnosisOutput, drivers, comparable } = bundle;
  const kpis = kpiOutput.kpis;

  // R1: tổng 12 tháng của eda.monthlyRevenue === kpis.year2025.revenue
  const sumMonthly = edaOutput.monthlyRevenue.reduce(
    (acc, m) => acc + m.revenue,
    0
  );
  const r1Passed =
    edaOutput.monthlyRevenue.length === 12 &&
    sumMonthly === kpis.year2025.revenue;
  checks.push({
    id: "R1",
    name: "Tổng 12 tháng EDA khớp doanh thu cả năm 2025",
    passed: r1Passed,
    detail: `sum(monthlyRevenue)=${fmtInt(sumMonthly)}, kpis.year2025.revenue=${fmtInt(kpis.year2025.revenue)}`,
  });

  // R2: tổng count histogram === eda.summary.n
  const sumHist = edaOutput.histogram.reduce((acc, b) => acc + b.count, 0);
  const r2Passed = sumHist === edaOutput.summary.n;
  checks.push({
    id: "R2",
    name: "Tổng số đếm histogram khớp n (COMPLETED)",
    passed: r2Passed,
    detail: `sum(histogram.count)=${fmtInt(sumHist)}, eda.summary.n=${fmtInt(edaOutput.summary.n)}`,
  });

  // R3, R4, R5 depend on Q3 vs Q4 comparability
  if (!comparable) {
    const naDetail = "không áp dụng: không đủ dữ liệu so sánh Q3 và Q4";
    checks.push({
      id: "R3",
      name: "Doanh thu Q3 và Q4 giữa KPI và nhân tố khớp nhau",
      passed: true,
      detail: naDetail,
    });
    checks.push({
      id: "R4",
      name: "Tổng chênh lệch 4 chiều phân rã khớp chênh lệch tổng",
      passed: true,
      detail: naDetail,
    });
    checks.push({
      id: "R5",
      name: "Tổng mẫu số trả lại theo ngành hàng khớp Q3 và Q4 KPI",
      passed: true,
      detail: naDetail,
    });
  } else {
    // R3
    const r3Passed =
      kpis.q3.revenue === drivers.totals.q3.revenue &&
      kpis.q4.revenue === drivers.totals.q4.revenue;
    checks.push({
      id: "R3",
      name: "Doanh thu Q3 và Q4 giữa KPI và nhân tố khớp nhau",
      passed: r3Passed,
      detail: `Q3 KPI=${fmtInt(kpis.q3.revenue)} / Drivers=${fmtInt(drivers.totals.q3.revenue)}; Q4 KPI=${fmtInt(kpis.q4.revenue)} / Drivers=${fmtInt(drivers.totals.q4.revenue)}`,
    });

    // R4
    const expectedTotalDelta = kpis.q4.revenue - kpis.q3.revenue;
    const dims = ["region", "channel", "category", "segment"] as const;
    const mismatchedDims: string[] = [];
    for (const dim of dims) {
      const decomp = diagnosisOutput.decomposition[dim];
      const sumDelta = decomp.groups.reduce((acc, g) => acc + g.delta, 0);
      if (sumDelta !== decomp.totalDelta || decomp.totalDelta !== expectedTotalDelta) {
        mismatchedDims.push(
          `${dim}(sum=${sumDelta}, totalDelta=${decomp.totalDelta}, expected=${expectedTotalDelta})`
        );
      }
    }
    const r4Passed = mismatchedDims.length === 0;
    checks.push({
      id: "R4",
      name: "Tổng chênh lệch 4 chiều phân rã khớp chênh lệch tổng",
      passed: r4Passed,
      detail: r4Passed
        ? `Cả 4 chiều đều khớp tổng chênh lệch ${fmtInt(expectedTotalDelta)} VNĐ`
        : `Lệch tại: ${mismatchedDims.join("; ")}`,
    });

    // R5
    const catReturnQ3 = diagnosisOutput.returnRates.category.groups.reduce(
      (acc, g) => acc + g.q3.completed + g.q3.returned,
      0
    );
    const catReturnQ4 = diagnosisOutput.returnRates.category.groups.reduce(
      (acc, g) => acc + g.q4.completed + g.q4.returned,
      0
    );
    const kpiDenQ3 = kpis.q3.completed + kpis.q3.returned;
    const kpiDenQ4 = kpis.q4.completed + kpis.q4.returned;
    const r5Passed = catReturnQ3 === kpiDenQ3 && catReturnQ4 === kpiDenQ4;
    checks.push({
      id: "R5",
      name: "Tổng mẫu số trả lại theo ngành hàng khớp Q3 và Q4 KPI",
      passed: r5Passed,
      detail: `Q3=${fmtInt(catReturnQ3)}/${fmtInt(kpiDenQ3)}; Q4=${fmtInt(catReturnQ4)}/${fmtInt(kpiDenQ4)}`,
    });
  }

  // R6: số lượng insight/action và quét cụm nhân quả / chuỗi kỹ thuật cấm
  const expectedCountOk = comparable
    ? bundle.insights.length === 3 &&
      bundle.actions.length === 2 &&
      bundle.insights.map((i) => i.id).join(",") === "I1,I2,I3" &&
      bundle.actions.map((a) => a.id).join(",") === "A1,A2"
    : bundle.insights.length === 1 &&
      bundle.insights[0].id === "I0" &&
      bundle.actions.length === 0;

  const allTextToScan: string[] = [bundle.executiveSummary];
  for (const ins of bundle.insights) {
    allTextToScan.push(
      ins.category,
      ins.headline,
      ins.finding,
      ins.businessMeaning,
      ins.limitation,
      ...ins.evidence,
      ...ins.nextChecks
    );
  }
  for (const act of bundle.actions) {
    allTextToScan.push(
      act.title,
      act.owner,
      act.audience,
      act.limitation,
      ...act.how,
      ...act.kpi
    );
  }
  const textIssues = scanForbiddenInTexts(allTextToScan);
  const r6Passed = expectedCountOk && textIssues.length === 0;
  checks.push({
    id: "R6",
    name: "Đủ số insight/hành động và sạch cụm nhân quả / chuỗi cấm",
    passed: r6Passed,
    detail: r6Passed
      ? `${bundle.insights.length} insight, ${bundle.actions.length} hành động, không có chuỗi vi phạm`
      : `countOk=${expectedCountOk}; issues=${textIssues.join(", ") || "sai cấu trúc số lượng"}`,
  });

  // R7 & R8: Post-render HTML safety & KPI value reconciliation
  if (typeof renderedHtml === "string") {
    const htmlIssues: string[] = [];
    if (EXTERNAL_URL_REGEX.test(renderedHtml)) {
      htmlIssues.push("chứa liên kết ngoài (http/https///domain)");
    }
    if (/<script/i.test(renderedHtml)) {
      htmlIssues.push('chứa "<script"');
    }
    if (renderedHtml.includes("{{") || renderedHtml.includes("}}")) {
      htmlIssues.push('chứa "{{" hoặc "}}"');
    }
    const visibleText = stripTagsAndStyle(renderedHtml);
    for (const tok of FORBIDDEN_TECH_WORDS) {
      if (visibleText.includes(tok)) {
        htmlIssues.push(`chữ hiển thị chứa "${tok}"`);
      }
    }
    const r7Passed = htmlIssues.length === 0;
    checks.push({
      id: "R7",
      name: "HTML độc lập, không script/liên kết ngoài/chữ kỹ thuật cấm",
      passed: r7Passed,
      detail: r7Passed
        ? "HTML an toàn: không script, không liên kết ngoài, không mẫu ngoặc nhọn hay chữ cấm"
        : htmlIssues.join("; "),
    });

    const missingKpiTokens: string[] = [];
    const requiredTokens = [
      fmtInt(kpis.q3.revenue),
      fmtInt(kpis.q4.revenue),
      fmtInt(kpis.year2025.revenue),
      fmtInt(kpis.year2025.grossProfit),
    ];
    if (comparable) {
      requiredTokens.push(
        fmtInt(kpis.q3.grossProfit),
        fmtInt(kpis.q4.grossProfit)
      );
      if (kpis.q3.aov !== null) requiredTokens.push(fmtInt(kpis.q3.aov));
      if (kpis.q4.aov !== null) requiredTokens.push(fmtInt(kpis.q4.aov));
      for (const ratio of [
        kpis.q3.grossMargin,
        kpis.q4.grossMargin,
        kpis.q3.targetAttainment,
        kpis.q4.targetAttainment,
        kpis.year2025.targetAttainment,
        kpis.q3.returnRate,
        kpis.q4.returnRate,
      ]) {
        if (ratio !== null) {
          requiredTokens.push(fmtPct(ratio));
        }
      }
    }
    for (const tok of requiredTokens) {
      if (!renderedHtml.includes(tok)) {
        missingKpiTokens.push(tok);
      }
    }
    const r8Passed = missingKpiTokens.length === 0;
    checks.push({
      id: "R8",
      name: "Số liệu tiền và tỷ lệ trên HTML khớp 100% kết quả KPI Agent",
      passed: r8Passed,
      detail: r8Passed
        ? `Khớp đủ ${requiredTokens.length} mốc số liệu tiền/tỷ lệ KPI của Agent trong HTML`
        : `Thiếu chuỗi KPI: ${missingKpiTokens.join(", ")}`,
    });
  } else {
    checks.push({
      id: "R7",
      name: "HTML độc lập, không script/liên kết ngoài/chữ kỹ thuật cấm",
      passed: true,
      detail: "Chờ kiểm tra ngay sau khi kết xuất HTML",
    });
    checks.push({
      id: "R8",
      name: "Số liệu tiền và tỷ lệ trên HTML khớp 100% kết quả KPI Agent",
      passed: true,
      detail: "Chờ kiểm tra ngay sau khi kết xuất HTML",
    });
  }

  if (checks.some((c) => !c.passed)) {
    throw new ReportSelfCheckError(checks);
  }

  return checks;
}
