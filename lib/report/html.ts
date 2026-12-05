import type { DecomposeDimension, DecomposeResult } from "../decompose";
import type { DriversResult } from "../drivers";
import { fmtAuto, fmtInt, fmtNum, fmtPct, fmtPP, fmtSignedPct } from "../format_vi";
import type { KpiSummary } from "../kpi";
import { LEAD_GROUP_DEFINITION, type ReturnDimension } from "../returns";
import { KPI_DEFINITIONS } from "../skills/definitions";
import type { ReportBundleSuccess } from "./bundle";
import { buildReportChecks, type ReportCheckItem } from "./checks";
import {
  BLUE,
  boxPlotChart,
  columnChart,
  escapeHtml,
  GRAY,
  hBarChart,
  histogramChart,
  LIGHT,
  lineChart,
  NAVY,
  stackedBarChart,
  waterfallChart,
} from "./svg";

/**
 * Replace standalone lowercase "null" words in static KPI_DEFINITIONS text
 * with "NA (không có giá trị)" before HTML escaping.
 */
export function displayText(s: string): string {
  return s.replace(/\bnull\b/g, "NA (không có giá trị)");
}

function sanitizeAuditText(s: string): string {
  return s.replace(/\bnull\b/g, "NA (không có giá trị)");
}

function fmtBillions(v: number): string {
  return fmtNum(v / 1e9, 2);
}

function safeChart(fn: () => string): string {
  try {
    return fn();
  } catch (err) {
    if (err instanceof Error && err.message.startsWith("NO_DATA")) {
      return `<div class="notice-box">Chưa có đủ dữ liệu để vẽ biểu đồ này.</div>`;
    }
    throw err;
  }
}

function chartCard(
  chartCode: string,
  title: string,
  question: string,
  svgHtml: string,
  detailsTableHtml: string
): string {
  return [
    `<article class="card chart-card">`,
    `<div class="chart-header"><span class="chart-code">${escapeHtml(chartCode)}</span><h3>${escapeHtml(title)}</h3></div>`,
    `<p class="chart-question"><strong>Câu hỏi phân tích:</strong> ${escapeHtml(question)}</p>`,
    `<div class="chart-wrap">${svgHtml}</div>`,
    `<details class="data-details"><summary>Xem bảng số liệu</summary><div class="table-wrap">${detailsTableHtml}</div></details>`,
    `</article>`,
  ].join("\n");
}

function renderNotComparableBox(label?: string): string {
  const extra = label ? ` (${escapeHtml(sanitizeAuditText(label))})` : "";
  return `<div class="notice-box notice-warn"><strong>Không đủ dữ liệu để so sánh Q3 và Q4</strong>${extra}</div>`;
}

function formatKpiMetricValue(
  id: string,
  val: number | null
): string {
  if (val === null) return "không tính được";
  if (id === "revenue" || id === "grossProfit") {
    return `${fmtInt(val)} VNĐ`;
  }
  if (id === "aov") {
    return `${fmtInt(val)} VNĐ`;
  }
  return fmtPct(val);
}

function formatKpiDelta(
  id: string,
  q3: number | null,
  q4: number | null
): string {
  if (q3 === null || q4 === null) return "không tính được";
  if (id === "revenue" || id === "grossProfit" || id === "aov") {
    if (q3 === 0) return "không tính được";
    return fmtSignedPct(q4 / q3 - 1);
  }
  return fmtPP(q4 - q3);
}

function renderProgressBar(label: string, val: number | null): string {
  const pct = val === null ? 0 : Math.max(0, Math.min(100, val * 100));
  const barColor =
    val === null ? GRAY : val >= 1 ? "#1E7E48" : val >= 0.9 ? BLUE : "#D9531E";
  return [
    `<div class="progress-row">`,
    `<div class="progress-head"><span>${escapeHtml(label)}</span><strong>${escapeHtml(val === null ? "không tính được" : fmtPct(val))}</strong></div>`,
    `<div class="progress-track"><div class="progress-fill" style="width:${pct.toFixed(1)}%;background:${barColor}"></div></div>`,
    `</div>`,
  ].join("");
}

function renderDecomposeTable(decomp: DecomposeResult): string {
  const rows = decomp.groups
    .map(
      (g) =>
        `<tr><td>${escapeHtml(g.group)}</td><td class="num">${escapeHtml(fmtInt(g.q3Revenue))}</td><td class="num">${escapeHtml(fmtInt(g.q4Revenue))}</td><td class="num">${escapeHtml(fmtInt(g.delta))}</td><td class="num">${escapeHtml(fmtSignedPct(g.pctChange))}</td><td class="num">${escapeHtml(fmtPct(g.shareOfTotalDelta))}</td></tr>`
    )
    .join("");
  return [
    `<table><thead><tr><th>Nhóm</th><th class="num">Doanh thu Q3 (VNĐ)</th><th class="num">Doanh thu Q4 (VNĐ)</th><th class="num">Chênh lệch (VNĐ)</th><th class="num">% thay đổi</th><th class="num">Tỷ trọng tổng chênh lệch</th></tr></thead>`,
    `<tbody>${rows}</tbody>`,
    `<tfoot><tr><th>Tổng cộng</th><th class="num">${escapeHtml(fmtInt(decomp.totalQ3))}</th><th class="num">${escapeHtml(fmtInt(decomp.totalQ4))}</th><th class="num">${escapeHtml(fmtInt(decomp.totalDelta))}</th><th class="num">${escapeHtml(fmtSignedPct(decomp.pctChangeTotal))}</th><th class="num">100,00%</th></tr></tfoot></table>`,
  ].join("");
}

const DECOMP_DIM_TITLES: Record<DecomposeDimension, string> = {
  region: "Theo vùng (region)",
  channel: "Theo kênh (channel)",
  segment: "Theo phân khúc (segment)",
  category: "Theo ngành hàng (category)",
};

const RETURN_DIM_TITLES: Record<ReturnDimension, string> = {
  category: "Theo ngành hàng (category)",
  region: "Theo vùng (region)",
  channel: "Theo kênh (channel)",
  segment: "Theo phân khúc (segment)",
  leadGroup: "Theo nhóm thời gian giao (leadGroup)",
};

function renderDriversTable(
  title: string,
  groups: DriversResult["dimensions"]["channel"]
): string {
  const rows = groups
    .map((g) => {
      return `<tr>
        <td>${escapeHtml(g.group)}</td>
        <td class="num">${escapeHtml(fmtInt(g.q3.completed))} → ${escapeHtml(fmtInt(g.q4.completed))}</td>
        <td class="num">${escapeHtml(fmtInt(g.q3.aov))} → ${escapeHtml(fmtInt(g.q4.aov))}</td>
        <td class="num">${escapeHtml(fmtInt(g.volumeEffect))}</td>
        <td class="num">${escapeHtml(fmtInt(g.valueEffect))}</td>
        <td class="num">${escapeHtml(fmtNum(g.q3.avgQuantity, 2))} → ${escapeHtml(fmtNum(g.q4.avgQuantity, 2))}</td>
        <td class="num">${escapeHtml(fmtPct(g.q3.avgDiscount))} → ${escapeHtml(fmtPct(g.q4.avgDiscount))}</td>
        <td class="num">${escapeHtml(fmtPct(g.q3.cancelRate))} → ${escapeHtml(fmtPct(g.q4.cancelRate))}</td>
      </tr>`;
    })
    .join("");
  return [
    `<h4>${escapeHtml(title)}</h4>`,
    `<div class="table-wrap"><table><thead><tr>`,
    `<th>Nhóm</th><th class="num">Giao dịch COMPLETED (Q3 → Q4)</th><th class="num">Giá trị TB/GD (Q3 → Q4, VNĐ)</th><th class="num">Hiệu ứng số GD (VNĐ)</th><th class="num">Hiệu ứng giá trị/GD (VNĐ)</th><th class="num">SL TB/GD (Q3 → Q4)</th><th class="num">Chiết khấu TB (Q3 → Q4)</th><th class="num">Tỷ lệ hủy (Q3 → Q4)</th>`,
    `</tr></thead><tbody>${rows}</tbody></table></div>`,
  ].join("");
}

function getAiStatusSentence(bundle: ReportBundleSuccess): string {
  if (bundle.ai.status === "used") {
    return "Phần chữ có nhãn AI diễn đạt lại do Gemini viết; mọi con số trong đó đã được kiểm tra phải có sẵn trong dữ liệu, nếu không đạt hệ thống dùng bản theo luật.";
  }
  const reason =
    bundle.ai.status === "not_configured"
      ? "chưa cấu hình"
      : bundle.ai.status === "failed_fallback"
        ? "không đạt kiểm tra"
        : "bị bỏ qua";
  return `AI: không dùng (lý do: ${reason}).`;
}

function renderAiBadge(isAi: boolean): string {
  return isAi ? `<span class="badge badge-ai">AI diễn đạt lại</span>` : "";
}

function buildCss(): string {
  return `
:root {
  color-scheme: light;
  --navy: #0F294A;
  --blue: #134287;
  --light: #5B9BD5;
  --green: #1E7E48;
  --orange: #D9531E;
  --gray: #6B7280;
  --grid: #E5E7EB;
  --bg: #FFFFFF;
  --surface: #F8FAFC;
  --text: #111827;
}
* { box-sizing: border-box; }
html, body {
  margin: 0;
  padding: 0;
  background: var(--bg);
  color: var(--text);
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif;
  line-height: 1.55;
  font-size: 14px;
}
.container {
  max-width: 1120px;
  margin: 0 auto;
  padding: 20px 18px 40px;
}
.report-header {
  border-bottom: 3px solid var(--navy);
  padding-bottom: 16px;
  margin-bottom: 18px;
}
.brand-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}
.brand-tag {
  background: var(--navy);
  color: #FFFFFF;
  font-weight: 700;
  letter-spacing: 0.06em;
  padding: 4px 10px;
  border-radius: 4px;
  font-size: 12px;
}
.mock-banner {
  background: #FFF7ED;
  border: 1px solid var(--orange);
  color: #7C2D12;
  padding: 8px 12px;
  border-radius: 6px;
  font-weight: 600;
  margin-top: 10px;
  font-size: 13px;
}
h1 {
  color: var(--navy);
  margin: 10px 0 8px;
  font-size: 22px;
  line-height: 1.3;
}
h2 {
  color: var(--navy);
  border-left: 4px solid var(--blue);
  padding-left: 10px;
  margin: 28px 0 12px;
  font-size: 18px;
}
h3 {
  color: var(--navy);
  margin: 0 0 6px;
  font-size: 15px;
}
h4 {
  color: var(--blue);
  margin: 16px 0 8px;
  font-size: 14px;
}
.meta-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px 18px;
  background: var(--surface);
  border: 1px solid var(--grid);
  border-radius: 8px;
  padding: 12px 14px;
  margin-top: 10px;
  font-size: 13px;
}
.meta-item { margin: 0; }
.report-nav {
  position: sticky;
  top: 0;
  background: #FFFFFF;
  border-bottom: 1px solid var(--grid);
  padding: 8px 0;
  margin-bottom: 16px;
  z-index: 10;
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.report-nav a {
  text-decoration: none;
  color: var(--navy);
  background: var(--surface);
  border: 1px solid var(--grid);
  padding: 5px 10px;
  border-radius: 6px;
  font-size: 12.5px;
  font-weight: 600;
}
.card {
  background: #FFFFFF;
  border: 1px solid var(--grid);
  border-radius: 8px;
  padding: 14px 16px;
  margin-bottom: 14px;
}
.kpi-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 12px;
  margin-bottom: 14px;
}
.kpi-card {
  border-top: 3px solid var(--blue);
  background: var(--surface);
}
.kpi-name { font-weight: 700; color: var(--navy); font-size: 13.5px; margin-bottom: 6px; }
.kpi-vals { font-size: 15px; font-weight: 700; color: var(--text); margin-bottom: 4px; }
.kpi-meta { font-size: 12.5px; color: var(--gray); margin-bottom: 4px; }
.kpi-formula { font-size: 11.5px; color: var(--gray); border-top: 1px dashed var(--grid); padding-top: 6px; margin-top: 6px; }
.progress-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 12px;
  margin-bottom: 16px;
}
.progress-row {
  background: var(--surface);
  border: 1px solid var(--grid);
  border-radius: 6px;
  padding: 10px 12px;
}
.progress-head {
  display: flex;
  justify-content: space-between;
  font-size: 13px;
  margin-bottom: 6px;
}
.progress-track {
  height: 10px;
  background: var(--grid);
  border-radius: 999px;
  overflow: hidden;
}
.progress-fill { height: 100%; border-radius: 999px; }
.chart-grid {
  display: grid;
  grid-template-columns: 1fr;
  gap: 14px;
}
.chart-header {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 4px;
}
.chart-code {
  background: var(--navy);
  color: #FFFFFF;
  font-size: 11.5px;
  font-weight: 700;
  padding: 2px 7px;
  border-radius: 4px;
}
.chart-question {
  font-size: 13px;
  color: #374151;
  margin: 0 0 10px;
}
.chart-wrap {
  border: 1px solid var(--grid);
  border-radius: 6px;
  padding: 8px;
  background: #FFFFFF;
}
.data-details { margin-top: 10px; }
.data-details summary {
  cursor: pointer;
  font-weight: 600;
  color: var(--blue);
  font-size: 13px;
}
.table-wrap {
  overflow-x: auto;
  margin-top: 8px;
}
table {
  width: 100%;
  border-collapse: collapse;
  font-size: 12.5px;
}
th, td {
  border: 1px solid var(--grid);
  padding: 6px 8px;
  text-align: left;
  vertical-align: top;
}
th {
  background: var(--surface);
  color: var(--navy);
  font-weight: 700;
}
td.num, th.num {
  text-align: right;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.notice-box {
  background: var(--surface);
  border: 1px solid var(--grid);
  border-left: 4px solid var(--blue);
  padding: 12px 14px;
  border-radius: 6px;
  margin: 10px 0;
}
.notice-warn {
  background: #FFF7ED;
  border-color: #FED7AA;
  border-left-color: var(--orange);
  color: #7C2D12;
}
.badge {
  display: inline-block;
  padding: 2px 8px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 700;
  margin-left: 6px;
}
.badge-rule { background: #E5E7EB; color: #1F2937; }
.badge-ai { background: #DBEAFE; color: var(--blue); }
.badge-ok { background: #DCFCE7; color: var(--green); }
.badge-fail { background: #FFEDD5; color: var(--orange); }
.insight-card { border-left: 4px solid var(--navy); }
.action-card { border-left: 4px solid var(--green); }
.report-footer {
  margin-top: 32px;
  padding-top: 14px;
  border-top: 1px solid var(--grid);
  color: var(--gray);
  font-size: 13px;
  text-align: center;
}
@media (max-width: 720px) {
  .meta-grid, .kpi-grid, .progress-grid {
    grid-template-columns: 1fr;
  }
}
@media print {
  nav.report-nav { display: none; }
  .card, .kpi-card, .chart-card, .insight-card, .action-card {
    page-break-inside: avoid;
    break-inside: avoid;
  }
  .container { padding: 0; max-width: 100%; }
}
`;
}

/**
 * Render the standalone, zero-JS, self-contained Vietnamese HTML analytical report.
 * Runs R1..R6 pre-render checks and R7..R8 post-render reconciliation checks automatically.
 */
export function renderReportHtml(bundle: ReportBundleSuccess): string {
  // Pre-render verification (throws ReportSelfCheckError if R1..R6 fail)
  const preChecks = buildReportChecks(bundle);

  const {
    agent,
    insightReport,
    qualityReport,
    gate1Results,
    prepOutput,
    edaOutput,
    kpiOutput,
    diagnosisOutput,
    drivers,
    insights,
    actions,
    executiveSummary,
    provenance,
    comparable,
  } = bundle;

  const kpis = kpiOutput.kpis;
  const passedCp = agent.checkpoints.filter((c) => c.passed).length;
  const totalCp = agent.checkpoints.length;

  const dataSourceText =
    agent.source === "builtin"
      ? "Dữ liệu có sẵn De_03 (source_A.csv, source_B.csv)"
      : agent.inputSummary
          .map((f) => `${f.fileName} (${fmtInt(f.bytes)} byte)`)
          .join(", ");

  const warningsHtml =
    agent.warnings.length > 0
      ? `<div class="notice-box notice-warn"><strong>Cảnh báo hệ thống:</strong><ul>${agent.warnings
          .map(
            (w) =>
              `<li><code>${escapeHtml(w.code)}</code> (${escapeHtml(w.step)}): ${escapeHtml(sanitizeAuditText(w.message))}</li>`
          )
          .join("")}</ul></div>`
      : "";

  // #tong-quan
  const execBadge =
    provenance.executiveSummary === "gemini"
      ? `<span class="badge badge-ai">AI diễn đạt lại</span>`
      : `<span class="badge badge-rule">Diễn đạt theo luật</span>`;

  const kpiCardsHtml = insightReport.metricExplanations.kpi
    .map((item) => {
      const q3Str = formatKpiMetricValue(item.id, item.q3);
      const q4Str = formatKpiMetricValue(item.id, item.q4);
      const diffStr = formatKpiDelta(item.id, item.q3, item.q4);
      const yStr = formatKpiMetricValue(item.id, item.year2025);
      return `<article class="card kpi-card">
        <div class="kpi-name">${escapeHtml(displayText(item.name))}</div>
        <div class="kpi-vals">Q3: ${escapeHtml(q3Str)} → Q4: ${escapeHtml(q4Str)}</div>
        <div class="kpi-meta">Thay đổi: <strong>${escapeHtml(diffStr)}</strong></div>
        <div class="kpi-meta">Cả năm 2025: <strong>${escapeHtml(yStr)}</strong></div>
        <div class="kpi-formula">${escapeHtml(displayText(item.formula))}</div>
      </article>`;
    })
    .join("\n");

  const progressHtml = `<div class="progress-grid">
    ${renderProgressBar("Hoàn thành chỉ tiêu Q3", kpis.q3.targetAttainment)}
    ${renderProgressBar("Hoàn thành chỉ tiêu Q4", kpis.q4.targetAttainment)}
    ${renderProgressBar("Hoàn thành chỉ tiêu cả năm 2025", kpis.year2025.targetAttainment)}
  </div>`;

  const c1Html = comparable
    ? (() => {
        const revDelta = kpis.q4.revenue - kpis.q3.revenue;
        const revPct = kpis.q3.revenue === 0 ? null : revDelta / kpis.q3.revenue;
        const svgC1 = safeChart(() =>
          columnChart({
            title: "So sánh tổng doanh thu ghi nhận Q3 và Q4 năm 2025",
            desc: "Biểu đồ cột tổng doanh thu Q3 và Q4 tính bằng tỷ VNĐ",
            categories: ["Doanh thu ghi nhận"],
            series: [
              { name: "Q3 2025", color: BLUE, values: [kpis.q3.revenue] },
              { name: "Q4 2025", color: LIGHT, values: [kpis.q4.revenue] },
            ],
            valueLabel: fmtBillions,
            axisLabel: "Doanh thu (tỷ VNĐ)",
          })
        );
        const tableC1 = `<table><thead><tr><th>Kỳ</th><th class="num">Doanh thu (VNĐ)</th><th class="num">Tỷ VNĐ</th></tr></thead><tbody>
          <tr><td>Q3 2025</td><td class="num">${escapeHtml(fmtInt(kpis.q3.revenue))}</td><td class="num">${escapeHtml(fmtBillions(kpis.q3.revenue))}</td></tr>
          <tr><td>Q4 2025</td><td class="num">${escapeHtml(fmtInt(kpis.q4.revenue))}</td><td class="num">${escapeHtml(fmtBillions(kpis.q4.revenue))}</td></tr>
          <tr><td>Chênh lệch Q3 → Q4</td><td class="num">${escapeHtml(fmtInt(revDelta))}</td><td class="num">${escapeHtml(fmtSignedPct(revPct))}</td></tr>
        </tbody></table>`;
        return chartCard(
          "C1",
          "Tổng doanh thu ghi nhận Q3 so với Q4 năm 2025",
          "Tổng quy mô doanh thu ghi nhận thay đổi bao nhiêu giữa Q3 và Q4?",
          svgC1,
          tableC1
        );
      })()
    : renderNotComparableBox(diagnosisOutput.decomposition.region.message ?? undefined);

  // #doanh-thu: C2 (always) + C3..C6 (if comparable)
  const c2Html = (() => {
    const svgC2 = safeChart(() =>
      lineChart({
        title: "Doanh thu COMPLETED theo 12 tháng năm 2025",
        desc: "Diễn biến doanh thu theo từng tháng năm 2025 tính bằng tỷ VNĐ",
        labels: edaOutput.monthlyRevenue.map((m) => m.month),
        values: edaOutput.monthlyRevenue.map((m) => m.revenue),
        valueLabel: fmtBillions,
        axisLabel: "Doanh thu (tỷ VNĐ)",
      })
    );
    const tableC2 = `<table><thead><tr><th>Tháng</th><th class="num">Số đơn COMPLETED</th><th class="num">Doanh thu (VNĐ)</th><th class="num">Tỷ VNĐ</th></tr></thead><tbody>${edaOutput.monthlyRevenue
      .map(
        (m) =>
          `<tr><td>${escapeHtml(m.month)}</td><td class="num">${escapeHtml(fmtInt(m.n))}</td><td class="num">${escapeHtml(fmtInt(m.revenue))}</td><td class="num">${escapeHtml(fmtBillions(m.revenue))}</td></tr>`
      )
      .join("")}</tbody></table>`;
    return chartCard(
      "C2",
      "Doanh thu theo 12 tháng năm 2025",
      "Xu hướng doanh thu qua 12 tháng năm 2025 biến động vào giai đoạn nào?",
      svgC2,
      tableC2
    );
  })();

  const doanhThuCompareHtml = comparable
    ? (() => {
        const catDecomp = diagnosisOutput.decomposition.category;
        const chDecomp = diagnosisOutput.decomposition.channel;
        const chSorted = [...chDecomp.groups].sort((a, b) =>
          a.group.localeCompare(b.group)
        );
        const segColors = [NAVY, BLUE, LIGHT, "#2563EB"];

        const c3 = chartCard(
          "C3",
          "Doanh thu theo ngành hàng Q3 và Q4",
          "Ngành hàng nào có quy mô doanh thu lớn nhất và sụt giảm mạnh nhất giữa Q3 và Q4?",
          safeChart(() =>
            hBarChart({
              title: "Doanh thu theo ngành hàng Q3 và Q4",
              desc: "Thanh ngang so sánh doanh thu từng ngành hàng giữa Q3 và Q4",
              categories: catDecomp.groups.map((g) => g.group),
              series: [
                {
                  name: "Q3 2025",
                  color: BLUE,
                  values: catDecomp.groups.map((g) => g.q3Revenue),
                },
                {
                  name: "Q4 2025",
                  color: LIGHT,
                  values: catDecomp.groups.map((g) => g.q4Revenue),
                },
              ],
              valueLabel: fmtBillions,
              axisLabel: "Doanh thu (tỷ VNĐ)",
            })
          ),
          renderDecomposeTable(catDecomp)
        );

        const c4 = chartCard(
          "C4",
          "Cơ cấu doanh thu theo kênh Q3 và Q4",
          "Cơ cấu đóng góp doanh thu của các kênh bán hàng thay đổi ra sao giữa Q3 và Q4?",
          safeChart(() =>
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
          ),
          renderDecomposeTable(chDecomp)
        );

        const c5 = chartCard(
          "C5",
          "Phân rã thác nước chênh lệch Q3 → Q4 theo ngành hàng",
          "Mỗi ngành hàng đóng góp bao nhiêu vào chênh lệch doanh thu Q3 → Q4?",
          safeChart(() =>
            waterfallChart({
              title: "Thác nước chênh lệch doanh thu theo ngành hàng",
              desc: "Biểu đồ thác nước từ Q3 sang Q4 cộng dồn đóng góp của từng ngành hàng",
              startLabel: "Q3 2025",
              startValue: catDecomp.totalQ3,
              steps: catDecomp.groups.map((g) => ({
                label: g.group,
                value: g.delta,
              })),
              endLabel: "Q4 2025",
              endValue: catDecomp.totalQ4,
              valueLabel: fmtBillions,
              axisLabel: "Doanh thu và chênh lệch (tỷ VNĐ)",
            })
          ),
          renderDecomposeTable(catDecomp)
        );

        const c6 = chartCard(
          "C6",
          "Phân rã thác nước chênh lệch Q3 → Q4 theo kênh",
          "Mỗi kênh bán hàng đóng góp bao nhiêu vào chênh lệch doanh thu Q3 → Q4?",
          safeChart(() =>
            waterfallChart({
              title: "Thác nước chênh lệch doanh thu theo kênh",
              desc: "Biểu đồ thác nước từ Q3 sang Q4 cộng dồn đóng góp của từng kênh",
              startLabel: "Q3 2025",
              startValue: chDecomp.totalQ3,
              steps: chDecomp.groups.map((g) => ({
                label: g.group,
                value: g.delta,
              })),
              endLabel: "Q4 2025",
              endValue: chDecomp.totalQ4,
              valueLabel: fmtBillions,
              axisLabel: "Doanh thu và chênh lệch (tỷ VNĐ)",
            })
          ),
          renderDecomposeTable(chDecomp)
        );

        return `${c3}\n${c4}\n${c5}\n${c6}`;
      })()
    : renderNotComparableBox();

  // #hieu-qua
  const hieuQuaHtml = comparable
    ? (() => {
        const extraDims: readonly DecomposeDimension[] = [
          "region",
          "channel",
          "segment",
        ];
        const dimTables = extraDims
          .map(
            (dim) =>
              `<div class="card"><h4>${escapeHtml(DECOMP_DIM_TITLES[dim])}</h4><div class="table-wrap">${renderDecomposeTable(diagnosisOutput.decomposition[dim])}</div></div>`
          )
          .join("\n");

        const channels = drivers.dimensions.channel;
        const cats = drivers.dimensions.category;

        const c7 = chartCard(
          "C7",
          "Tỷ lệ hủy đơn theo kênh Q3 và Q4",
          "Kênh nào ghi nhận tỷ lệ đơn CANCELLED thay đổi lớn nhất từ Q3 sang Q4?",
          safeChart(() =>
            columnChart({
              title: "Tỷ lệ hủy đơn theo kênh Q3 và Q4",
              desc: "So sánh tỷ lệ hủy đơn theo từng kênh giữa Q3 và Q4",
              categories: channels.map((c) => c.group),
              series: [
                {
                  name: "Q3 2025",
                  color: BLUE,
                  values: channels.map((c) => c.q3.cancelRate),
                },
                {
                  name: "Q4 2025",
                  color: LIGHT,
                  values: channels.map((c) => c.q4.cancelRate),
                },
              ],
              valueLabel: fmtPct,
              axisLabel: "Tỷ lệ hủy đơn (%)",
            })
          ),
          `<table><thead><tr><th>Kênh</th><th class="num">Hủy / Tổng Q3</th><th class="num">Tỷ lệ hủy Q3</th><th class="num">Hủy / Tổng Q4</th><th class="num">Tỷ lệ hủy Q4</th><th class="num">Thay đổi</th></tr></thead><tbody>${channels
            .map(
              (c) =>
                `<tr><td>${escapeHtml(c.group)}</td><td class="num">${escapeHtml(fmtInt(c.q3.cancelled))} / ${escapeHtml(fmtInt(c.q3.rows))}</td><td class="num">${escapeHtml(fmtPct(c.q3.cancelRate))}</td><td class="num">${escapeHtml(fmtInt(c.q4.cancelled))} / ${escapeHtml(fmtInt(c.q4.rows))}</td><td class="num">${escapeHtml(fmtPct(c.q4.cancelRate))}</td><td class="num">${escapeHtml(fmtPP(c.cancelRateDelta))}</td></tr>`
            )
            .join("")}</tbody></table>`
        );

        const c8 = chartCard(
          "C8",
          "Chiết khấu trung bình theo kênh Q3 và Q4",
          "Mức chiết khấu trung bình trên đơn COMPLETED thay đổi ra sao ở từng kênh?",
          safeChart(() =>
            columnChart({
              title: "Chiết khấu trung bình theo kênh Q3 và Q4",
              desc: "So sánh tỷ lệ chiết khấu trung bình giữa Q3 và Q4 theo kênh",
              categories: channels.map((c) => c.group),
              series: [
                {
                  name: "Q3 2025",
                  color: BLUE,
                  values: channels.map((c) => c.q3.avgDiscount),
                },
                {
                  name: "Q4 2025",
                  color: LIGHT,
                  values: channels.map((c) => c.q4.avgDiscount),
                },
              ],
              valueLabel: fmtPct,
              axisLabel: "Chiết khấu trung bình (%)",
            })
          ),
          `<table><thead><tr><th>Kênh</th><th class="num">Chiết khấu TB Q3</th><th class="num">Chiết khấu TB Q4</th><th class="num">Thay đổi</th></tr></thead><tbody>${channels
            .map(
              (c) =>
                `<tr><td>${escapeHtml(c.group)}</td><td class="num">${escapeHtml(fmtPct(c.q3.avgDiscount))}</td><td class="num">${escapeHtml(fmtPct(c.q4.avgDiscount))}</td><td class="num">${escapeHtml(fmtPP(c.avgDiscountDelta))}</td></tr>`
            )
            .join("")}</tbody></table>`
        );

        const c9 = chartCard(
          "C9",
          "Số lượng trung bình mỗi giao dịch theo ngành hàng Q3 và Q4",
          "Quy mô số lượng sản phẩm trên mỗi đơn COMPLETED đổi ra sao theo ngành hàng?",
          safeChart(() =>
            columnChart({
              title: "Số lượng trung bình mỗi giao dịch theo ngành hàng Q3 và Q4",
              desc: "So sánh số lượng trung bình mỗi giao dịch COMPLETED theo ngành hàng",
              categories: cats.map((c) => c.group),
              series: [
                {
                  name: "Q3 2025",
                  color: BLUE,
                  values: cats.map((c) => c.q3.avgQuantity),
                },
                {
                  name: "Q4 2025",
                  color: LIGHT,
                  values: cats.map((c) => c.q4.avgQuantity),
                },
              ],
              valueLabel: (v) => fmtNum(v, 2),
              axisLabel: "Số lượng TB / giao dịch",
            })
          ),
          `<table><thead><tr><th>Ngành hàng</th><th class="num">SL TB Q3</th><th class="num">SL TB Q4</th><th class="num">% thay đổi</th></tr></thead><tbody>${cats
            .map(
              (c) =>
                `<tr><td>${escapeHtml(c.group)}</td><td class="num">${escapeHtml(fmtNum(c.q3.avgQuantity, 2))}</td><td class="num">${escapeHtml(fmtNum(c.q4.avgQuantity, 2))}</td><td class="num">${escapeHtml(fmtSignedPct(c.avgQuantityPct))}</td></tr>`
            )
            .join("")}</tbody></table>`
        );

        const driversCard = `<div class="card">
          <h3>Bảng nhân tố biến động Q3 → Q4 theo ngành hàng và kênh</h3>
          ${renderDriversTable("Nhân tố theo ngành hàng", cats)}
          ${renderDriversTable("Nhân tố theo kênh", channels)}
          <p class="kpi-meta">${escapeHtml(drivers.note)}</p>
          <p class="kpi-meta"><strong>Ghi chú phạm vi:</strong> Xếp hạng sản phẩm cấp từng mã hàng chưa được hỗ trợ trong phiên bản này.</p>
        </div>`;

        return `${dimTables}\n${c7}\n${c8}\n${c9}\n${driversCard}`;
      })()
    : renderNotComparableBox();

  // #tra-lai
  const traLaiHtml = comparable
    ? (() => {
        const rrCat = diagnosisOutput.returnRates.category;
        const rrLead = diagnosisOutput.returnRates.leadGroup;

        const c10 = chartCard(
          "C10",
          "Tỷ lệ trả lại theo ngành hàng Q3 và Q4",
          "Tỷ lệ đơn RETURNED trên tổng COMPLETED + RETURNED của từng ngành hàng đổi ra sao?",
          safeChart(() =>
            columnChart({
              title: "Tỷ lệ trả lại theo ngành hàng Q3 và Q4",
              desc: "So sánh tỷ lệ trả lại giữa Q3 và Q4 theo từng ngành hàng",
              categories: rrCat.groups.map((g) => g.group),
              series: [
                {
                  name: "Q3 2025",
                  color: BLUE,
                  values: rrCat.groups.map((g) => g.q3.returnRate),
                },
                {
                  name: "Q4 2025",
                  color: LIGHT,
                  values: rrCat.groups.map((g) => g.q4.returnRate),
                },
              ],
              valueLabel: fmtPct,
              axisLabel: "Tỷ lệ trả lại (%)",
            })
          ),
          `<table><thead><tr><th>Ngành hàng</th><th class="num">Q3 trả / tổng</th><th class="num">Tỷ lệ Q3</th><th class="num">Q4 trả / tổng</th><th class="num">Tỷ lệ Q4</th><th class="num">Cả năm 2025</th><th class="num">Thay đổi</th></tr></thead><tbody>${rrCat.groups
            .map(
              (g) =>
                `<tr><td>${escapeHtml(g.group)}</td><td class="num">${escapeHtml(fmtInt(g.q3.returned))} / ${escapeHtml(fmtInt(g.q3.completed + g.q3.returned))}</td><td class="num">${escapeHtml(fmtPct(g.q3.returnRate))}</td><td class="num">${escapeHtml(fmtInt(g.q4.returned))} / ${escapeHtml(fmtInt(g.q4.completed + g.q4.returned))}</td><td class="num">${escapeHtml(fmtPct(g.q4.returnRate))}</td><td class="num">${escapeHtml(fmtPct(g.year2025.returnRate))}</td><td class="num">${escapeHtml(fmtPP(g.deltaPP !== null ? g.deltaPP / 100 : null))}</td></tr>`
            )
            .join("")}</tbody></table>`
        );

        const leadTableCard = `<div class="card">
          <h3>Tỷ lệ trả lại theo nhóm thời gian giao hàng (leadGroup)</h3>
          <p class="kpi-meta">${escapeHtml(LEAD_GROUP_DEFINITION.note)} Các mốc nhóm: ${LEAD_GROUP_DEFINITION.buckets.map((b) => `${b.key} (${b.label})`).join("; ")}.</p>
          <div class="table-wrap"><table><thead><tr><th>Nhóm thời gian giao</th><th class="num">Tỷ lệ trả Q3</th><th class="num">Tỷ lệ trả Q4</th><th class="num">Cả năm 2025</th><th class="num">Thay đổi Q3 → Q4</th></tr></thead><tbody>${rrLead.groups
            .map(
              (g) =>
                `<tr><td>${escapeHtml(g.group)}</td><td class="num">${escapeHtml(fmtPct(g.q3.returnRate))}</td><td class="num">${escapeHtml(fmtPct(g.q4.returnRate))}</td><td class="num">${escapeHtml(fmtPct(g.year2025.returnRate))}</td><td class="num">${escapeHtml(fmtPP(g.deltaPP !== null ? g.deltaPP / 100 : null))}</td></tr>`
            )
            .join("")}</tbody></table></div>
        </div>`;

        const attrDims: readonly ReturnDimension[] = [
          "category",
          "region",
          "channel",
          "segment",
          "leadGroup",
        ];
        const baseAttr = diagnosisOutput.attribution.category;
        const pVal = baseAttr.overallTest.pValue;
        const sigText =
          pVal === null
            ? "không đủ điều kiện kiểm định hai tỷ lệ"
            : pVal < 0.05
              ? "đạt ý nghĩa thống kê ở mức 5%"
              : "chưa đạt ý nghĩa thống kê ở mức 5%";
        const overallCard = `<div class="notice-box">
          <strong>Kết quả kiểm định tổng thể tỷ lệ trả lại:</strong> Q3 ${escapeHtml(fmtPct(baseAttr.rate3))} → Q4 ${escapeHtml(fmtPct(baseAttr.rate4))} (${escapeHtml(fmtPP(baseAttr.deltaTotalPP !== null ? baseAttr.deltaTotalPP / 100 : null))}); kiểm định z hai tỷ lệ cho p = <strong>${escapeHtml(fmtNum(pVal, 4))}</strong> (${escapeHtml(sigText)}). <em>So sánh mô tả, không suy ra quan hệ nhân quả.</em>
        </div>`;

        const attrTables = attrDims
          .map((dim) => {
            const attr = diagnosisOutput.attribution[dim];
            return `<div class="card">
              <h4>Phân rã đóng góp tỷ lệ trả lại — ${escapeHtml(RETURN_DIM_TITLES[dim])}</h4>
              <div class="table-wrap"><table><thead><tr><th>Nhóm</th><th class="num">Đóng góp</th><th class="num">Hiệu ứng tỷ lệ</th><th class="num">Hiệu ứng cơ cấu</th><th class="num">p-value</th><th>Ý nghĩa 5%</th></tr></thead><tbody>${attr.groups
                .map(
                  (g) =>
                    `<tr><td>${escapeHtml(g.group)}</td><td class="num">${escapeHtml(fmtPP(g.contributionPP !== null ? g.contributionPP / 100 : null))}</td><td class="num">${escapeHtml(fmtPP(g.rateEffectPP !== null ? g.rateEffectPP / 100 : null))}</td><td class="num">${escapeHtml(fmtPP(g.mixEffectPP !== null ? g.mixEffectPP / 100 : null))}</td><td class="num">${escapeHtml(fmtNum(g.test.pValue, 4))}</td><td>${g.significantAt5pct ? "Có (p < 0,05)" : "Không"}</td></tr>`
                )
                .join("")}</tbody></table></div>
            </div>`;
          })
          .join("\n");

        return `${overallCard}\n${c10}\n${leadTableCard}\n${attrTables}`;
      })()
    : renderNotComparableBox();

  // #thong-ke (always shown)
  const edaExp = insightReport.metricExplanations.eda;
  const edaSummary = edaOutput.summary;
  const edaMetricsCard = `<div class="card">
    <h3>Thống kê mô tả doanh thu mỗi giao dịch COMPLETED</h3>
    <div class="table-wrap"><table><thead><tr><th>Chỉ số</th><th>Diễn giải định lượng</th></tr></thead><tbody>
      <tr><td>Số quan sát (n)</td><td>${escapeHtml(edaExp.metrics.n)}</td></tr>
      <tr><td>Trung bình (mean)</td><td>${escapeHtml(edaExp.metrics.mean)}</td></tr>
      <tr><td>Trung vị (median)</td><td>${escapeHtml(edaExp.metrics.median)}</td></tr>
      <tr><td>Độ lệch chuẩn (std)</td><td>${escapeHtml(edaExp.metrics.std)}</td></tr>
      <tr><td>Nhỏ nhất / Lớn nhất</td><td>${escapeHtml(edaExp.metrics.minmax)}</td></tr>
      <tr><td>Tứ phân vị &amp; IQR</td><td>${escapeHtml(edaExp.metrics.quartiles)}</td></tr>
      <tr><td>Hàng rào ngoại lai</td><td>${escapeHtml(edaExp.metrics.fences)}</td></tr>
    </tbody></table></div>
    <p>${escapeHtml(edaExp.meanVsMedian)}</p>
  </div>`;

  const c11 = chartCard(
    "C11",
    "Phân bố histogram doanh thu mỗi giao dịch COMPLETED",
    "Giao dịch tập trung ở các mức giá trị nào trên toàn năm?",
    safeChart(() =>
      histogramChart({
        title: "Phân bố doanh thu mỗi giao dịch COMPLETED",
        desc: "Histogram 9 khoảng giá trị doanh thu mỗi giao dịch COMPLETED",
        bins: edaOutput.histogram.map((b) => ({
          label: b.label,
          count: b.count,
        })),
        axisLabel: "Số giao dịch COMPLETED",
      })
    ),
    `<table><thead><tr><th>Khoảng giá trị</th><th class="num">Số giao dịch</th><th class="num">Tỷ trọng</th></tr></thead><tbody>${edaOutput.histogram
      .map(
        (b) =>
          `<tr><td>${escapeHtml(b.label)}</td><td class="num">${escapeHtml(fmtInt(b.count))}</td><td class="num">${escapeHtml(fmtPct(b.pct / 100))}</td></tr>`
      )
      .join("")}</tbody></table>`
  );

  const c12 = chartCard(
    "C12",
    "Biểu đồ hộp (Box plot) doanh thu mỗi giao dịch COMPLETED",
    "Khoảng tứ phân vị, trung vị và ngoại lai vượt hàng rào trên nằm ở đâu?",
    safeChart(() =>
      boxPlotChart({
        title: "Biểu đồ hộp doanh thu mỗi giao dịch COMPLETED",
        desc: "Biểu đồ hộp thể hiện P25, trung vị, P75, hàng rào Tukey và ghi chú giá trị tối đa",
        min: edaSummary.min,
        p25: edaSummary.p25,
        median: edaSummary.median,
        p75: edaSummary.p75,
        max: edaSummary.max,
        lowerFence: edaSummary.lowerFence,
        upperFence: edaSummary.upperFence,
        nAboveUpperFence: edaSummary.nAboveUpperFence,
        valueLabel: fmtAuto,
      })
    ),
    `<table><thead><tr><th>Chỉ tiêu phân bố</th><th class="num">Giá trị (VNĐ)</th></tr></thead><tbody>
      <tr><td>Tối thiểu (min)</td><td class="num">${escapeHtml(fmtAuto(edaSummary.min))}</td></tr>
      <tr><td>Râu dưới / P25</td><td class="num">${escapeHtml(fmtAuto(edaSummary.p25))}</td></tr>
      <tr><td>Trung vị (P50)</td><td class="num">${escapeHtml(fmtAuto(edaSummary.median))}</td></tr>
      <tr><td>Trung bình (mean)</td><td class="num">${escapeHtml(fmtInt(edaSummary.mean))}</td></tr>
      <tr><td>P75</td><td class="num">${escapeHtml(fmtAuto(edaSummary.p75))}</td></tr>
      <tr><td>Hàng rào trên (upperFence)</td><td class="num">${escapeHtml(fmtAuto(edaSummary.upperFence))}</td></tr>
      <tr><td>Tối đa (max)</td><td class="num">${escapeHtml(fmtAuto(edaSummary.max))}</td></tr>
      <tr><td>Số giao dịch vượt hàng rào trên</td><td class="num">${escapeHtml(fmtInt(edaSummary.nAboveUpperFence))}</td></tr>
    </tbody></table>`
  );

  const corrAndHypCard = `<div class="card">
    <h3>Tương quan giữa thời gian giao và điểm sự kiện &amp; 3 giả thuyết mô tả</h3>
    <p>${escapeHtml(edaExp.correlation)}</p>
    <p class="kpi-meta">${escapeHtml(edaOutput.correlation.justification)}</p>
    <div class="table-wrap"><table><thead><tr><th>Mã</th><th>Giả thuyết</th><th>Quan sát thực nghiệm</th><th>Đánh giá</th><th>Giới hạn</th></tr></thead><tbody>${edaExp.hypotheses
      .map(
        (h) =>
          `<tr><td><strong>${escapeHtml(h.id)}</strong></td><td>${escapeHtml(h.statement)}</td><td>${escapeHtml(h.observation)}</td><td><span class="badge badge-rule">${escapeHtml(h.verdict)}</span></td><td>${escapeHtml(h.limitation)}</td></tr>`
      )
      .join("")}</tbody></table></div>
  </div>`;

  const outliersCard = `<div class="card">
    <h3>Top 5 giao dịch ngoại lai có doanh thu cao nhất</h3>
    <p class="kpi-meta"><strong>Chính sách ngoại lai:</strong> ${escapeHtml(edaOutput.outlierPolicy)}.</p>
    <div class="table-wrap"><table><thead><tr><th>Mã giao dịch</th><th class="num">Doanh thu (VNĐ)</th><th class="num">Số lượng</th><th class="num">Đơn giá (VNĐ)</th><th class="num">Chiết khấu</th><th>Ngành hàng</th><th>Kênh</th><th>Vùng</th><th class="num">Bội số trung vị</th></tr></thead><tbody>${edaOutput.outliers
      .map(
        (o) =>
          `<tr><td><code>${escapeHtml(o.record_id)}</code></td><td class="num">${escapeHtml(fmtInt(o.revenue))}</td><td class="num">${escapeHtml(fmtInt(o.quantity))}</td><td class="num">${escapeHtml(fmtAuto(o.unit_price))}</td><td class="num">${escapeHtml(fmtPct(o.discount_rate))}</td><td>${escapeHtml(o.category)}</td><td>${escapeHtml(o.channel)}</td><td>${escapeHtml(o.region)}</td><td class="num">${escapeHtml(fmtNum(o.multipleOfMedian, 2))}</td></tr>`
      )
      .join("")}</tbody></table></div>
  </div>`;

  // #insight
  const insightSectionHtml =
    insights.length === 1 && insights[0].id === "I0"
      ? `<div class="notice-box notice-warn">
          <h3>${escapeHtml(insights[0].id)} — ${escapeHtml(insights[0].headline)}</h3>
          <p>${escapeHtml(insights[0].finding)}</p>
          <p>${escapeHtml(insights[0].businessMeaning)}</p>
          <p class="kpi-meta"><strong>Giới hạn:</strong> ${escapeHtml(insights[0].limitation)}</p>
        </div>`
      : [
          insights
            .map((ins) => {
              const p = provenance.insights[ins.id];
              return `<article class="card insight-card">
                <div class="kpi-meta"><strong>${escapeHtml(ins.id)} — ${escapeHtml(ins.category)}</strong></div>
                <h3>${escapeHtml(ins.headline)}${renderAiBadge(p?.headline === "gemini")}</h3>
                <p><strong>Phát hiện chính:</strong> ${escapeHtml(ins.finding)}${renderAiBadge(p?.finding === "gemini")}</p>
                <p><strong>Bằng chứng định lượng:</strong></p>
                <ul>${ins.evidence.map((ev) => `<li>${escapeHtml(ev)}</li>`).join("")}</ul>
                <p><strong>Ý nghĩa kinh doanh:</strong> ${escapeHtml(ins.businessMeaning)}${renderAiBadge(p?.businessMeaning === "gemini")}</p>
                <p><strong>Điều cần kiểm tra tiếp:</strong></p>
                <ul>${ins.nextChecks.map((nc) => `<li>${escapeHtml(nc)}</li>`).join("")}</ul>
                <p class="kpi-meta"><strong>Giới hạn:</strong> ${escapeHtml(ins.limitation)}</p>
              </article>`;
            })
            .join("\n"),
          actions
            .map((act) => {
              const p = provenance.actions[act.id];
              return `<article class="card action-card">
                <h3>${escapeHtml(act.id)} — ${escapeHtml(act.title)}${renderAiBadge(p?.title === "gemini")}</h3>
                <p><strong>Bộ phận phụ trách:</strong> ${escapeHtml(act.owner)} | <strong>Đối tượng:</strong> ${escapeHtml(act.audience)}</p>
                <p><strong>Các bước thực hiện:</strong></p>
                <ol>${act.how.map((step) => `<li>${escapeHtml(step)}</li>`).join("")}</ol>
                <p><strong>KPI theo dõi:</strong></p>
                <ul>${act.kpi.map((k) => `<li>${escapeHtml(k)}</li>`).join("")}</ul>
                <p class="kpi-meta"><strong>Tham chiếu:</strong> ${escapeHtml(act.evidenceRefs.join(", "))} | <strong>Giới hạn:</strong> ${escapeHtml(act.limitation)}</p>
              </article>`;
            })
            .join("\n"),
        ].join("\n");

  // #du-lieu
  const fileNames = Object.keys(qualityReport.reconciliation.rawBySource);
  const reconTable = `<div class="card">
    <h3>Đối soát tổng thể và theo từng tệp</h3>
    <div class="table-wrap"><table><thead><tr><th>Nguồn / Tệp</th><th class="num">Dòng thô</th><th class="num">Sạch</th><th class="num">Cách ly</th><th class="num">Bản dư</th></tr></thead><tbody>
      ${fileNames
        .map((fn) => {
          const rawCnt = qualityReport.reconciliation.rawBySource[fn] ?? 0;
          const bf = qualityReport.byFile[fn] ?? { clean: 0, quarantine: 0, duplicates: 0 };
          return `<tr><td>${escapeHtml(sanitizeAuditText(fn))}</td><td class="num">${escapeHtml(fmtInt(rawCnt))}</td><td class="num">${escapeHtml(fmtInt(bf.clean))}</td><td class="num">${escapeHtml(fmtInt(bf.quarantine))}</td><td class="num">${escapeHtml(fmtInt(bf.duplicates))}</td></tr>`;
        })
        .join("")}
    </tbody><tfoot>
      <tr><th>Tổng cộng (tỷ lệ sạch ${escapeHtml(fmtPct(qualityReport.reconciliation.cleanRatio))})</th><th class="num">${escapeHtml(fmtInt(qualityReport.reconciliation.rawTotal))}</th><th class="num">${escapeHtml(fmtInt(qualityReport.reconciliation.clean))}</th><th class="num">${escapeHtml(fmtInt(qualityReport.reconciliation.quarantine))}</th><th class="num">${escapeHtml(fmtInt(qualityReport.reconciliation.duplicates))}</th></tr>
    </tfoot></table></div>
  </div>`;

  const allReasons = Object.keys(qualityReport.quarantineByReason).sort();
  const quarantineTable = `<div class="card">
    <h3>Lý do cách ly theo tệp</h3>
    <div class="table-wrap">${
      allReasons.length === 0
        ? `<p>Không có bản ghi nào bị cách ly.</p>`
        : `<table><thead><tr><th>Lý do cách ly</th>${fileNames
            .map((fn) => `<th class="num">${escapeHtml(sanitizeAuditText(fn))}</th>`)
            .join("")}<th class="num">Tổng</th></tr></thead><tbody>${allReasons
            .map(
              (reason) =>
                `<tr><td><code>${escapeHtml(sanitizeAuditText(reason))}</code></td>${fileNames
                  .map(
                    (fn) =>
                      `<td class="num">${escapeHtml(fmtInt(qualityReport.quarantineByReasonAndFile[fn]?.[reason] ?? 0))}</td>`
                  )
                  .join("")}<td class="num">${escapeHtml(fmtInt(qualityReport.quarantineByReason[reason] ?? 0))}</td></tr>`
            )
            .join("")}</tbody></table>`
    }</div>
  </div>`;

  const normTable = `<div class="card">
    <h3>Chuẩn hóa trước làm sạch</h3>
    <div class="table-wrap"><table><thead><tr><th>Tệp</th><th class="num">Ngày không ISO</th><th class="num">Số có dấu phẩy</th><th class="num">Mã thừa khoảng trắng</th><th class="num">Mã không viết hoa</th></tr></thead><tbody>${fileNames
      .map((fn) => {
        const n = prepOutput.before.normalization[fn];
        if (!n) return "";
        const sumComma = Object.values(n.numericWithComma).reduce((a, b) => a + b, 0);
        const sumWs = Object.values(n.codeWhitespace).reduce((a, b) => a + b, 0);
        const sumUpper = Object.values(n.codeNotUppercase).reduce((a, b) => a + b, 0);
        return `<tr><td>${escapeHtml(sanitizeAuditText(fn))}</td><td class="num">${escapeHtml(fmtInt(n.dateNotIso))}</td><td class="num">${escapeHtml(fmtInt(sumComma))}</td><td class="num">${escapeHtml(fmtInt(sumWs))}</td><td class="num">${escapeHtml(fmtInt(sumUpper))}</td></tr>`;
      })
      .join("")}</tbody></table></div>
  </div>`;

  const gatesTable = `<div class="card">
    <h3>Kết quả Gate 1 từng tệp và Gate 2</h3>
    <div class="table-wrap"><table><thead><tr><th>Tệp / Cổng</th><th>Trạng thái</th><th class="num">Số dòng</th><th class="num">Số cột chuẩn</th><th>Chi tiết / Cảnh báo</th></tr></thead><tbody>
      ${gate1Results
        .map(
          (g) =>
            `<tr><td>Gate 1 — ${escapeHtml(sanitizeAuditText(g.fileName))}</td><td><span class="badge ${g.ok ? "badge-ok" : "badge-fail"}">${g.ok ? "Đạt" : "Chặn"}</span></td><td class="num">${escapeHtml(fmtInt(g.rowCount))}</td><td class="num">${escapeHtml(fmtInt(g.mappedHeaders.length))}</td><td>${escapeHtml(sanitizeAuditText([...g.errors, ...g.warnings].join("; ") || "Đủ 12 cột bắt buộc, không lỗi cấu trúc"))}</td></tr>`
        )
        .join("")}
      <tr><td>Gate 2 — Ngưỡng sạch</td><td><span class="badge ${prepOutput.gate2.ok ? "badge-ok" : "badge-fail"}">${prepOutput.gate2.ok ? "Đạt" : "Chặn"}</span></td><td class="num">${escapeHtml(fmtInt(prepOutput.gate2.metrics.clean))}</td><td class="num">${escapeHtml(fmtInt(prepOutput.gate2.metrics.completedClean))} COMPLETED</td><td>Q3: ${escapeHtml(fmtInt(prepOutput.gate2.metrics.cleanByQuarter.Q3))}, Q4: ${escapeHtml(fmtInt(prepOutput.gate2.metrics.cleanByQuarter.Q4))}${prepOutput.gate2.warnings.length > 0 ? ` — ${escapeHtml(sanitizeAuditText(prepOutput.gate2.warnings.map((w) => w.code).join(", ")))}` : ""}</td></tr>
    </tbody></table></div>
  </div>`;

  const checkpointsTable = `<div class="card">
    <h3>Toàn bộ các chốt kiểm tra của Agent</h3>
    <div class="table-wrap"><table><thead><tr><th>Mã chốt</th><th>Bước</th><th>Mức độ</th><th>Kết quả</th><th>Chi tiết</th></tr></thead><tbody>${agent.checkpoints
      .map(
        (cp) =>
          `<tr><td><code>${escapeHtml(cp.id)}</code></td><td>${escapeHtml(cp.step)}</td><td>${escapeHtml(cp.severity)}</td><td><span class="badge ${cp.passed ? "badge-ok" : "badge-fail"}">${cp.passed ? "Đạt" : "Chưa đạt"}</span></td><td>${escapeHtml(sanitizeAuditText(cp.detail))}</td></tr>`
      )
      .join("")}</tbody></table></div>
  </div>`;

  const displayChecks: ReportCheckItem[] = preChecks.map((c) => {
    if (c.id === "R7") {
      return {
        ...c,
        detail: "Xác nhận sau khi kết xuất: không script, không liên kết ngoài, không chữ kỹ thuật cấm",
      };
    }
    if (c.id === "R8") {
      return {
        ...c,
        detail: "Xác nhận sau khi kết xuất: khớp đủ số tiền và tỷ lệ KPI của Agent",
      };
    }
    return c;
  });

  const selfChecksTable = `<div class="card">
    <h3>Đối soát trước khi xuất</h3>
    <div class="table-wrap"><table><thead><tr><th>Mã</th><th>Nội dung kiểm tra</th><th>Kết quả</th><th>Chi tiết</th></tr></thead><tbody>${displayChecks
      .map(
        (c) =>
          `<tr><td><code>${escapeHtml(c.id)}</code></td><td>${escapeHtml(c.name)}</td><td><span class="badge ${c.passed ? "badge-ok" : "badge-fail"}">${c.passed ? "Đạt" : "Không đạt"}</span></td><td>${escapeHtml(sanitizeAuditText(c.detail))}</td></tr>`
      )
      .join("")}</tbody></table></div>
  </div>`;

  // #phuong-phap
  const kpiDefsTable = `<div class="card">
    <h3>Từ điển 6 định nghĩa KPI chuẩn</h3>
    <div class="table-wrap"><table><thead><tr><th>Mã</th><th>Tên KPI</th><th>Công thức</th><th>Đơn vị</th><th>Mức dữ liệu</th><th>Tử số</th><th>Mẫu số</th><th>Khi mẫu số bằng 0</th><th>Ý nghĩa</th></tr></thead><tbody>${KPI_DEFINITIONS.map(
      (d) =>
        `<tr><td><code>${escapeHtml(displayText(d.id))}</code></td><td>${escapeHtml(displayText(d.name))}</td><td>${escapeHtml(displayText(d.formula))}</td><td>${escapeHtml(displayText(d.unit))}</td><td>${escapeHtml(displayText(d.dataLevel))}</td><td>${escapeHtml(displayText(d.numerator))}</td><td>${escapeHtml(displayText(d.denominator))}</td><td>${escapeHtml(displayText(d.zeroDenominator))}</td><td>${escapeHtml(displayText(d.meaning))}</td></tr>`
    ).join("")}</tbody></table></div>
  </div>`;

  const methodRulesCard = `<div class="card">
    <h3>Quy ước tính toán, giới hạn và nguồn diễn đạt AI</h3>
    <ul>
      <li><strong>Độ lệch chuẩn:</strong> độ lệch chuẩn mẫu (ddof=1, chia n−1) là giá trị chính; kèm ddof=0 để đối chiếu.</li>
      <li><strong>Phương pháp phân vị:</strong> nội suy tuyến tính vị trí (n−1)×p.</li>
      <li><strong>Chính sách ngoại lai:</strong> ${escapeHtml(edaOutput.outlierPolicy)}.</li>
      <li><strong>Phân kỳ Q3 và Q4:</strong> Q3 là tháng 07 đến 09 (2025-07..2025-09) và Q4 là tháng 10 đến 12 (2025-10..2025-12) lọc theo chuỗi tháng row.month, không dùng trường quarter.</li>
      <li><strong>Tỷ lệ trả lại:</strong> tính theo số giao dịch RETURNED chia tổng COMPLETED và RETURNED; CANCELLED không tính vào mẫu số.</li>
      <li><strong>Giới hạn phạm vi:</strong> Ở chế độ tải lên, bảng danh mục (units, items, parties), chỉ tiêu (targets.csv) và sự kiện (events.csv) vẫn lấy từ data_de03; kết quả chỉ mô tả thống kê, không suy ra quan hệ nhân quả; dữ liệu giả lập phục vụ thi, không dùng làm thông tin thực tế về doanh nghiệp.</li>
      <li><strong>Trạng thái AI:</strong> ${escapeHtml(getAiStatusSentence(bundle))}</li>
    </ul>
  </div>`;

  const html = [
    `<!DOCTYPE html>`,
    `<html lang="vi">`,
    `<head>`,
    `<meta charset="utf-8">`,
    `<meta name="viewport" content="width=device-width, initial-scale=1">`,
    `<title>Báo cáo phân tích Q3 so với Q4 năm 2025 — SỮA ĐỒNG XANH</title>`,
    `<style>${buildCss()}</style>`,
    `</head>`,
    `<body>`,
    `<div class="container">`,
    `<header class="report-header">`,
    `<div class="brand-row"><span class="brand-tag">SỮA ĐỒNG XANH</span><span class="badge badge-ok">Đạt ${escapeHtml(fmtInt(passedCp))}/${escapeHtml(fmtInt(totalCp))} chốt</span></div>`,
    `<h1>BÁO CÁO PHÂN TÍCH DOANH THU VÀ HÀNG TRẢ LẠI: QUÝ III SO VỚI QUÝ IV NĂM 2025</h1>`,
    `<div class="mock-banner">Dữ liệu giả lập phục vụ thi, không dùng làm thông tin thực tế về doanh nghiệp.</div>`,
    `<div class="meta-grid">`,
    `<p class="meta-item"><strong>Nguồn dữ liệu:</strong> ${escapeHtml(sanitizeAuditText(dataSourceText))}</p>`,
    `<p class="meta-item"><strong>Người lập:</strong> Data Analytics Agent (DA301, Đề 03)</p>`,
    `<p class="meta-item"><strong>Thời điểm tạo (UTC):</strong> ${escapeHtml(insightReport.generatedAt)}</p>`,
    `<p class="meta-item"><strong>Mã chạy:</strong> <code>${escapeHtml(agent.runId)}</code></p>`,
    `<p class="meta-item"><strong>Trạng thái kiểm tra:</strong> Đạt ${escapeHtml(fmtInt(passedCp))}/${escapeHtml(fmtInt(totalCp))} chốt</p>`,
    `<p class="meta-item"><strong>Khả dụng so sánh Q3/Q4:</strong> ${comparable ? "Đủ dữ liệu hai quý" : "Chưa đủ dữ liệu Q3 và Q4"}</p>`,
    `</div>`,
    warningsHtml,
    `</header>`,
    `<nav class="report-nav" aria-label="Điều hướng mục báo cáo">`,
    `<a href="#tong-quan">Tổng quan</a>`,
    `<a href="#doanh-thu">Doanh thu</a>`,
    `<a href="#hieu-qua">Hiệu quả &amp; Nhân tố</a>`,
    `<a href="#tra-lai">Trả lại</a>`,
    `<a href="#thong-ke">Thống kê EDA</a>`,
    `<a href="#insight">Insight &amp; Hành động</a>`,
    `<a href="#du-lieu">Chất lượng dữ liệu</a>`,
    `<a href="#phuong-phap">Phương pháp</a>`,
    `</nav>`,
    `<main>`,
    `<section id="tong-quan">`,
    `<h2>1. Tổng quan điều hành &amp; Chỉ số KPI</h2>`,
    `<div class="card"><h3>Tóm tắt điều hành ${execBadge}</h3><p>${escapeHtml(executiveSummary)}</p></div>`,
    `<div class="kpi-grid">${kpiCardsHtml}</div>`,
    progressHtml,
    c1Html,
    `</section>`,
    `<section id="doanh-thu">`,
    `<h2>2. Phân tích biến động doanh thu Q3 → Q4</h2>`,
    `<p class="kpi-meta">Lưu ý: mỗi chiều được phân rã riêng, không cộng các chiều với nhau.</p>`,
    c2Html,
    doanhThuCompareHtml,
    `</section>`,
    `<section id="hieu-qua">`,
    `<h2>3. Cơ cấu các chiều còn lại &amp; Nhân tố vận hành</h2>`,
    hieuQuaHtml,
    `</section>`,
    `<section id="tra-lai">`,
    `<h2>4. Tỷ lệ trả lại &amp; Kiểm định ý nghĩa thống kê</h2>`,
    traLaiHtml,
    `</section>`,
    `<section id="thong-ke">`,
    `<h2>5. Thống kê mô tả (EDA), Tương quan &amp; Ngoại lai</h2>`,
    edaMetricsCard,
    c11,
    c12,
    corrAndHypCard,
    outliersCard,
    `</section>`,
    `<section id="insight">`,
    `<h2>6. Insight trọng tâm &amp; Đề xuất hành động</h2>`,
    insightSectionHtml,
    `</section>`,
    `<section id="du-lieu">`,
    `<h2>7. Kiểm toán chất lượng dữ liệu &amp; Đối soát</h2>`,
    reconTable,
    quarantineTable,
    normTable,
    gatesTable,
    checkpointsTable,
    selfChecksTable,
    `</section>`,
    `<section id="phuong-phap">`,
    `<h2>8. Phương pháp tính toán, Quy ước &amp; Giới hạn</h2>`,
    kpiDefsTable,
    methodRulesCard,
    `</section>`,
    `</main>`,
    `<footer class="report-footer">Dùng Ctrl+P để in hoặc lưu thành PDF.</footer>`,
    `</div>`,
    `</body>`,
    `</html>`,
  ].join("\n");

  // Post-render self-check (throws ReportSelfCheckError on R7/R8 failure before returning HTML)
  buildReportChecks(bundle, html);

  return html;
}
