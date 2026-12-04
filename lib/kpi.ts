import type { EnrichedRow } from "./enrich";
import { makeTargetKey, type TargetMap } from "./targets";

export const MONTHS_2025 = [
  "2025-01",
  "2025-02",
  "2025-03",
  "2025-04",
  "2025-05",
  "2025-06",
  "2025-07",
  "2025-08",
  "2025-09",
  "2025-10",
  "2025-11",
  "2025-12",
] as const;

export const MONTHS_Q3 = ["2025-07", "2025-08", "2025-09"] as const;
export const MONTHS_Q4 = ["2025-10", "2025-11", "2025-12"] as const;

export interface KpiSummary {
  months: string[];
  rows: number;
  completed: number;
  returned: number;
  cancelled: number;
  revenue: number;
  grossProfit: number;
  grossMargin: number | null;
  aov: number | null;
  returnRate: number | null;
  targetAttainment: number | null;
  targetRevenue: number;
  targetKeysMatched: number;
  unmatchedRevenue: number;
  naReasons: string[];
}

/**
 * Compute core KPIs and target attainment strictly over rows whose row.month
 * is in the specified months list. Aggregates revenue by (month, branch_id)
 * before joining against targets.
 */
export function computeKpis(
  rows: EnrichedRow[],
  targets: TargetMap,
  months: readonly string[]
): KpiSummary {
  const monthSet = new Set(months);

  let rowCount = 0;
  let completed = 0;
  let returned = 0;
  let cancelled = 0;
  let revenue = 0;
  let grossProfit = 0;

  const revenueByMonthBranch = new Map<string, number>();

  for (const row of rows) {
    if (!monthSet.has(row.month)) {
      continue;
    }

    rowCount++;
    if (row.status === "COMPLETED") {
      completed++;
    } else if (row.status === "RETURNED") {
      returned++;
    } else if (row.status === "CANCELLED") {
      cancelled++;
    }

    revenue += row.revenue;
    grossProfit += row.grossProfit;

    const key = makeTargetKey(row.month, row.branch_id);
    revenueByMonthBranch.set(
      key,
      (revenueByMonthBranch.get(key) ?? 0) + row.revenue
    );
  }

  let matchedRevenue = 0;
  let targetRevenue = 0;
  let targetKeysMatched = 0;
  let unmatchedRevenue = 0;

  for (const [key, keyRevenue] of revenueByMonthBranch.entries()) {
    const keyTarget = targets.get(key);
    if (keyTarget !== undefined) {
      matchedRevenue += keyRevenue;
      targetRevenue += keyTarget;
      targetKeysMatched++;
    } else {
      unmatchedRevenue += keyRevenue;
    }
  }

  const naReasons: string[] = [];

  const grossMargin = revenue === 0 ? null : grossProfit / revenue;
  if (grossMargin === null) {
    naReasons.push(
      "grossMargin: Doanh thu bằng 0 nên không tính được biên lợi nhuận gộp."
    );
  }

  const aov = completed === 0 ? null : revenue / completed;
  if (aov === null) {
    naReasons.push(
      "aov: Không có đơn COMPLETED nào (completed = 0) nên không tính được AOV."
    );
  }

  const returnDenominator = completed + returned;
  const returnRate =
    returnDenominator === 0 ? null : returned / returnDenominator;
  if (returnRate === null) {
    naReasons.push(
      "returnRate: Mẫu số (completed + returned) bằng 0 nên không tính được tỷ lệ trả lại."
    );
  }

  const targetAttainment =
    targetRevenue === 0 ? null : matchedRevenue / targetRevenue;
  if (targetAttainment === null) {
    naReasons.push(
      "targetAttainment: Tổng revenue_target khớp trong kỳ bằng 0 nên không tính được tỷ lệ đạt mục tiêu."
    );
  }

  return {
    months: [...months],
    rows: rowCount,
    completed,
    returned,
    cancelled,
    revenue,
    grossProfit,
    grossMargin,
    aov,
    returnRate,
    targetAttainment,
    targetRevenue,
    targetKeysMatched,
    unmatchedRevenue,
    naReasons,
  };
}
