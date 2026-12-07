"use client";

import { Fragment } from "react";
import {
  fmtInt,
  fmtNum,
  fmtPct,
  fmtPP,
  fmtSignedPct,
} from "../lib/ui/format";
import type {
  AttributionResult,
  DecomposeDimension,
  DecomposeResult,
  KpiId,
  KpiSummary,
  ReturnDimension,
  RunState,
  SkillDiagnosisOutput,
  SkillKpiOutput,
} from "../lib/ui/types";
import {
  buildCategoryReturnRateChart,
  buildChannelQ4DonutChart,
  buildChannelShareStackedChart,
  buildKpiRevenueQ3Q4Chart,
  buildWaterfallDecomposeChart,
} from "./chartBuilders";
import { ChartCard } from "./ChartCard";
import { StopNoticeBanner } from "./StopNoticeBanner";

export interface AiRewriteUiState {
  enabled: boolean;
  loading: boolean;
  response: import("../lib/ui/types").AiInsightReportResponse | null;
  errorMessage: string | null;
}

interface KpiDiagnosisTabProps {
  runState: RunState;
  aiState: AiRewriteUiState;
  onToggleAi: (enable: boolean) => void;
  onUseRuleBased: () => void;
  onGoToData: () => void;
}

const DECOMP_ORDER: readonly { key: DecomposeDimension; label: string }[] = [
  { key: "category", label: "Ngành hàng" },
  { key: "channel", label: "Kênh" },
  { key: "region", label: "Vùng" },
  { key: "segment", label: "Phân khúc" },
];

const RETURN_ORDER: readonly { key: ReturnDimension; label: string }[] = [
  { key: "category", label: "Ngành hàng" },
  { key: "region", label: "Vùng" },
  { key: "channel", label: "Kênh" },
  { key: "segment", label: "Phân khúc" },
  { key: "leadGroup", label: "Nhóm thời gian giao" },
];

function getKpiNumericValue(
  id: KpiId,
  summary: KpiSummary
): number | null {
  switch (id) {
    case "revenue":
      return summary.revenue;
    case "grossProfit":
      return summary.grossProfit;
    case "grossMargin":
      return summary.grossMargin;
    case "aov":
      return summary.aov;
    case "targetAttainment":
      return summary.targetAttainment;
    case "returnRate":
      return summary.returnRate;
  }
}

function renderExecSummaryIcon(insightId: string) {
  if (insightId === "I1") {
    return (
      <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
        <path
          d="M3.5 14L8 9.5L11 12L16.5 6M13 6H16.5V9.5"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }
  if (insightId === "I2") {
    return (
      <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
        <path
          d="M4 16H16M6 13.5V9M10 13.5V5.5M14 13.5V7.5"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
        />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <path
        d="M10 3L16 5.5V9.8C16 13.4 13.5 16.2 10 17.2C6.5 16.2 4 13.4 4 9.8V5.5L10 3Z"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinejoin="round"
      />
      <path
        d="M7.5 10L9.3 11.8L12.8 8.3"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function formatKpiValue(id: KpiId, summary: KpiSummary): string {
  const val = summary[id];
  if (val === null) {
    return fmtPct(null);
  }
  if (id === "revenue" || id === "grossProfit" || id === "aov") {
    return `${fmtInt(val)} VNĐ`;
  }
  return fmtPct(val);
}

function formatKpiChange(
  id: KpiId,
  q3: KpiSummary,
  q4: KpiSummary
): string {
  const v3 = q3[id];
  const v4 = q4[id];
  if (v3 === null || v4 === null) {
    return fmtPct(null);
  }
  if (id === "revenue" || id === "grossProfit") {
    const diff = v4 - v3;
    const pct = v3 === 0 ? null : diff / v3;
    return `${fmtInt(diff)} VNĐ (${fmtSignedPct(pct)})`;
  }
  if (id === "aov") {
    const pct = v3 === 0 ? null : (v4 - v3) / v3;
    return fmtSignedPct(pct);
  }
  return fmtPP(v4 - v3);
}

function getKpiCardDelta(
  id: KpiId,
  q3: KpiSummary,
  q4: KpiSummary
): {
  arrow: string;
  label: string;
  tone: "good" | "bad" | "neutral";
} {
  const v3 = q3[id];
  const v4 = q4[id];
  if (v3 === null || v4 === null) {
    return { arrow: "—", label: fmtPct(null), tone: "neutral" };
  }

  const diff = v4 - v3;
  const isZero = Math.abs(diff) < 1e-12;
  const arrow = isZero ? "→" : diff > 0 ? "↑" : "↓";

  let tone: "good" | "bad" | "neutral" = "neutral";
  if (!isZero) {
    if (id === "returnRate") {
      tone = diff > 0 ? "bad" : "good";
    } else {
      tone = diff < 0 ? "bad" : "good";
    }
  }

  let label: string;
  if (id === "revenue" || id === "grossProfit" || id === "aov") {
    const pct = v3 === 0 ? null : diff / v3;
    label = pct !== null ? fmtSignedPct(pct) : `${fmtInt(diff)} VNĐ`;
  } else {
    label = fmtPP(diff);
  }

  return { arrow, label, tone };
}

function DecomposeCard({
  label,
  decomp,
}: {
  label: string;
  decomp: DecomposeResult;
}) {
  return (
    <div className="card">
      <h3>Phân rã doanh thu Q3 → Q4 theo {label}</h3>
      {!decomp.comparable && decomp.message && (
        <div
          className="notice-banner notice-banner--warn"
          style={{ marginBottom: 10 }}
        >
          {decomp.message}
        </div>
      )}
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Nhóm</th>
              <th className="num">Q3 (VNĐ)</th>
              <th className="num">Q4 (VNĐ)</th>
              <th className="num">Chênh lệch (VNĐ)</th>
              <th className="num">% thay đổi</th>
              <th className="num">Tỷ trọng chênh lệch</th>
            </tr>
          </thead>
          <tbody>
            {decomp.groups.map((g) => (
              <tr key={g.group}>
                <td>
                  <strong>{g.group}</strong>
                </td>
                <td className="num">{fmtInt(g.q3Revenue)}</td>
                <td className="num">{fmtInt(g.q4Revenue)}</td>
                <td className="num">{fmtInt(g.delta)}</td>
                <td className="num">{fmtSignedPct(g.pctChange)}</td>
                <td className="num">{fmtPct(g.shareOfTotalDelta)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <th>Tổng cộng</th>
              <th className="num">{fmtInt(decomp.totalQ3)}</th>
              <th className="num">{fmtInt(decomp.totalQ4)}</th>
              <th className="num">{fmtInt(decomp.totalDelta)}</th>
              <th className="num">{fmtSignedPct(decomp.pctChangeTotal)}</th>
              <th className="num">
                {decomp.totalDelta === 0 ? fmtPct(null) : fmtPct(1)}
              </th>
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  );
}

function AttributionCard({
  label,
  attr,
}: {
  label: string;
  attr: AttributionResult;
}) {
  return (
    <div className="card">
      <h3>Tỷ lệ trả lại &amp; kiểm định hai tỷ lệ theo {label}</h3>
      {!attr.comparable && attr.message && (
        <div
          className="notice-banner notice-banner--warn"
          style={{ marginBottom: 10 }}
        >
          {attr.message}
        </div>
      )}
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Nhóm</th>
              <th className="num">Q3</th>
              <th className="num">Q4</th>
              <th className="num">Đóng góp</th>
              <th className="num">Hiệu ứng tỷ lệ</th>
              <th className="num">Hiệu ứng cơ cấu</th>
              <th className="num">p-value</th>
              <th>Ý nghĩa 5%</th>
            </tr>
          </thead>
          <tbody>
            {attr.groups.map((g) => (
              <tr key={g.group}>
                <td>
                  <strong>{g.group}</strong>
                </td>
                <td className="num">{fmtPct(g.r3)}</td>
                <td className="num">{fmtPct(g.r4)}</td>
                <td className="num">
                  {fmtPP(
                    g.contributionPP !== null ? g.contributionPP / 100 : null
                  )}
                </td>
                <td className="num">
                  {fmtPP(g.rateEffectPP !== null ? g.rateEffectPP / 100 : null)}
                </td>
                <td className="num">
                  {fmtPP(g.mixEffectPP !== null ? g.mixEffectPP / 100 : null)}
                </td>
                <td className="num">{fmtNum(g.test.pValue, 4)}</td>
                <td>
                  <span
                    className={
                      g.significantAt5pct
                        ? "badge badge-warn"
                        : "badge badge-neutral"
                    }
                  >
                    {g.significantAt5pct ? "Có" : "Không"}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function KpiDiagnosisTab({
  runState,
  aiState,
  onToggleAi,
  onUseRuleBased,
  onGoToData,
}: KpiDiagnosisTabProps) {
  const agent = runState.agent;

  if (!agent) {
    if (runState.status === "stopped" && runState.stopInfo) {
      return (
        <section id="panel-kpi" role="tabpanel" aria-labelledby="tab-kpi">
          <div className="card">
            <h2>KPI &amp; Chẩn đoán biến động</h2>
            <StopNoticeBanner
              code={runState.stopInfo.code}
              message={runState.stopInfo.message}
            />
            <div className="btn-row">
              <button
                type="button"
                className="btn btn-secondary"
                onClick={onGoToData}
              >
                Đi tới tab Dữ liệu
              </button>
            </div>
          </div>
        </section>
      );
    }

    return (
      <section id="panel-kpi" role="tabpanel" aria-labelledby="tab-kpi">
        <div className="card">
          <h2>KPI &amp; Chẩn đoán biến động</h2>
          {runState.status === "running" ? (
            <div className="skeleton-running-panel" aria-live="polite">
              <div className="notice-banner notice-banner--info" style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <span className="spinner" aria-hidden="true" />
                <span>Đang tính chỉ số KPI và phân rã Q3 → Q4...</span>
              </div>
              <div className="skeleton-grid" aria-hidden="true">
                <div className="skeleton-box" />
                <div className="skeleton-box" />
                <div className="skeleton-box" />
              </div>
            </div>
          ) : (
            <div className="notice-banner notice-banner--info">
              Chạy Agent ở tab Dữ liệu để xem kết quả.
            </div>
          )}
          <div className="btn-row">
            <button
              type="button"
              className="btn btn-secondary"
              onClick={onGoToData}
            >
              Đi tới tab Dữ liệu
            </button>
          </div>
        </div>
      </section>
    );
  }

  const kpiStep = agent.steps.find((s) => s.skillId === "skill_kpi");
  const diagStep = agent.steps.find((s) => s.skillId === "skill_diagnosis");
  const kpiOutput = (kpiStep?.output as SkillKpiOutput | null) ?? null;
  const diagOutput =
    (diagStep?.output as SkillDiagnosisOutput | null) ?? null;

  if (!kpiOutput || !diagOutput) {
    return (
      <section id="panel-kpi" role="tabpanel" aria-labelledby="tab-kpi">
        <div className="card">
          <h2>KPI &amp; Chẩn đoán biến động</h2>
          {runState.stopInfo ? (
            <StopNoticeBanner
              code={runState.stopInfo.code}
              message={runState.stopInfo.message}
            />
          ) : (
            <div className="notice-banner notice-banner--info">
              Chưa có dữ liệu KPI và chẩn đoán.
            </div>
          )}
          <div className="btn-row">
            <button
              type="button"
              className="btn btn-secondary"
              onClick={onGoToData}
            >
              Đi tới tab Dữ liệu
            </button>
          </div>
        </div>
      </section>
    );
  }

  const { q3, q4, year2025 } = kpiOutput.kpis;
  const baseAttr = diagOutput.attribution.category;
  const isComparable = diagOutput.headlineFacts.comparable;
  const c1Svg = isComparable
    ? buildKpiRevenueQ3Q4Chart(q3.revenue, q4.revenue)
    : null;
  const c5Svg = isComparable
    ? buildWaterfallDecomposeChart(
        diagOutput.decomposition.category,
        "Ngành hàng"
      )
    : null;
  const c4Svg = isComparable
    ? buildChannelShareStackedChart(diagOutput.decomposition.channel)
    : null;
  const c4DonutSvg = isComparable
    ? buildChannelQ4DonutChart(diagOutput.decomposition.channel)
    : null;
  const c6Svg = isComparable
    ? buildWaterfallDecomposeChart(diagOutput.decomposition.channel, "Kênh")
    : null;
  const c10Svg = isComparable
    ? buildCategoryReturnRateChart(diagOutput.attribution.category)
    : null;

  const activeAi =
    aiState.enabled && aiState.response ? aiState.response : null;
  const activeInsights = activeAi
    ? activeAi.insights
    : runState.insights?.insights ?? [];
  const activeActions = activeAi
    ? activeAi.actions
    : runState.insights?.actions ?? [];

  const naReasonsAll = [
    ...q3.naReasons.map((r) => `Q3: ${r}`),
    ...q4.naReasons.map((r) => `Q4: ${r}`),
    ...year2025.naReasons.map((r) => `Cả năm 2025: ${r}`),
  ];

  const totalDeltaTone =
    diagOutput.headlineFacts.totalDelta < 0
      ? "bad"
      : diagOutput.headlineFacts.totalDelta > 0
        ? "good"
        : "neutral";
  const returnDeltaTone =
    baseAttr.deltaTotalPP !== null && baseAttr.deltaTotalPP > 0
      ? "bad"
      : baseAttr.deltaTotalPP !== null && baseAttr.deltaTotalPP < 0
        ? "good"
        : "neutral";

  return (
    <section id="panel-kpi" role="tabpanel" aria-labelledby="tab-kpi">
      {activeInsights.length > 0 && (
        <div className="exec-summary-wrap">
          <div className="card exec-summary-card">
            <div className="exec-summary-head">
              <h2>Kết luận điều hành</h2>
              <span
                className={
                  activeAi && activeAi.generatedBy === "gemini"
                    ? "badge badge-info"
                    : "badge badge-neutral"
                }
              >
                {activeAi && activeAi.generatedBy === "gemini"
                  ? "AI viết lại"
                  : "Bản phân tích theo luật"}
              </span>
            </div>
            <ul className="exec-summary-list">
              {activeInsights.slice(0, 3).map((ins) => (
                <li key={ins.id} className="exec-summary-item">
                  <span className="exec-summary-icon" aria-hidden="true">
                    {renderExecSummaryIcon(ins.id)}
                  </span>
                  <div className="exec-summary-body">
                    <span className="badge badge-neutral exec-summary-id">
                      {ins.id}
                    </span>
                    <span className="exec-summary-headline">
                      {ins.headline}
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}

      <div className="card">
        <h2>Chỉ số KPI theo kỳ (Q3, Q4 và Cả năm 2025)</h2>

        <div className="kpi-card-grid">
          {kpiOutput.definitions.map((def) => {
            const delta = getKpiCardDelta(def.id, q3, q4);
            const val3 = getKpiNumericValue(def.id, q3);
            const val4 = getKpiNumericValue(def.id, q4);
            const maxVal =
              val3 !== null &&
              val4 !== null &&
              Number.isFinite(val3) &&
              Number.isFinite(val4)
                ? Math.max(Math.abs(val3), Math.abs(val4))
                : 0;
            const w3 =
              maxVal > 0 && val3 !== null
                ? Math.max(4, (Math.abs(val3) / maxVal) * 100)
                : null;
            const w4 =
              maxVal > 0 && val4 !== null
                ? Math.max(4, (Math.abs(val4) / maxVal) * 100)
                : null;
            const attainmentPct =
              def.id === "targetAttainment" &&
              typeof q4.targetAttainment === "number" &&
              Number.isFinite(q4.targetAttainment)
                ? Math.min(100, Math.max(0, q4.targetAttainment * 100))
                : null;

            return (
              <div key={def.id} className="kpi-highlight-card">
                <div className="kpi-highlight-head">
                  <span className="kpi-highlight-title">{def.name}</span>
                  <span className="kpi-period-pill">Q4 2025</span>
                </div>
                <div className="kpi-highlight-value">
                  {formatKpiValue(def.id, q4)}
                </div>
                <div className={`kpi-delta-row kpi-delta--${delta.tone}`}>
                  <span aria-hidden="true">{delta.arrow}</span>
                  <span>{delta.label}</span>
                  <span
                    className="muted"
                    style={{ fontWeight: 500, fontSize: "13px" }}
                  >
                    (so với Q3)
                  </span>
                </div>
                {w3 !== null && w4 !== null && (
                  <div className="kpi-mini-compare" aria-hidden="true">
                    <div className="kpi-mini-row">
                      <span className="kpi-mini-label">Q3</span>
                      <span className="kpi-mini-track">
                        <span
                          className="kpi-mini-fill kpi-mini-fill--q3"
                          style={{ width: `${w3.toFixed(1)}%` }}
                        />
                      </span>
                    </div>
                    <div className="kpi-mini-row">
                      <span className="kpi-mini-label">Q4</span>
                      <span className="kpi-mini-track">
                        <span
                          className={`kpi-mini-fill kpi-mini-fill--q4 kpi-mini-fill--${delta.tone}`}
                          style={{ width: `${w4.toFixed(1)}%` }}
                        />
                      </span>
                    </div>
                  </div>
                )}
                {def.id === "targetAttainment" && attainmentPct !== null && (
                  <div className="kpi-progress-wrap">
                    <div
                      className="kpi-progress-track"
                      role="progressbar"
                      aria-valuenow={Math.round(attainmentPct)}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-label="Tiến độ hoàn thành chỉ tiêu Q4"
                    >
                      <div
                        className="kpi-progress-fill"
                        style={{ width: `${attainmentPct.toFixed(1)}%` }}
                      />
                    </div>
                    <div className="kpi-progress-caption">
                      Q3: {formatKpiValue(def.id, q3)} · Cả năm 2025:{" "}
                      {formatKpiValue(def.id, year2025)}
                    </div>
                  </div>
                )}
                {def.id !== "targetAttainment" && (
                  <div className="kpi-progress-caption">
                    Q3: {formatKpiValue(def.id, q3)} · Cả năm:{" "}
                    {formatKpiValue(def.id, year2025)}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {isComparable && (
          <ChartCard
            code="Biểu đồ 1"
            title="Tổng doanh thu ghi nhận Q3 so với Q4 năm 2025"
            question="Tổng quy mô doanh thu ghi nhận thay đổi bao nhiêu giữa Q3 và Q4?"
            svgHtml={c1Svg}
            className="chart-subcard"
          />
        )}

        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Chỉ số KPI</th>
                <th className="num">Q3</th>
                <th className="num">Q4</th>
                <th className="num">Cả năm 2025</th>
                <th className="num">Thay đổi Q3 → Q4</th>
              </tr>
            </thead>
            <tbody>
              {kpiOutput.definitions.map((def) => {
                const delta = getKpiCardDelta(def.id, q3, q4);
                return (
                  <tr key={def.id}>
                    <td>
                      <strong>{def.name}</strong>
                      <div className="muted" style={{ fontSize: "12.5px" }}>
                        <code>{def.id}</code>
                      </div>
                    </td>
                    <td className="num">{formatKpiValue(def.id, q3)}</td>
                    <td className="num">{formatKpiValue(def.id, q4)}</td>
                    <td className="num">{formatKpiValue(def.id, year2025)}</td>
                    <td className={`num kpi-delta--${delta.tone}`} style={{ fontWeight: 600 }}>
                      {formatKpiChange(def.id, q3, q4)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {naReasonsAll.length > 0 && (
          <div
            className="notice-banner notice-banner--warn"
            style={{ marginTop: 12 }}
          >
            <strong>Giải thích chỉ số không tính được:</strong>
            <ul style={{ margin: "6px 0 0", paddingLeft: 18 }}>
              {naReasonsAll.map((reason, idx) => (
                <li key={idx}>{reason}</li>
              ))}
            </ul>
          </div>
        )}
      </div>

      <div className="card">
        <h3>Tổng quan chẩn đoán biến động Q3 → Q4</h3>
        <div className="summary-grid">
          <div className="summary-box">
            <div className="summary-label">Chênh lệch doanh thu Q3 → Q4</div>
            <div className={`summary-value kpi-delta--${totalDeltaTone}`}>
              {fmtInt(diagOutput.headlineFacts.totalDelta)} VNĐ
            </div>
            <div className={`kpi-delta--${totalDeltaTone}`} style={{ fontSize: "13px", fontWeight: 700, marginTop: 4 }}>
              {diagOutput.headlineFacts.totalDelta < 0 ? "↓ " : diagOutput.headlineFacts.totalDelta > 0 ? "↑ " : ""}
              {fmtSignedPct(diagOutput.decomposition.category.pctChangeTotal)}
            </div>
          </div>
          <div className="summary-box">
            <div className="summary-label">Tỷ lệ trả lại (Q3 → Q4)</div>
            <div className="summary-value">
              {fmtPct(baseAttr.rate3)} → {fmtPct(baseAttr.rate4)}
            </div>
            <div className={`kpi-delta--${returnDeltaTone}`} style={{ fontSize: "13px", fontWeight: 700, marginTop: 4 }}>
              {baseAttr.deltaTotalPP !== null && baseAttr.deltaTotalPP > 0 ? "↑ " : baseAttr.deltaTotalPP !== null && baseAttr.deltaTotalPP < 0 ? "↓ " : ""}
              {fmtPP(
                baseAttr.deltaTotalPP !== null
                  ? baseAttr.deltaTotalPP / 100
                  : null
              )}
            </div>
          </div>
          <div className="summary-box">
            <div className="summary-label">Kiểm định z tổng thể (p-value)</div>
            <div className="summary-value">
              {fmtNum(baseAttr.overallTest.pValue, 4)}
            </div>
            <div className="muted" style={{ fontSize: "12.5px", marginTop: 4 }}>
              {baseAttr.overallTest.pValue !== null &&
              baseAttr.overallTest.pValue < 0.05
                ? "Đạt ý nghĩa thống kê 5%"
                : "Chưa đạt ý nghĩa thống kê 5%"}
            </div>
          </div>
        </div>
        <div
          className="notice-banner notice-banner--info"
          style={{ marginTop: 12 }}
        >
          Mỗi chiều phân rã (ngành hàng, kênh, vùng, phân khúc) được tính và
          đối soát độc lập; không cộng dồn chênh lệch giữa các chiều.
        </div>
      </div>

      {DECOMP_ORDER.map(({ key, label }) => (
        <Fragment key={key}>
          {isComparable &&
            key === "category" &&
            diagOutput.decomposition.category.comparable && (
              <ChartCard
                code="Biểu đồ 2"
                title="Phân rã thác nước chênh lệch Q3 → Q4 theo ngành hàng"
                question="Mỗi ngành hàng đóng góp bao nhiêu vào chênh lệch doanh thu Q3 → Q4?"
                svgHtml={c5Svg}
              />
            )}
          {isComparable &&
            key === "channel" &&
            diagOutput.decomposition.channel.comparable && (
              <>
                <ChartCard
                  code="Biểu đồ 3"
                  title="Cơ cấu doanh thu theo kênh Q3 và Q4"
                  question="Cơ cấu đóng góp doanh thu của các kênh bán hàng thay đổi ra sao giữa Q3 và Q4?"
                  svgHtml={c4Svg}
                />
                <ChartCard
                  code="Biểu đồ 4"
                  title="Cơ cấu doanh thu Q4 theo kênh"
                  question="Tỷ trọng đóng góp doanh thu Q4 năm 2025 phân bổ ra sao giữa các kênh?"
                  svgHtml={c4DonutSvg}
                  sourceNote="Nguồn: bảng phân rã theo kênh"
                />
                <ChartCard
                  code="Biểu đồ 5"
                  title="Phân rã thác nước chênh lệch Q3 → Q4 theo kênh"
                  question="Mỗi kênh bán hàng đóng góp bao nhiêu vào chênh lệch doanh thu Q3 → Q4?"
                  svgHtml={c6Svg}
                />
              </>
            )}
          <DecomposeCard
            label={label}
            decomp={diagOutput.decomposition[key]}
          />
        </Fragment>
      ))}

      {RETURN_ORDER.map(({ key, label }) => (
        <Fragment key={key}>
          {isComparable &&
            key === "category" &&
            diagOutput.attribution.category.comparable && (
              <ChartCard
                code="Biểu đồ 6"
                title="Tỷ lệ trả lại theo ngành hàng Q3 và Q4"
                question="Tỷ lệ đơn RETURNED trên tổng COMPLETED + RETURNED của từng ngành hàng đổi ra sao?"
                svgHtml={c10Svg}
              />
            )}
          <AttributionCard
            label={label}
            attr={diagOutput.attribution[key]}
          />
        </Fragment>
      ))}

      <div className="card">
        <div className="ai-toolbar">
          <div>
            <h2 style={{ marginBottom: 4 }}>Insight &amp; Đề xuất hành động</h2>
            <p className="muted" style={{ margin: 0, fontSize: "13.5px" }}>
              Nguồn hiện tại:{" "}
              <strong>
                {activeAi?.generatedBy === "gemini"
                  ? "AI diễn đạt lại (Gemini)"
                  : "Bản phân tích theo luật (rule-based)"}
              </strong>
            </p>
          </div>

          <div className="ai-controls">
            <label className="toggle-switch">
              <input
                type="checkbox"
                checked={aiState.enabled}
                disabled={aiState.loading}
                onChange={(e) => onToggleAi(e.target.checked)}
              />
              <span>Dùng AI viết lại lời văn</span>
            </label>

            {(aiState.enabled || aiState.response !== null) && (
              <button
                type="button"
                className="btn btn-secondary"
                disabled={aiState.loading}
                onClick={onUseRuleBased}
              >
                Dùng bản rule-based
              </button>
            )}
          </div>
        </div>

        {aiState.loading && (
          <div
            className="notice-banner notice-banner--info"
            style={{ marginTop: 12, display: "flex", alignItems: "center", gap: 10 }}
          >
            <span className="spinner" aria-hidden="true" />
            <span>
              Đang gọi Gemini viết lại lời văn và kiểm tra đối soát số liệu…
            </span>
          </div>
        )}

        {aiState.errorMessage && (
          <div
            className="notice-banner notice-banner--warn"
            style={{ marginTop: 12 }}
          >
            <strong>Thông báo AI:</strong> {aiState.errorMessage}
          </div>
        )}

        {activeAi && (
          <div
            className={`notice-banner ${
              activeAi.ai.status === "used"
                ? "notice-banner--ok"
                : "notice-banner--warn"
            }`}
            style={{ marginTop: 12 }}
          >
            {activeAi.ai.status === "used" ? (
              <>
                <p style={{ margin: "0 0 6px", fontWeight: 700 }}>
                  Trạng thái AI: Đã áp dụng (used) — mô hình{" "}
                  <code>{activeAi.ai.model ?? "Gemini"}</code> (thử{" "}
                  {fmtInt(activeAi.ai.attempts)} lần).
                </p>
                <p style={{ margin: 0 }}>
                  <strong>Tóm tắt điều hành:</strong>{" "}
                  {activeAi.executiveSummary}
                </p>
              </>
            ) : activeAi.ai.status === "not_configured" ? (
              <p style={{ margin: 0 }}>
                <strong>Trạng thái AI:</strong> Chưa cấu hình khóa hoặc mô hình
                Gemini (<code>not_configured</code>) — hệ thống tiếp tục hiển
                thị đầy đủ bản phân tích theo luật (rule-based).
              </p>
            ) : activeAi.ai.status === "failed_fallback" ? (
              <p style={{ margin: 0 }}>
                <strong>Trạng thái AI:</strong> Không dùng được AI (
                <code>failed_fallback</code>
                {activeAi.ai.errorCode ? `, mã ${activeAi.ai.errorCode}` : ""}
                ) — đã tự động giữ bản phân tích theo luật (rule-based).
              </p>
            ) : (
              <p style={{ margin: 0 }}>
                <strong>Trạng thái AI:</strong> Bỏ qua bước AI (
                <code>skipped</code>) — giữ nguyên bản theo luật (rule-based).
              </p>
            )}
          </div>
        )}

        {activeInsights.length === 0 ? (
          <div
            className="notice-banner notice-banner--info"
            style={{ marginTop: 12 }}
          >
            Chưa có dữ liệu insight.
          </div>
        ) : (
          <div style={{ marginTop: 14 }}>
            {activeInsights.map((ins) => (
              <article key={ins.id} className="insight-card">
                <div className="insight-card-head">
                  <span className="badge badge-neutral">
                    {ins.id} — {ins.category}
                  </span>
                  {activeAi?.provenance?.insights[ins.id]?.headline ===
                    "gemini" && (
                    <span className="badge badge-ok">AI diễn đạt lại</span>
                  )}
                </div>
                <h4 style={{ margin: "6px 0 6px", color: "var(--navy)" }}>
                  {ins.headline}
                </h4>
                <p style={{ margin: "0 0 8px" }}>{ins.finding}</p>
                {ins.evidence.length > 0 && (
                  <ul style={{ margin: "0 0 8px", paddingLeft: 18 }}>
                    {ins.evidence.map((ev, i) => (
                      <li key={i}>{ev}</li>
                    ))}
                  </ul>
                )}
                <p style={{ margin: "0 0 6px" }}>
                  <strong>Ý nghĩa nghiệp vụ:</strong> {ins.businessMeaning}
                </p>
                {ins.nextChecks.length > 0 && (
                  <p style={{ margin: "0 0 6px" }}>
                    <strong>Kiểm tra tiếp:</strong> {ins.nextChecks.join(" ")}
                  </p>
                )}
                <p
                  className="muted"
                  style={{ margin: 0, fontSize: "13px" }}
                >
                  <strong>Giới hạn:</strong> {ins.limitation}
                </p>
              </article>
            ))}
          </div>
        )}

        {activeActions.length > 0 && (
          <div style={{ marginTop: 16 }}>
            <h3>Đề xuất hành động</h3>
            {activeActions.map((act) => (
              <article key={act.id} className="insight-card">
                <div className="insight-card-head">
                  <span className="badge badge-neutral">{act.id}</span>
                  {activeAi?.provenance?.actions[act.id]?.title ===
                    "gemini" && (
                    <span className="badge badge-ok">AI diễn đạt lại</span>
                  )}
                </div>
                <h4 style={{ margin: "6px 0 6px", color: "var(--navy)" }}>
                  {act.title}
                </h4>
                <p style={{ margin: "0 0 6px", fontSize: "13.5px" }}>
                  <strong>Đơn vị phụ trách:</strong> {act.owner} |{" "}
                  <strong>Đối tượng:</strong> {act.audience}
                </p>
                <ul style={{ margin: "0 0 8px", paddingLeft: 18 }}>
                  {act.how.map((stepText, idx) => (
                    <li key={idx}>{stepText}</li>
                  ))}
                </ul>
                {act.kpi.length > 0 && (
                  <p style={{ margin: "0 0 6px", fontSize: "13.5px" }}>
                    <strong>KPI theo dõi:</strong> {act.kpi.join("; ")}
                  </p>
                )}
                <p
                  className="muted"
                  style={{ margin: 0, fontSize: "13px" }}
                >
                  <strong>Tham chiếu:</strong> {act.evidenceRefs.join(", ")} |{" "}
                  <strong>Giới hạn:</strong> {act.limitation}
                </p>
              </article>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
