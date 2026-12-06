"use client";

import { fmtAuto, fmtInt, fmtNum, fmtPct } from "../lib/ui/format";
import type { EdaResult, HistogramBin, RunState } from "../lib/ui/types";
import {
  buildMonthlyRevenueLineChart,
  CHART_SOURCE_NOTE,
} from "./chartBuilders";
import { ChartCard } from "./ChartCard";
import { StopNoticeBanner } from "./StopNoticeBanner";

interface EdaTabProps {
  runState: RunState;
  onGoToData: () => void;
}

function HistogramSvg({ bins }: { bins: readonly HistogramBin[] }) {
  if (bins.length === 0) {
    return (
      <div className="notice-banner notice-banner--info">Chưa có dữ liệu</div>
    );
  }

  const maxCount = Math.max(...bins.map((b) => b.count), 1);
  const width = 760;
  const height = 304;
  const padLeft = 56;
  const padRight = 18;
  const padTop = 34;
  const padBottom = 72;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;
  const slotW = plotW / bins.length;
  const barW = Math.max(16, slotW * 0.68);

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className="histogram-svg"
      role="img"
      aria-label="Biểu đồ histogram phân bố doanh thu giao dịch COMPLETED"
    >
      <title>Phân bố doanh thu mỗi giao dịch COMPLETED</title>
      <desc>Biểu đồ histogram 9 khoảng giá trị doanh thu mỗi giao dịch COMPLETED</desc>
      <text x={padLeft} y={18} fontSize="11" fill="#4B5563">
        Số giao dịch COMPLETED
      </text>
      <text
        x={padLeft + plotW / 2}
        y={height - 10}
        textAnchor="middle"
        fontSize="11"
        fill="#4B5563"
      >
        Khoảng giá trị doanh thu mỗi giao dịch (VNĐ)
      </text>
      {[0, 0.25, 0.5, 0.75, 1].map((frac) => {
        const y = padTop + plotH * (1 - frac);
        const tickVal = Math.round(maxCount * frac);
        return (
          <g key={frac}>
            <line
              x1={padLeft}
              y1={y}
              x2={width - padRight}
              y2={y}
              stroke="#E5E7EB"
              strokeWidth={1}
            />
            <text
              x={padLeft - 8}
              y={y + 4}
              textAnchor="end"
              fontSize="11"
              fill="#4B5563"
            >
              {fmtInt(tickVal)}
            </text>
          </g>
        );
      })}
      <line
        x1={padLeft}
        y1={padTop + plotH}
        x2={width - padRight}
        y2={padTop + plotH}
        stroke="#0F294A"
        strokeWidth={1.2}
      />
      {bins.map((bin, idx) => {
        const barH = (bin.count / maxCount) * plotH;
        const x = padLeft + idx * slotW + (slotW - barW) / 2;
        const y = padTop + plotH - barH;
        const centerX = x + barW / 2;
        return (
          <g key={bin.label}>
            <rect
              x={x}
              y={y}
              width={barW}
              height={Math.max(0, barH)}
              rx={3}
              fill="#134287"
            />
            <text
              x={centerX}
              y={Math.max(14, y - 5)}
              textAnchor="middle"
              fontSize="10.5"
              fontWeight="600"
              fill="#0F294A"
            >
              {fmtInt(bin.count)}
            </text>
            <text
              x={centerX}
              y={padTop + plotH + 18}
              textAnchor="middle"
              fontSize="10.5"
              fill="#374151"
            >
              {bin.label}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

export function EdaTab({ runState, onGoToData }: EdaTabProps) {
  const agent = runState.agent;

  if (!agent) {
    if (runState.status === "stopped" && runState.stopInfo) {
      return (
        <section id="panel-eda" role="tabpanel" aria-labelledby="tab-eda">
          <div className="card">
            <h2>Khám phá dữ liệu (EDA)</h2>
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
      <section id="panel-eda" role="tabpanel" aria-labelledby="tab-eda">
        <div className="card">
          <h2>Khám phá dữ liệu (EDA)</h2>
          {runState.status === "running" ? (
            <div className="skeleton-running-panel" aria-live="polite">
              <div className="notice-banner notice-banner--info" style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <span className="spinner" aria-hidden="true" />
                <span>Đang tính thống kê EDA và phân bố doanh thu...</span>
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

  const edaStep = agent.steps.find((s) => s.skillId === "skill_eda");
  const eda = (edaStep?.output as EdaResult | null) ?? null;
  const edaExp = runState.insights?.metricExplanations?.eda ?? null;

  if (!eda) {
    return (
      <section id="panel-eda" role="tabpanel" aria-labelledby="tab-eda">
        <div className="card">
          <h2>Khám phá dữ liệu (EDA)</h2>
          {runState.stopInfo ? (
            <StopNoticeBanner
              code={runState.stopInfo.code}
              message={runState.stopInfo.message}
            />
          ) : (
            <div className="notice-banner notice-banner--info">
              Chưa có dữ liệu EDA từ lượt chạy hiện tại.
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

  const s = eda.summary;
  const corr = eda.correlation;

  return (
    <section id="panel-eda" role="tabpanel" aria-labelledby="tab-eda">
      <div className="card">
        <h2>Thống kê mô tả doanh thu giao dịch COMPLETED</h2>
        <div className="summary-grid">
          <div className="summary-box" style={{ borderTopColor: "var(--blue)" }}>
            <div className="summary-label">Số giao dịch COMPLETED (n)</div>
            <div className="summary-value">{fmtInt(s.n)}</div>
          </div>
          <div className="summary-box" style={{ borderTopColor: "var(--navy)" }}>
            <div className="summary-label">Trung bình (mean)</div>
            <div className="summary-value">
              {s.mean !== null ? `${fmtInt(s.mean)} VNĐ` : "không tính được"}
            </div>
          </div>
          <div className="summary-box" style={{ borderTopColor: "var(--sky)" }}>
            <div className="summary-label">Trung vị (median)</div>
            <div className="summary-value">
              {s.median !== null
                ? `${fmtAuto(s.median)} VNĐ`
                : "không tính được"}
            </div>
          </div>
          <div className="summary-box">
            <div className="summary-label">Độ lệch chuẩn (ddof=1)</div>
            <div className="summary-value">
              {s.stdDdof1 !== null
                ? `${fmtInt(s.stdDdof1)} VNĐ`
                : "không tính được"}
            </div>
            <div className="muted" style={{ fontSize: "12.5px", marginTop: 4 }}>
              ddof=0:{" "}
              {s.stdDdof0 !== null
                ? `${fmtInt(s.stdDdof0)} VNĐ`
                : "không tính được"}
            </div>
          </div>
          <div className="summary-box">
            <div className="summary-label">P25 / P75 (IQR)</div>
            <div className="summary-value" style={{ fontSize: "14.5px" }}>
              {fmtAuto(s.p25)} / {fmtAuto(s.p75)} VNĐ
            </div>
            <div className="muted" style={{ fontSize: "12.5px", marginTop: 4 }}>
              IQR: {fmtAuto(s.iqr)} VNĐ
            </div>
          </div>
          <div
            className="summary-box"
            style={{
              borderTopColor:
                s.nAboveUpperFence > 0 ? "var(--orange)" : "var(--green)",
            }}
          >
            <div className="summary-label">Ngưỡng ngoại lai trên &amp; số lượng</div>
            <div className="summary-value" style={{ fontSize: "14.5px" }}>
              {s.upperFence !== null
                ? `${fmtAuto(s.upperFence)} VNĐ`
                : "không tính được"}
            </div>
            <div className="muted" style={{ fontSize: "12.5px", marginTop: 4 }}>
              Số ngoại lai vượt ngưỡng: {fmtInt(s.nAboveUpperFence)}
            </div>
          </div>
        </div>

        {edaExp && (
          <div
            className="notice-banner notice-banner--info"
            style={{ marginTop: 14 }}
          >
            <p style={{ margin: "0 0 6px" }}>{edaExp.metrics.n}</p>
            <p style={{ margin: "0 0 6px" }}>{edaExp.meanVsMedian}</p>
            <p style={{ margin: "0 0 6px" }}>{edaExp.metrics.fences}</p>
            <p style={{ margin: 0 }}>{eda.outlierPolicy}</p>
          </div>
        )}
      </div>

      <div className="card">
        <h3>Histogram phân bố doanh thu theo khoảng</h3>
        <p className="chart-card-question">
          <strong>Câu hỏi phân tích:</strong> Giao dịch tập trung ở các mức giá trị nào trên toàn năm?
        </p>
        <div className="chart-wrap">
          <HistogramSvg bins={eda.histogram} />
        </div>
        <p className="chart-source-note" style={{ marginBottom: 12 }}>
          {CHART_SOURCE_NOTE}
        </p>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Khoảng giá trị</th>
                <th className="num">Số giao dịch</th>
                <th className="num">Tỷ trọng</th>
              </tr>
            </thead>
            <tbody>
              {eda.histogram.map((bin) => (
                <tr key={bin.label}>
                  <td>{bin.label}</td>
                  <td className="num">{fmtInt(bin.count)}</td>
                  <td className="num">{fmtPct(bin.pct / 100)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="card">
        <h3>Tương quan giữa thời gian giao (lead_days) và điểm sự kiện</h3>
        <div className="summary-grid">
          <div className="summary-box">
            <div className="summary-label">Số cặp hợp lệ</div>
            <div className="summary-value">{fmtInt(corr.pairs)}</div>
          </div>
          <div className="summary-box">
            <div className="summary-label">Spearman (chỉ số chính)</div>
            <div className="summary-value">{fmtNum(corr.spearman, 4)}</div>
          </div>
          <div className="summary-box">
            <div className="summary-label">Pearson</div>
            <div className="summary-value">{fmtNum(corr.pearson, 4)}</div>
          </div>
        </div>
        <div
          className="notice-banner notice-banner--info"
          style={{ marginTop: 12 }}
        >
          <p style={{ margin: "0 0 6px" }}>
            {edaExp ? edaExp.correlation : corr.interpretation}
          </p>
          <p style={{ margin: 0, fontSize: "13.5px" }}>{corr.justification}</p>
        </div>
      </div>

      <ChartCard
        code="C2"
        title="Doanh thu theo 12 tháng năm 2025"
        question="Xu hướng doanh thu qua 12 tháng năm 2025 biến động vào giai đoạn nào?"
        svgHtml={buildMonthlyRevenueLineChart(eda.monthlyRevenue)}
      />

      <div className="card">
        <h3>Doanh thu theo tháng năm 2025</h3>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Tháng</th>
                <th className="num">Giao dịch COMPLETED</th>
                <th className="num">Doanh thu (VNĐ)</th>
              </tr>
            </thead>
            <tbody>
              {eda.monthlyRevenue.map((m) => (
                <tr key={m.month}>
                  <td>
                    <code>{m.month}</code>
                  </td>
                  <td className="num">{fmtInt(m.n)}</td>
                  <td className="num">{fmtInt(m.revenue)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="card">
        <h3>3 giả thuyết mô tả</h3>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Mã</th>
                <th>Phát biểu</th>
                <th>Quan sát</th>
                {edaExp && <th>Đánh giá</th>}
                <th>Giới hạn</th>
              </tr>
            </thead>
            <tbody>
              {(edaExp ? edaExp.hypotheses : eda.hypotheses).map((h) => (
                <tr key={h.id}>
                  <td>
                    <code>{h.id}</code>
                  </td>
                  <td>{h.statement}</td>
                  <td>{h.observation}</td>
                  {edaExp && "verdict" in h && (
                    <td>
                      <span className="badge badge-neutral">
                        {String(h.verdict)}
                      </span>
                    </td>
                  )}
                  <td className="muted">{h.limitation}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {eda.outliers.length > 0 && (
        <div className="card">
          <h3>Top ngoại lai doanh thu cao nhất</h3>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Mã giao dịch</th>
                  <th>Ngành hàng</th>
                  <th>Kênh</th>
                  <th>Vùng</th>
                  <th className="num">Số lượng</th>
                  <th className="num">Doanh thu (VNĐ)</th>
                  <th className="num">Lần trung vị</th>
                </tr>
              </thead>
              <tbody>
                {eda.outliers.map((o) => (
                  <tr key={o.record_id}>
                    <td>
                      <code>{o.record_id}</code>
                    </td>
                    <td>{o.category}</td>
                    <td>{o.channel}</td>
                    <td>{o.region}</td>
                    <td className="num">{fmtInt(o.quantity)}</td>
                    <td className="num">{fmtInt(o.revenue)}</td>
                    <td className="num">{fmtNum(o.multipleOfMedian, 2)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
}
