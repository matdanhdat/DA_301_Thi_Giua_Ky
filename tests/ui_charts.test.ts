import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import {
  buildCategoryReturnRateChart,
  buildChannelShareStackedChart,
  buildKpiRevenueQ3Q4Chart,
  buildMonthlyRevenueLineChart,
  buildWaterfallDecomposeChart,
  CHART_SOURCE_NOTE,
  fmtBillions,
} from "../components/chartBuilders";
import {
  runAgent,
  type SkillDiagnosisOutput,
  type SkillKpiOutput,
} from "../lib/agent";
import { parseCsv } from "../lib/csv";
import type { EdaResult } from "../lib/eda";
import { fmtPct } from "../lib/format_vi";
import {
  BLUE,
  columnChart,
  LIGHT,
  lineChart,
  NAVY,
  stackedBarChart,
  waterfallChart,
} from "../lib/report/svg";
import type {
  AttributionResult,
  DecomposeResult,
  MonthlyRevenueItem,
} from "../lib/ui/types";

function assertValidChartSvg(svg: string | null, label: string): string {
  assert.ok(svg, `${label}: expected non-null SVG`);
  assert.ok(svg.startsWith("<svg "), `${label}: must start with <svg`);
  assert.ok(svg.includes('role="img"'), `${label}: must contain role="img"`);
  assert.ok(
    /<title id="[^"]+">[\s\S]+<\/title>/.test(svg),
    `${label}: must contain <title id="...">`
  );
  assert.ok(
    /<desc id="[^"]+">[\s\S]+<\/desc>/.test(svg),
    `${label}: must contain <desc id="...">`
  );
  assert.equal(
    /\b(?:undefined|NaN|null)\b|\[object Object\]/.test(svg),
    false,
    `${label}: SVG must not contain undefined/NaN/null/[object Object]`
  );
  return svg;
}

test("1. lib/report/svg.ts and lib/format_vi.ts are pure client-safe (no Node imports) and match chartBuilders output identically", () => {
  const svgSrc = fs.readFileSync(
    path.join(process.cwd(), "lib", "report", "svg.ts"),
    "utf8"
  );
  const fmtSrc = fs.readFileSync(
    path.join(process.cwd(), "lib", "format_vi.ts"),
    "utf8"
  );
  for (const forbidden of [
    '"node:',
    "'node:",
    '"fs"',
    "'fs'",
    '"crypto"',
    "'crypto'",
    '"path"',
    "'path'",
    '"os"',
    "'os'",
    '"child_process"',
    "'child_process'",
  ]) {
    assert.equal(svgSrc.includes(forbidden), false, `svg.ts must not import ${forbidden}`);
    assert.equal(fmtSrc.includes(forbidden), false, `format_vi.ts must not import ${forbidden}`);
  }

  const c1Builder = buildKpiRevenueQ3Q4Chart(8489471127, 7287347118);
  const c1Direct = columnChart({
    title: "So sánh tổng doanh thu ghi nhận Q3 và Q4 năm 2025",
    desc: "Biểu đồ cột tổng doanh thu Q3 và Q4 tính bằng tỷ VNĐ",
    categories: ["Doanh thu ghi nhận"],
    series: [
      { name: "Q3 2025", color: BLUE, values: [8489471127] },
      { name: "Q4 2025", color: LIGHT, values: [7287347118] },
    ],
    valueLabel: fmtBillions,
    axisLabel: "Doanh thu (tỷ VNĐ)",
  });
  assert.equal(c1Builder, c1Direct);

  const sampleMonthly: MonthlyRevenueItem[] = [
    { month: "2025-01", n: 10, revenue: 1e9 },
    { month: "2025-02", n: 12, revenue: 1.5e9 },
  ];
  assert.equal(
    buildMonthlyRevenueLineChart(sampleMonthly),
    lineChart({
      title: "Doanh thu COMPLETED theo 12 tháng năm 2025",
      desc: "Diễn biến doanh thu theo từng tháng năm 2025 tính bằng tỷ VNĐ",
      labels: ["2025-01", "2025-02"],
      values: [1e9, 1.5e9],
      valueLabel: fmtBillions,
      axisLabel: "Doanh thu (tỷ VNĐ)",
    })
  );

  const sampleDecomp: DecomposeResult = {
    dimension: "channel",
    comparable: true,
    message: null,
    totalQ3: 3e9,
    totalQ4: 2.5e9,
    totalDelta: -5e8,
    pctChangeTotal: -5 / 30,
    groups: [
      {
        group: "MODERN_TRADE",
        q3Revenue: 2e9,
        q4Revenue: 1.8e9,
        delta: -2e8,
        pctChange: -0.1,
        shareOfTotalDelta: 0.4,
        rank: 1,
      },
      {
        group: "DIRECT",
        q3Revenue: 1e9,
        q4Revenue: 0.7e9,
        delta: -3e8,
        pctChange: -0.3,
        shareOfTotalDelta: 0.6,
        rank: 2,
      },
    ],
  };
  assert.equal(
    buildWaterfallDecomposeChart(sampleDecomp, "Kênh"),
    waterfallChart({
      title: "Thác nước chênh lệch doanh thu Q3 → Q4 theo Kênh",
      desc: "Biểu đồ thác nước từ Q3 sang Q4 cộng dồn đóng góp của từng kênh",
      startLabel: "Q3 2025",
      startValue: 3e9,
      steps: sampleDecomp.groups.map((g) => ({ label: g.group, value: g.delta })),
      endLabel: "Q4 2025",
      endValue: 2.5e9,
      valueLabel: fmtBillions,
      axisLabel: "Doanh thu và chênh lệch (tỷ VNĐ)",
    })
  );
  assert.equal(
    buildChannelShareStackedChart(sampleDecomp),
    stackedBarChart({
      title: "Cơ cấu doanh thu theo kênh Q3 và Q4",
      desc: "Biểu đồ cột chồng doanh thu theo từng kênh giữa Q3 và Q4",
      categories: ["Q3 2025", "Q4 2025"],
      segments: [
        { name: "DIRECT", color: NAVY, values: [1e9, 0.7e9] },
        { name: "MODERN_TRADE", color: BLUE, values: [2e9, 1.8e9] },
      ],
      valueLabel: fmtBillions,
      axisLabel: "Doanh thu (tỷ VNĐ)",
    })
  );
});

test("2. Real builtin De_03 Agent output produces C1, C5, C6, C4, C10, C2 matching exact KPI & EDA values", async () => {
  const res = await runAgent({ source: "builtin" });
  assert.equal(res.status, "completed");

  const eda = res.steps[1].output as EdaResult;
  const kpi = res.steps[2].output as SkillKpiOutput;
  const diag = res.steps[3].output as SkillDiagnosisOutput;

  // C1: 2 column bars, no "n/a", exact billion labels "8,49" & "7,29"
  const c1 = assertValidChartSvg(
    buildKpiRevenueQ3Q4Chart(kpi.kpis.q3.revenue, kpi.kpis.q4.revenue),
    "C1"
  );
  assert.equal(c1.includes("n/a"), false, "C1 must not contain n/a");
  assert.ok(c1.includes(">8,49<"), "C1 must display 8,49 for Q3");
  assert.ok(c1.includes(">7,29<"), "C1 must display 7,29 for Q4");
  assert.equal(
    (c1.match(/rx="3"/g) ?? []).length,
    2,
    "C1 must render exact 2 data column bars"
  );

  // C5: Waterfall by category — sum of steps matches exact total delta (-1.202.124.009)
  const catDecomp = diag.decomposition.category as unknown as DecomposeResult;
  const catStepSum = catDecomp.groups.reduce((acc, g) => acc + g.delta, 0);
  assert.equal(catStepSum, -1202124009);
  const c5 = assertValidChartSvg(
    buildWaterfallDecomposeChart(catDecomp, "Ngành hàng"),
    "C5"
  );
  for (const g of catDecomp.groups) {
    assert.ok(c5.includes(g.group), `C5 missing category label ${g.group}`);
  }
  assert.ok(c5.includes(">8,49<") && c5.includes(">7,29<"));

  // C6: Waterfall by channel — sum of steps matches exact total delta (-1.202.124.009)
  const chDecomp = diag.decomposition.channel as unknown as DecomposeResult;
  const chStepSum = chDecomp.groups.reduce((acc, g) => acc + g.delta, 0);
  assert.equal(chStepSum, -1202124009);
  const c6 = assertValidChartSvg(
    buildWaterfallDecomposeChart(chDecomp, "Kênh"),
    "C6"
  );
  for (const g of chDecomp.groups) {
    assert.ok(c6.includes(g.group), `C6 missing channel label ${g.group}`);
  }

  // C4: Stacked bar by channel
  const c4 = assertValidChartSvg(buildChannelShareStackedChart(chDecomp), "C4");
  for (const g of chDecomp.groups) {
    assert.ok(c4.includes(g.group), `C4 missing channel segment ${g.group}`);
  }
  assert.ok(c4.includes(">8,49<") && c4.includes(">7,29<"));

  // C10: Category return rates Q3 vs Q4
  const catAttr = diag.attribution.category as unknown as AttributionResult;
  const c10 = assertValidChartSvg(buildCategoryReturnRateChart(catAttr), "C10");
  assert.equal(c10.includes("n/a"), false, "C10 must not contain n/a");
  for (const g of catAttr.groups) {
    assert.ok(c10.includes(g.group), `C10 missing category ${g.group}`);
    assert.ok(c10.includes(fmtPct(g.r3)), `C10 missing Q3 return rate for ${g.group}`);
    assert.ok(c10.includes(fmtPct(g.r4)), `C10 missing Q4 return rate for ${g.group}`);
  }

  // C2: 12 monthly revenues
  assert.equal(eda.monthlyRevenue.length, 12);
  const c2 = assertValidChartSvg(
    buildMonthlyRevenueLineChart(eda.monthlyRevenue),
    "C2"
  );
  for (const m of eda.monthlyRevenue) {
    assert.ok(c2.includes(m.month), `C2 missing month ${m.month}`);
  }
  assert.ok(c2.includes("<polyline"), "C2 must contain SVG polyline");
});

test("3. Null, missing, and non-comparable data degrade cleanly to null (rendering 'Chưa có dữ liệu' without crash)", async () => {
  assert.equal(buildKpiRevenueQ3Q4Chart(null, 1e9), null);
  assert.equal(buildKpiRevenueQ3Q4Chart(1e9, null), null);
  assert.equal(buildKpiRevenueQ3Q4Chart(Number.NaN, 1e9), null);
  assert.equal(buildWaterfallDecomposeChart(null, "Ngành hàng"), null);
  assert.equal(buildChannelShareStackedChart(null), null);
  assert.equal(buildCategoryReturnRateChart(null), null);
  assert.equal(buildMonthlyRevenueLineChart([]), null);
  assert.equal(buildMonthlyRevenueLineChart(null), null);

  // Q1-only non-comparable upload dataset must skip Q3/Q4 charts cleanly
  const srcA = fs.readFileSync(
    path.join(process.cwd(), "data_de03", "source_A.csv"),
    "utf8"
  );
  const parsed = parseCsv(srcA);
  const lines = srcA.split(/\r?\n/);
  const q1Csv = [
    lines[0],
    ...lines.slice(1).filter((l) => l.includes(",2025-01-") || l.includes(",2025-02-")),
  ].join("\n");
  assert.ok(parsed.rows.length > 0);
  const q1Res = await runAgent({
    source: "upload",
    files: [{ fileName: "source_A.csv", text: q1Csv }],
  });
  assert.equal(q1Res.status, "completed_with_warnings");
  const q1Diag = q1Res.steps[3].output as SkillDiagnosisOutput;
  assert.equal(
    buildWaterfallDecomposeChart(
      q1Diag.decomposition.category as unknown as DecomposeResult,
      "Ngành hàng"
    ),
    null
  );
  assert.equal(
    buildChannelShareStackedChart(
      q1Diag.decomposition.channel as unknown as DecomposeResult
    ),
    null
  );
  assert.equal(
    buildCategoryReturnRateChart(
      q1Diag.attribution.category as unknown as AttributionResult
    ),
    null
  );
});

test("4. ChartCard fallback, source caption, and DataTab idle 3-step guide markup contracts hold", () => {
  const chartCardSrc = fs.readFileSync(
    path.join(process.cwd(), "components", "ChartCard.tsx"),
    "utf8"
  );
  assert.ok(chartCardSrc.includes("Chưa có dữ liệu"));
  assert.ok(chartCardSrc.includes("Câu hỏi phân tích:"));
  assert.equal(
    CHART_SOURCE_NOTE,
    "Nguồn: kết quả Agent, cùng số liệu bảng bên dưới"
  );

  const dataTabSrc = fs.readFileSync(
    path.join(process.cwd(), "components", "DataTab.tsx"),
    "utf8"
  );
  assert.ok(dataTabSrc.includes("Chọn nguồn"));
  assert.ok(dataTabSrc.includes("Chạy Agent"));
  assert.ok(dataTabSrc.includes("Xem kết quả ở các tab"));
});
