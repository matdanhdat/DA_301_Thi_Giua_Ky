import {
  BLUE,
  columnChart,
  LIGHT,
  lineChart,
  NAVY,
  stackedBarChart,
  waterfallChart,
} from "../lib/report/svg";
import { fmtNum, fmtPct } from "../lib/ui/format";
import type {
  AttributionResult,
  DecomposeResult,
  MonthlyRevenueItem,
} from "../lib/ui/types";

export const CHART_SOURCE_NOTE =
  "Nguồn: kết quả Agent, cùng số liệu bảng bên dưới";

export function fmtBillions(v: number): string {
  return fmtNum(v / 1e9, 2);
}

function safeSvg(build: () => string): string | null {
  try {
    return build();
  } catch (err) {
    if (
      err instanceof Error &&
      (err.message.startsWith("NO_DATA") ||
        err.message.startsWith("INVALID_SVG_VALUE") ||
        err.message.startsWith("WATERFALL_MISMATCH"))
    ) {
      return null;
    }
    throw err;
  }
}

/**
 * C1: Grouped vertical column chart comparing Q3 vs Q4 total revenue (billion VND).
 */
export function buildKpiRevenueQ3Q4Chart(
  q3Revenue: number | null | undefined,
  q4Revenue: number | null | undefined
): string | null {
  if (
    typeof q3Revenue !== "number" ||
    typeof q4Revenue !== "number" ||
    !Number.isFinite(q3Revenue) ||
    !Number.isFinite(q4Revenue)
  ) {
    return null;
  }

  return safeSvg(() =>
    columnChart({
      title: "So sánh tổng doanh thu ghi nhận Q3 và Q4 năm 2025",
      desc: "Biểu đồ cột tổng doanh thu Q3 và Q4 tính bằng tỷ VNĐ",
      categories: ["Doanh thu ghi nhận"],
      series: [
        { name: "Q3 2025", color: BLUE, values: [q3Revenue] },
        { name: "Q4 2025", color: LIGHT, values: [q4Revenue] },
      ],
      valueLabel: fmtBillions,
      axisLabel: "Doanh thu (tỷ VNĐ)",
    })
  );
}

/**
 * C5 / C6: Waterfall bridge chart from Q3 total revenue to Q4 total revenue by dimension.
 */
export function buildWaterfallDecomposeChart(
  decomp: DecomposeResult | null | undefined,
  dimensionLabel: string
): string | null {
  if (!decomp || !decomp.comparable || decomp.groups.length === 0) {
    return null;
  }
  if (
    !Number.isFinite(decomp.totalQ3) ||
    !Number.isFinite(decomp.totalQ4) ||
    decomp.groups.some((g) => !Number.isFinite(g.delta))
  ) {
    return null;
  }

  return safeSvg(() =>
    waterfallChart({
      title: `Thác nước chênh lệch doanh thu Q3 → Q4 theo ${dimensionLabel}`,
      desc: `Biểu đồ thác nước từ Q3 sang Q4 cộng dồn đóng góp của từng ${dimensionLabel.toLowerCase()}`,
      startLabel: "Q3 2025",
      startValue: decomp.totalQ3,
      steps: decomp.groups.map((g) => ({
        label: g.group,
        value: g.delta,
      })),
      endLabel: "Q4 2025",
      endValue: decomp.totalQ4,
      valueLabel: fmtBillions,
      axisLabel: "Doanh thu và chênh lệch (tỷ VNĐ)",
    })
  );
}

/**
 * C4: Stacked bar chart showing Q3 vs Q4 revenue composition across sales channels.
 */
export function buildChannelShareStackedChart(
  chDecomp: DecomposeResult | null | undefined
): string | null {
  if (!chDecomp || !chDecomp.comparable || chDecomp.groups.length === 0) {
    return null;
  }

  const chSorted = [...chDecomp.groups].sort((a, b) =>
    a.group.localeCompare(b.group)
  );
  if (
    chSorted.some(
      (g) => !Number.isFinite(g.q3Revenue) || !Number.isFinite(g.q4Revenue)
    )
  ) {
    return null;
  }

  const segColors = [NAVY, BLUE, LIGHT, "#2563EB"];

  return safeSvg(() =>
    stackedBarChart({
      title: "Cơ cấu doanh thu theo kênh Q3 và Q4",
      desc: "Biểu đồ cột chồng doanh thu theo từng kênh giữa Q3 và Q4",
      categories: ["Q3 2025", "Q4 2025"],
      segments: chSorted.map((g, idx) => ({
        name: g.group,
        color: segColors[idx % segColors.length],
        values: [g.q3Revenue, g.q4Revenue],
      })),
      valueLabel: fmtBillions,
      axisLabel: "Doanh thu (tỷ VNĐ)",
    })
  );
}

/**
 * C10: Grouped column chart comparing Q3 vs Q4 return rates by category.
 */
export function buildCategoryReturnRateChart(
  attr: AttributionResult | null | undefined
): string | null {
  if (!attr || !attr.comparable || attr.groups.length === 0) {
    return null;
  }

  const validGroups = attr.groups.filter(
    (g) =>
      typeof g.r3 === "number" &&
      Number.isFinite(g.r3) &&
      typeof g.r4 === "number" &&
      Number.isFinite(g.r4)
  );
  if (validGroups.length === 0) {
    return null;
  }

  return safeSvg(() =>
    columnChart({
      title: "Tỷ lệ trả lại theo ngành hàng Q3 và Q4",
      desc: "So sánh tỷ lệ trả lại giữa Q3 và Q4 theo từng ngành hàng",
      categories: validGroups.map((g) => g.group),
      series: [
        {
          name: "Q3 2025",
          color: BLUE,
          values: validGroups.map((g) => g.r3),
        },
        {
          name: "Q4 2025",
          color: LIGHT,
          values: validGroups.map((g) => g.r4),
        },
      ],
      valueLabel: fmtPct,
      axisLabel: "Tỷ lệ trả lại (%)",
    })
  );
}

/**
 * C2: 12-month revenue line chart across 2025.
 */
export function buildMonthlyRevenueLineChart(
  monthlyRevenue: readonly MonthlyRevenueItem[] | null | undefined
): string | null {
  if (!monthlyRevenue || monthlyRevenue.length === 0) {
    return null;
  }

  const hasValidPoint = monthlyRevenue.some(
    (m) => typeof m.revenue === "number" && Number.isFinite(m.revenue)
  );
  if (!hasValidPoint) {
    return null;
  }

  return safeSvg(() =>
    lineChart({
      title: "Doanh thu COMPLETED theo 12 tháng năm 2025",
      desc: "Diễn biến doanh thu theo từng tháng năm 2025 tính bằng tỷ VNĐ",
      labels: monthlyRevenue.map((m) => m.month),
      values: monthlyRevenue.map((m) =>
        Number.isFinite(m.revenue) ? m.revenue : null
      ),
      valueLabel: fmtBillions,
      axisLabel: "Doanh thu (tỷ VNĐ)",
    })
  );
}
