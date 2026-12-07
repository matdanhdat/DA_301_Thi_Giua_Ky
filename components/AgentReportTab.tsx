"use client";

import { useEffect, useRef, useState } from "react";
import {
  exportCsvSequential,
  triggerBrowserDownload,
} from "../lib/ui/csv_export";
import { safeFetchGetJson, safeFetchText } from "../lib/ui/fetch_text";
import { fmtInt } from "../lib/ui/format";
import {
  buildRequestBody,
  type DataSourceMode,
  type ExportFileType,
  type UploadFileInput,
} from "../lib/ui/request";
import {
  type RunState,
  type SkillDataPreparationOutput,
  type SkillsRegistryResponse,
  type StopRule,
} from "../lib/ui/types";
import { formatCheckpointDetailForUi } from "./displayFormat";
import { StopNoticeBanner } from "./StopNoticeBanner";

interface AgentReportTabProps {
  source: DataSourceMode;
  files: UploadFileInput[];
  runState: RunState;
  onGoToData: () => void;
  onToast?: (message: string) => void;
}

function DownloadBtnIcon() {
  return (
    <svg
      width="17"
      height="17"
      viewBox="0 0 20 20"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M10 3.5V12.5M6.5 9.5L10 13L13.5 9.5M4 15.5H16"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function PreviewBtnIcon() {
  return (
    <svg
      width="17"
      height="17"
      viewBox="0 0 20 20"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M2.5 10C4.2 6.8 6.9 5.2 10 5.2C13.1 5.2 15.8 6.8 17.5 10C15.8 13.2 13.1 14.8 10 14.8C6.9 14.8 4.2 13.2 2.5 10Z"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinejoin="round"
      />
      <circle cx="10" cy="10" r="2.3" stroke="currentColor" strokeWidth="1.7" />
    </svg>
  );
}

const EXPORT_BUTTONS: readonly {
  file: ExportFileType;
  buttonLabel: string;
  description: string;
}[] = [
  {
    file: "clean",
    buttonLabel: "Tải CSV 1: clean.csv",
    description: "Dữ liệu giao dịch đã làm sạch và nối bảng",
  },
  {
    file: "quarantine",
    buttonLabel: "Tải CSV 2: quarantine.csv",
    description: "Các dòng bị cách ly kèm lý do",
  },
  {
    file: "duplicates",
    buttonLabel: "Tải CSV 3: duplicates.csv",
    description: "Các bản ghi trùng lặp đã loại",
  },
];

function translateSkillStatus(status: string): {
  label: string;
  badgeClass: string;
  mark: string;
  markClass: string;
} {
  switch (status) {
    case "passed":
      return {
        label: "Đạt",
        badgeClass: "badge badge-ok",
        mark: "✓",
        markClass: "skill-status-mark skill-status-mark--ok",
      };
    case "warning":
      return {
        label: "Có cảnh báo",
        badgeClass: "badge badge-warn",
        mark: "!",
        markClass: "skill-status-mark skill-status-mark--warn",
      };
    case "stopped":
      return {
        label: "Dừng",
        badgeClass: "badge badge-err",
        mark: "✗",
        markClass: "skill-status-mark skill-status-mark--fail",
      };
    default:
      return {
        label: "Bỏ qua",
        badgeClass: "badge badge-neutral",
        mark: "—",
        markClass: "skill-status-mark skill-status-mark--neutral",
      };
  }
}

export function AgentReportTab({
  source,
  files,
  runState,
  onGoToData,
  onToast,
}: AgentReportTabProps) {
  const [stopRules, setStopRules] = useState<readonly StopRule[] | null>(null);
  const [skillsError, setSkillsError] = useState<string | null>(null);

  const [reportUseAi, setReportUseAi] = useState(false);
  const [reportHtml, setReportHtml] = useState<string | null>(null);
  const [reportKey, setReportKey] = useState<string | null>(null);
  const [reportLoading, setReportLoading] = useState(false);
  const [reportError, setReportError] = useState<string | null>(null);

  const [exportingFile, setExportingFile] = useState<ExportFileType | null>(
    null
  );
  const [exportProgress, setExportProgress] = useState<string | null>(null);
  const [exportNotice, setExportNotice] = useState<{
    type: "ok" | "warn" | "error";
    message: string;
  } | null>(null);
  const exportAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    let active = true;
    void safeFetchGetJson<SkillsRegistryResponse>("/api/agent/skills").then(
      (res) => {
        if (!active) return;
        if (res.ok) {
          setStopRules(res.data.stopRules);
          setSkillsError(null);
        } else {
          setSkillsError(res.error.message);
        }
      }
    );
    return () => {
      active = false;
    };
  }, []);

  // Reset cached report HTML when input run changes
  const currentRunSignature = `${runState.inputKey ?? ""}:${reportUseAi ? "ai" : "rules"}`;
  useEffect(() => {
    if (reportKey !== null && reportKey !== currentRunSignature) {
      setReportHtml(null);
      setReportError(null);
    }
  }, [currentRunSignature, reportKey]);

  // Abort in-flight CSV export on unmount
  useEffect(() => {
    return () => {
      exportAbortRef.current?.abort();
    };
  }, []);

  const agent = runState.agent;

  if (!agent) {
    if (runState.status === "stopped" && runState.stopInfo) {
      return (
        <section
          id="panel-agent"
          role="tabpanel"
          aria-labelledby="tab-agent"
        >
          <div className="card">
            <h2>Agent &amp; Báo cáo</h2>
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
      <section id="panel-agent" role="tabpanel" aria-labelledby="tab-agent">
        <div className="card">
          <h2>Agent &amp; Báo cáo</h2>
          {runState.status === "running" ? (
            <div className="skeleton-running-panel" aria-live="polite">
              <div className="notice-banner notice-banner--info" style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <span className="spinner" aria-hidden="true" />
                <span>Đang chạy Agent và chuẩn bị xuất báo cáo...</span>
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
    (s) => s.skillId === "skill_data_preparation"
  );
  const prep = (prepStep?.output as SkillDataPreparationOutput | null) ?? null;

  function getEstimatedRows(fileType: ExportFileType): number | null {
    if (!prep) return null;
    if (fileType === "clean") return prep.reconciliation.clean;
    if (fileType === "quarantine") return prep.reconciliation.quarantine;
    return prep.reconciliation.duplicates;
  }

  async function handleGenerateReport(triggerDownload: boolean) {
    if (reportLoading) return;
    if (
      triggerDownload &&
      reportHtml &&
      reportKey === currentRunSignature
    ) {
      const dateStr = (runState.insights?.generatedAt ?? agent?.endedAt ?? "")
        .slice(0, 10)
        .replace(/-/g, "");
      const filename = dateStr
        ? `bao_cao_dong_xanh_${dateStr}.html`
        : "bao_cao_dong_xanh.html";
      triggerBrowserDownload(
        reportHtml,
        filename,
        "text/html;charset=utf-8"
      );
      onToast?.("Đã tải báo cáo HTML");
      return;
    }

    setReportLoading(true);
    setReportError(null);

    try {
      const body = buildRequestBody(source, files, {
        useAi: reportUseAi,
        download: triggerDownload,
      });
      const res = await safeFetchText("/api/report", body);
      if (!res.ok) {
        setReportError(res.error.message);
        return;
      }

      setReportHtml(res.data);
      setReportKey(currentRunSignature);

      if (triggerDownload) {
        const dateStr = (runState.insights?.generatedAt ?? agent?.endedAt ?? "")
          .slice(0, 10)
          .replace(/-/g, "");
        const filename = dateStr
          ? `bao_cao_dong_xanh_${dateStr}.html`
          : "bao_cao_dong_xanh.html";
        triggerBrowserDownload(
          res.data,
          filename,
          "text/html;charset=utf-8"
        );
        onToast?.("Đã tải báo cáo HTML");
      }
    } finally {
      setReportLoading(false);
    }
  }

  async function handleExportCsv(targetFile: ExportFileType) {
    if (exportingFile !== null) return;
    const controller = new AbortController();
    exportAbortRef.current = controller;
    setExportingFile(targetFile);
    setExportNotice(null);
    setExportProgress(`Đang xuất CSV (vài giây)…`);

    try {
      const outcome = await exportCsvSequential({
        source,
        files,
        targetFile,
        signal: controller.signal,
        estimatedTotalRows: getEstimatedRows(targetFile),
        onProgress: (msg) => setExportProgress(`Đang xuất CSV (vài giây)… ${msg}`),
      });

      if (!outcome.ok) {
        setExportNotice({
          type: outcome.aborted ? "warn" : "error",
          message: outcome.message,
        });
        return;
      }

      triggerBrowserDownload(
        outcome.csvText,
        outcome.filename,
        "text/csv;charset=utf-8"
      );
      onToast?.("Đã tải CSV xong");
      setExportNotice({
        type: "ok",
        message: `Đã ghép và tải xuống ${outcome.filename}: ${fmtInt(outcome.dataRows)} dòng dữ liệu (khớp ${fmtInt(outcome.expectedRows)} dòng từ ${fmtInt(outcome.partsFetched)} phần).`,
      });
    } finally {
      if (exportAbortRef.current === controller) {
        exportAbortRef.current = null;
      }
      setExportingFile(null);
      setExportProgress(null);
    }
  }

  return (
    <section id="panel-agent" role="tabpanel" aria-labelledby="tab-agent">
      <div className="card">
        <h2>Chuỗi 4 Skill của Agent</h2>
        <div className="skill-card-grid">
          {agent.steps.map((step) => {
            const st = translateSkillStatus(step.status);
            const checksPassed = step.checks.filter((c) => c.passed).length;
            return (
              <div key={step.skillId} className="skill-card">
                <div className="skill-card-left">
                  <span className={st.markClass} aria-hidden="true">
                    {st.mark}
                  </span>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontWeight: 700, color: "var(--navy)" }}>
                      {step.skillName}
                    </div>
                    <div className="muted" style={{ fontSize: "12.5px" }}>
                      <code>{step.skillId}</code>
                    </div>
                    <div
                      className="muted"
                      style={{ fontSize: "13px", marginTop: 4 }}
                    >
                      Chốt đạt: {fmtInt(checksPassed)}/{fmtInt(step.checks.length)} ·{" "}
                      {fmtInt(step.durationMs)} ms
                    </div>
                  </div>
                </div>
                <span className={st.badgeClass}>{st.label}</span>
              </div>
            );
          })}
        </div>
      </div>

      <div className="card">
        <h3>Các chốt kiểm tra</h3>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Mã chốt</th>
                <th>Skill</th>
                <th className="col-nowrap">Mức độ</th>
                <th className="col-nowrap">Kết quả</th>
                <th>Chi tiết</th>
              </tr>
            </thead>
            <tbody>
              {agent.checkpoints.map((cp) => (
                <tr key={cp.id}>
                  <td className="col-nowrap">
                    <code>{cp.id}</code>
                  </td>
                  <td className="col-nowrap">
                    <code>{cp.step}</code>
                  </td>
                  <td className="col-nowrap">
                    {cp.severity === "blocker"
                      ? "Bắt buộc"
                      : cp.severity === "warning"
                        ? "Cảnh báo"
                        : cp.severity === "info"
                          ? "Thông tin"
                          : cp.severity}
                  </td>
                  <td className="col-nowrap">
                    <span
                      className={
                        cp.passed ? "badge badge-ok" : "badge badge-err"
                      }
                    >
                      {cp.passed ? "Đạt" : "Không đạt"}
                    </span>
                  </td>
                  <td>{formatCheckpointDetailForUi(cp.detail)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="card">
        <h3>Quy tắc dừng / tiếp tục từ hệ thống</h3>
        {skillsError ? (
          <div className="notice-banner notice-banner--warn">{skillsError}</div>
        ) : !stopRules ? (
          <p className="muted">Đang tải danh sách quy tắc…</p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Mã chốt</th>
                  <th>Skill</th>
                  <th className="col-nowrap">Hành động</th>
                  <th>Điều kiện</th>
                </tr>
              </thead>
              <tbody>
                {stopRules.map((rule) => (
                  <tr key={rule.checkId}>
                    <td className="col-nowrap">
                      <code>{rule.checkId}</code>
                    </td>
                    <td>{rule.skillName}</td>
                    <td className="col-nowrap">
                      <span
                        className={
                          rule.action === "STOP"
                            ? "badge badge-err"
                            : "badge badge-ok"
                        }
                      >
                        {rule.action === "STOP"
                          ? "Dừng"
                          : rule.action === "CONTINUE"
                            ? "Tiếp tục"
                            : rule.action}
                      </span>
                    </td>
                    <td>{rule.condition}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="card">
        <h3>Xuất dữ liệu CSV</h3>
        <p className="muted" style={{ marginTop: 0 }}>
          Mỗi tệp xuất có thể gồm nhiều phần (tối đa 15.000 dòng/phần) và được
          tải tuần tự rồi ghép hoàn chỉnh thành 1 tệp UTF-8 BOM duy nhất trước
          khi tải xuống.
        </p>

        <div className="export-group-box">
          <div className="btn-row" style={{ marginTop: 0 }}>
            {EXPORT_BUTTONS.map((btn) => (
              <button
                key={btn.file}
                type="button"
                className="btn btn-secondary"
                disabled={exportingFile !== null}
                title={btn.description}
                onClick={() => void handleExportCsv(btn.file)}
              >
                {exportingFile === btn.file ? (
                  <span className="spinner" aria-hidden="true" />
                ) : (
                  <DownloadBtnIcon />
                )}
                <span>{btn.buttonLabel}</span>
              </button>
            ))}

            {exportingFile !== null && (
              <button
                type="button"
                className="btn-danger-ghost"
                onClick={() => exportAbortRef.current?.abort()}
              >
                Huỷ
              </button>
            )}
          </div>
        </div>

        {exportProgress && (
          <div
            className="notice-banner notice-banner--info"
            style={{
              marginTop: 12,
              display: "flex",
              alignItems: "center",
              gap: 10,
            }}
            aria-live="polite"
          >
            <span className="spinner" aria-hidden="true" />
            <span>{exportProgress}</span>
          </div>
        )}

        {exportNotice && (
          <div
            className={`notice-banner ${
              exportNotice.type === "ok"
                ? "notice-banner--ok"
                : exportNotice.type === "warn"
                  ? "notice-banner--warn"
                  : "notice-banner--error"
            }`}
            role={exportNotice.type === "error" ? "alert" : undefined}
            style={{ marginTop: 12 }}
          >
            {exportNotice.message}
          </div>
        )}
      </div>

      <div className="card">
        <h3>Báo cáo HTML đầy đủ</h3>
        <p className="muted" style={{ marginTop: 0 }}>
          Báo cáo độc lập gồm 12 biểu đồ SVG và 8 mục kiểm toán. Xem trực tiếp
          trong khung an toàn hoặc tải tệp HTML về máy.
        </p>

        <div className="btn-row" style={{ marginTop: 8 }}>
          <label className="toggle-switch">
            <input
              type="checkbox"
              checked={reportUseAi}
              disabled={reportLoading}
              onChange={(e) => setReportUseAi(e.target.checked)}
            />
            <span>Dùng AI viết lại lời văn trong báo cáo</span>
          </label>
        </div>

        <div className="btn-row">
          <button
            type="button"
            className="btn btn-primary"
            disabled={reportLoading}
            onClick={() => void handleGenerateReport(false)}
          >
            {reportLoading ? (
              <span className="spinner spinner--light" aria-hidden="true" />
            ) : (
              <PreviewBtnIcon />
            )}
            <span>
              {reportLoading ? "Đang tạo báo cáo..." : "Xem báo cáo HTML"}
            </span>
          </button>

          <button
            type="button"
            className="btn btn-secondary"
            disabled={reportLoading}
            onClick={() => void handleGenerateReport(true)}
          >
            <DownloadBtnIcon />
            <span>Tải báo cáo HTML</span>
          </button>
        </div>

        {reportError && (
          <div
            className="notice-banner notice-banner--error"
            role="alert"
            style={{ marginTop: 12 }}
          >
            {reportError}
          </div>
        )}

        {reportHtml && (
          <div className="report-frame-wrap">
            <iframe
              title="Báo cáo phân tích Đồng Xanh"
              srcDoc={reportHtml}
              sandbox=""
              className="report-iframe"
            />
          </div>
        )}
      </div>
    </section>
  );
}
