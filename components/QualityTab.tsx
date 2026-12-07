"use client";

import { fmtInt, fmtPct } from "../lib/ui/format";
import { formatBytesVi } from "../lib/ui/runner";
import type {
  RunState,
  SkillDataPreparationOutput,
} from "../lib/ui/types";
import { formatCheckpointDetailForUi } from "./displayFormat";
import { StopNoticeBanner } from "./StopNoticeBanner";

interface QualityTabProps {
  runState: RunState;
  onGoToData: () => void;
}

function sumCounts(record: Record<string, number> | undefined): number {
  if (!record) return 0;
  return Object.values(record).reduce((acc, n) => acc + n, 0);
}

export function QualityTab({ runState, onGoToData }: QualityTabProps) {
  const agent = runState.agent;

  if (!agent) {
    if (runState.status === "stopped" && runState.stopInfo) {
      return (
        <section
          id="panel-quality"
          role="tabpanel"
          aria-labelledby="tab-quality"
        >
          <div className="card">
            <h2>Chất lượng dữ liệu</h2>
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
      <section
        id="panel-quality"
        role="tabpanel"
        aria-labelledby="tab-quality"
      >
        <div className="card">
          <h2>Chất lượng dữ liệu</h2>
          {runState.status === "running" ? (
            <div className="skeleton-running-panel" aria-live="polite">
              <div className="notice-banner notice-banner--info" style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <span className="spinner" aria-hidden="true" />
                <span>Đang kiểm toán và làm sạch dữ liệu...</span>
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

  const prepStep = agent.steps.find(
    (step) => step.skillId === "skill_data_preparation"
  );
  const prep = (prepStep?.output as SkillDataPreparationOutput | null) ?? null;

  if (!prep) {
    return (
      <section
        id="panel-quality"
        role="tabpanel"
        aria-labelledby="tab-quality"
      >
        <div className="card">
          <h2>Chất lượng dữ liệu</h2>
          {runState.stopInfo ? (
            <StopNoticeBanner
              code={runState.stopInfo.code}
              message={runState.stopInfo.message}
            />
          ) : (
            <div className="notice-banner notice-banner--info">
              Chưa có dữ liệu chuẩn bị từ Agent.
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

  const gate1Cp = agent.checkpoints.find((c) => c.id === "CP_GATE1");
  const recon = prep.reconciliation;
  const reasonEntries = Object.entries(prep.quarantineByReason).sort(
    (a, b) => b[1] - a[1] || a[0].localeCompare(b[0])
  );
  const fileNames = prep.inputSummary.map((item) => item.fileName);

  return (
    <section
      id="panel-quality"
      role="tabpanel"
      aria-labelledby="tab-quality"
    >
      <div className="card">
        <h2>Đối soát chất lượng dữ liệu</h2>
        <div className="summary-grid">
          <div className="summary-box">
            <div className="summary-label">Tổng dòng thô</div>
            <div className="summary-value">{fmtInt(recon.rawTotal)}</div>
          </div>
          <div
            className="summary-box"
            style={{ borderTopColor: "var(--green)" }}
          >
            <div className="summary-label">Dòng sạch (clean)</div>
            <div className="summary-value" style={{ color: "var(--green)" }}>
              {fmtInt(recon.clean)}
            </div>
          </div>
          <div
            className="summary-box"
            style={{
              borderTopColor:
                recon.quarantine > 0 ? "var(--orange)" : "var(--green)",
            }}
          >
            <div className="summary-label">Dòng cách ly (quarantine)</div>
            <div
              className="summary-value"
              style={{
                color: recon.quarantine > 0 ? "var(--orange)" : "var(--navy)",
              }}
            >
              {fmtInt(recon.quarantine)}
            </div>
          </div>
          <div
            className="summary-box"
            style={{
              borderTopColor:
                recon.duplicates > 0 ? "var(--sky)" : "var(--navy)",
            }}
          >
            <div className="summary-label">Bản trùng (duplicates)</div>
            <div className="summary-value">{fmtInt(recon.duplicates)}</div>
          </div>
          <div
            className="summary-box"
            style={{ borderTopColor: "var(--blue)" }}
          >
            <div className="summary-label">Tỷ lệ dữ liệu sạch</div>
            <div className="summary-value">{fmtPct(recon.cleanRatio)}</div>
          </div>
          <div
            className="summary-box"
            style={{
              borderTopColor: recon.balanced
                ? "var(--green)"
                : "var(--orange)",
            }}
          >
            <div className="summary-label">Cân bằng đối soát</div>
            <div
              className="summary-value"
              style={{
                color: recon.balanced ? "var(--green)" : "var(--orange)",
              }}
            >
              {recon.balanced ? "Khớp (cân bằng)" : "Không khớp"}
            </div>
          </div>
        </div>
      </div>

      <div className="card">
        <h3>Kết quả Gate 1 &amp; đối soát theo từng tệp</h3>
        {gate1Cp && (
          <p className="muted" style={{ marginTop: 0 }}>
            Chốt Gate 1 (<code>{gate1Cp.id}</code>):{" "}
            {formatCheckpointDetailForUi(gate1Cp.detail)}
          </p>
        )}
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Tệp nguồn</th>
                <th>Gate 1</th>
                <th className="num">Dung lượng</th>
                <th className="num">Dòng thô</th>
                <th className="num">Sạch</th>
                <th className="num">Cách ly</th>
                <th className="num">Bản trùng</th>
              </tr>
            </thead>
            <tbody>
              {prep.inputSummary.map((item) => {
                const rawCount =
                  recon.rawBySource[item.fileName] ?? item.rows ?? 0;
                const fileStats = prep.byFile[item.fileName];
                const gate1Ok = gate1Cp ? gate1Cp.passed : true;
                return (
                  <tr key={item.fileName}>
                    <td>
                      <code>{item.fileName}</code>
                    </td>
                    <td>
                      <span
                        className={
                          gate1Ok ? "badge badge-ok" : "badge badge-err"
                        }
                      >
                        {gate1Ok ? "Đạt" : "Chặn"}
                      </span>
                    </td>
                    <td className="num">{formatBytesVi(item.bytes)}</td>
                    <td className="num">{fmtInt(rawCount)}</td>
                    <td className="num">
                      {fileStats
                        ? fmtInt(fileStats.clean)
                        : "Chưa có dữ liệu"}
                    </td>
                    <td className="num">
                      {fileStats
                        ? fmtInt(fileStats.quarantine)
                        : "Chưa có dữ liệu"}
                    </td>
                    <td className="num">
                      {fileStats
                        ? fmtInt(fileStats.duplicates)
                        : "Chưa có dữ liệu"}
                    </td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr>
                <th colSpan={3}>Tổng cộng</th>
                <th className="num">{fmtInt(recon.rawTotal)}</th>
                <th className="num">{fmtInt(recon.clean)}</th>
                <th className="num">{fmtInt(recon.quarantine)}</th>
                <th className="num">{fmtInt(recon.duplicates)}</th>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>

      <div className="card">
        <h3>Ngưỡng Gate 2 &amp; toàn vẹn nối bảng</h3>
        <div className="summary-grid">
          <div className="summary-box">
            <div className="summary-label">Kết luận Gate 2</div>
            <div className="summary-value">
              {prep.gate2.ok ? "Đạt" : "Chặn"}
            </div>
          </div>
          <div className="summary-box">
            <div className="summary-label">Giao dịch COMPLETED sạch</div>
            <div className="summary-value">
              {fmtInt(prep.gate2.metrics.completedClean)}
            </div>
          </div>
          <div className="summary-box">
            <div className="summary-label">Dòng sạch Q3 / Q4</div>
            <div className="summary-value">
              {fmtInt(prep.gate2.metrics.cleanByQuarter.Q3)} /{" "}
              {fmtInt(prep.gate2.metrics.cleanByQuarter.Q4)}
            </div>
          </div>
        </div>

        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Chốt toàn vẹn nối bảng</th>
                <th>Kết quả</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>
                  Mã <code>record_id</code> duy nhất
                </td>
                <td>
                  <span
                    className={
                      prep.enrichChecks.uniqueRecordIds
                        ? "badge badge-ok"
                        : "badge badge-err"
                    }
                  >
                    {prep.enrichChecks.uniqueRecordIds ? "Đạt" : "Không đạt"}
                  </span>
                </td>
              </tr>
              <tr>
                <td>Không nhân bản dòng khi nối bảng</td>
                <td>
                  <span
                    className={
                      prep.enrichChecks.fanOutFree
                        ? "badge badge-ok"
                        : "badge badge-err"
                    }
                  >
                    {prep.enrichChecks.fanOutFree ? "Đạt" : "Không đạt"}
                  </span>
                </td>
              </tr>
              <tr>
                <td>Nhất quán nối sự kiện</td>
                <td>
                  <span
                    className={
                      prep.enrichChecks.eventJoinConsistent
                        ? "badge badge-ok"
                        : "badge badge-err"
                    }
                  >
                    {prep.enrichChecks.eventJoinConsistent
                      ? "Đạt"
                      : "Không đạt"}
                  </span>
                </td>
              </tr>
              <tr>
                <td>Đối soát doanh thu sau nối bảng</td>
                <td>
                  <span
                    className={
                      prep.enrichChecks.revenueReconciled
                        ? "badge badge-ok"
                        : "badge badge-err"
                    }
                  >
                    {prep.enrichChecks.revenueReconciled ? "Đạt" : "Không đạt"}
                  </span>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <div className="card">
        <h3>Bảng lý do cách ly</h3>
        <p className="muted" style={{ marginTop: 0 }}>
          Tổng số dòng bị cách ly theo từng mã lý do từ kết quả Agent (chi tiết
          tách cột theo từng tệp có trong báo cáo HTML đầy đủ ở tab Agent &amp;
          Báo cáo).
        </p>
        {reasonEntries.length === 0 ? (
          <div className="notice-banner notice-banner--ok">
            Không có dòng nào bị cách ly.
          </div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Mã lý do cách ly</th>
                  <th className="num">Số dòng</th>
                </tr>
              </thead>
              <tbody>
                {reasonEntries.map(([reason, count]) => (
                  <tr key={reason}>
                    <td>
                      <code>{reason}</code>
                    </td>
                    <td className="num">{fmtInt(count)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="card">
        <h3>Thống kê chuẩn hóa trước khi làm sạch</h3>
        {fileNames.length === 0 ? (
          <p className="muted">Chưa có dữ liệu.</p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Tệp nguồn</th>
                  <th className="num">Ngày không chuẩn ISO</th>
                  <th className="num">Số có dấu phẩy</th>
                  <th className="num">Mã thừa khoảng trắng</th>
                  <th className="num">Mã chưa viết hoa</th>
                </tr>
              </thead>
              <tbody>
                {fileNames.map((fn) => {
                  const norm = prep.before.normalization[fn];
                  if (!norm) {
                    return (
                      <tr key={fn}>
                        <td>
                          <code>{fn}</code>
                        </td>
                        <td colSpan={4} className="muted">
                          Chưa có dữ liệu
                        </td>
                      </tr>
                    );
                  }
                  return (
                    <tr key={fn}>
                      <td>
                        <code>{fn}</code>
                      </td>
                      <td className="num">{fmtInt(norm.dateNotIso)}</td>
                      <td className="num">
                        {fmtInt(sumCounts(norm.numericWithComma))}
                      </td>
                      <td className="num">
                        {fmtInt(sumCounts(norm.codeWhitespace))}
                      </td>
                      <td className="num">
                        {fmtInt(sumCounts(norm.codeNotUppercase))}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}
