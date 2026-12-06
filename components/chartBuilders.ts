import {
  BLUE,
  columnChart,
  escapeHtml,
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

/**
 * Custom self-drawn SVG Donut chart: Q4 revenue composition by channel with center total and exact table percentages.
 */
export function buildChannelQ4DonutChart(
  chDecomp: DecomposeResult | null | undefined
): string | null {
  if (
    !chDecomp ||
    !chDecomp.comparable ||
    chDecomp.groups.length === 0 ||
    !Number.isFinite(chDecomp.totalQ4) ||
    chDecomp.totalQ4 <= 0
  ) {
    return null;
  }

  const chSorted = [...chDecomp.groups].sort((a, b) =>
    a.group.localeCompare(b.group)
  );
  if (
    chSorted.some(
      (g) => !Number.isFinite(g.q4Revenue) || g.q4Revenue < 0
    )
  ) {
    return null;
  }

  const totalQ4 = chDecomp.totalQ4;
  const colors = [NAVY, BLUE, LIGHT, "#2563EB"];
  const cx = 148;
  const cy = 130;
  const outerR = 88;
  const innerR = 52;

  const slices = chSorted.map((g, idx) => ({
    name: g.group,
    value: g.q4Revenue,
    share: g.q4Revenue / totalQ4,
    color: colors[idx % colors.length],
  }));

  const parts: string[] = [];
  let angle = -Math.PI / 2;

  for (const sl of slices) {
    if (sl.share <= 0) continue;
    const sweep = sl.share * Math.PI * 2;
    if (sweep >= Math.PI * 2 - 1e-5) {
      parts.push(
        `<circle cx="${cx}" cy="${cy}" r="${((outerR + innerR) / 2).toFixed(1)}" fill="none" stroke="${escapeHtml(sl.color)}" stroke-width="${outerR - innerR}"/>`
      );
    } else {
      const endAngle = angle + sweep;
      const largeArc = sweep > Math.PI ? 1 : 0;
      const x1Out = cx + outerR * Math.cos(angle);
      const y1Out = cy + outerR * Math.sin(angle);
      const x2Out = cx + outerR * Math.cos(endAngle);
      const y2Out = cy + outerR * Math.sin(endAngle);
      const x2In = cx + innerR * Math.cos(endAngle);
      const y2In = cy + innerR * Math.sin(endAngle);
      const x1In = cx + innerR * Math.cos(angle);
      const y1In = cy + innerR * Math.sin(angle);
      const d = [
        `M ${x1Out.toFixed(2)} ${y1Out.toFixed(2)}`,
        `A ${outerR} ${outerR} 0 ${largeArc} 1 ${x2Out.toFixed(2)} ${y2Out.toFixed(2)}`,
        `L ${x2In.toFixed(2)} ${y2In.toFixed(2)}`,
        `A ${innerR} ${innerR} 0 ${largeArc} 0 ${x1In.toFixed(2)} ${y1In.toFixed(2)}`,
        "Z",
      ].join(" ");
      parts.push(
        `<path d="${d}" fill="${escapeHtml(sl.color)}" stroke="#FFFFFF" stroke-width="2"/>`
      );
      angle = endAngle;
    }
  }

  parts.push(
    `<text x="${cx}" y="${cy - 8}" text-anchor="middle" font-size="12" font-weight="600" fill="#475569" font-family="inherit">Tổng Q4 2025</text>`
  );
  parts.push(
    `<text x="${cx}" y="${cy + 16}" text-anchor="middle" font-size="19" font-weight="800" fill="${NAVY}" font-family="inherit">${escapeHtml(fmtBillions(totalQ4))} tỷ</text>`
  );

  const legendStartX = 276;
  const rowStep = 48;
  const legendStartY = Math.max(44, cy - ((slices.length - 1) * rowStep) / 2 - 4);
  for (let i = 0; i < slices.length; i++) {
    const sl = slices[i];
    const ry = legendStartY + i * rowStep;
    parts.push(
      `<rect x="${legendStartX}" y="${ry - 10}" width="14" height="14" rx="3" fill="${escapeHtml(sl.color)}"/>`
    );
    parts.push(
      `<text x="${legendStartX + 24}" y="${ry + 2}" font-size="14" font-weight="700" fill="${NAVY}" font-family="inherit">${escapeHtml(sl.name)}</text>`
    );
    parts.push(
      `<text x="${legendStartX + 24}" y="${ry + 21}" font-size="13" font-weight="600" fill="#475569" font-family="inherit">${escapeHtml(fmtPct(sl.share))} · ${escapeHtml(fmtBillions(sl.value))} tỷ VNĐ</text>`
    );
  }

  const titleId = "svg-donut-q4-channel-t";
  const descId = "svg-donut-q4-channel-d";
  return [
    `<svg viewBox="0 0 580 260" role="img" aria-labelledby="${titleId} ${descId}" font-family="inherit" style="width:100%;height:auto;display:block;font-family:inherit">`,
    `<title id="${titleId}">Cơ cấu doanh thu Q4 theo kênh</title>`,
    `<desc id="${descId}">Biểu đồ vành khuyên tỷ trọng doanh thu Q4 năm 2025 theo từng kênh bán hàng</desc>`,
    parts.join(""),
    "</svg>",
  ].join("");
}
