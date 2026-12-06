"use client";

import { useRef, useState } from "react";
import {
  MAX_JSON_BODY_BYTES,
  MAX_UPLOAD_BYTES,
  MAX_UPLOAD_FILES,
} from "../lib/ui/limits";
import type { DataSourceMode, UploadFileInput } from "../lib/ui/request";
import { formatBytesVi, formatIntVi } from "../lib/ui/runner";
import type { RunState, StepProgressStatus } from "../lib/ui/types";
import { StopNoticeBanner } from "./StopNoticeBanner";

interface DataTabProps {
  source: DataSourceMode;
  files: UploadFileInput[];
  validationError: string | null;
  readError: string | null;
  runState: RunState;
  onChangeSource: (nextSource: DataSourceMode) => void;
  onReplaceFiles: (nextFiles: UploadFileInput[]) => void;
  onAppendFiles: (addedFiles: UploadFileInput[]) => void;
  onRemoveFile: (index: number) => void;
  onClearFiles: () => void;
  onSetReadError: (message: string | null) => void;
  onRunAgent: () => void;
  onRunAgain: () => void;
  onClearResults: () => void;
}

function readFileWithFileReader(file: File): Promise<UploadFileInput> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const text = typeof reader.result === "string" ? reader.result : "";
      resolve({
        name: file.name,
        size: file.size,
        text,
      });
    };
    reader.onerror = () => {
      reject(
        new Error(
          `Không thể đọc nội dung tệp "${file.name}". Vui lòng kiểm tra quyền truy cập tệp và thử lại.`
        )
      );
    };
    reader.readAsText(file, "utf-8");
  });
}

function renderStepProgressLabel(status: StepProgressStatus): {
  text: string;
  badgeClass: string;
} {
  switch (status) {
    case "running":
      return { text: "Đang chạy...", badgeClass: "badge badge-warn" };
    case "done":
      return { text: "Hoàn thành", badgeClass: "badge badge-ok" };
    case "stopped":
      return { text: "Dừng tại chốt", badgeClass: "badge badge-warn" };
    case "error":
      return { text: "Lỗi", badgeClass: "badge badge-err" };
    case "skipped":
      return { text: "Bỏ qua", badgeClass: "badge badge-neutral" };
    default:
      return { text: "Chờ", badgeClass: "badge badge-neutral" };
  }
}

function translateSkillStatus(status: string): {
  label: string;
  badgeClass: string;
} {
  switch (status) {
    case "passed":
      return { label: "Đạt", badgeClass: "badge badge-ok" };
    case "warning":
      return { label: "Có cảnh báo", badgeClass: "badge badge-warn" };
    case "stopped":
      return { label: "Dừng", badgeClass: "badge badge-warn" };
    default:
      return { label: "Bỏ qua", badgeClass: "badge badge-neutral" };
  }
}

function translateAgentRunStatus(status: string): string {
  switch (status) {
    case "completed":
      return "Hoàn tất";
    case "completed_with_warnings":
      return "Hoàn tất (có cảnh báo)";
    case "stopped":
      return "Dừng tại chốt kiểm tra";
    default:
      return status;
  }
}

export function DataTab({
  source,
  files,
  validationError,
  readError,
  runState,
  onChangeSource,
  onReplaceFiles,
  onAppendFiles,
  onRemoveFile,
  onClearFiles,
  onSetReadError,
  onRunAgent,
  onRunAgain,
  onClearResults,
}: DataTabProps) {
  const isRunning = runState.status === "running";
  const [dragActive, setDragActive] = useState(false);
  const replaceInputRef = useRef<HTMLInputElement | null>(null);
  const appendInputRef = useRef<HTMLInputElement | null>(null);

  async function readAndDispatch(
    fileList: FileList | null,
    mode: "replace" | "append"
  ) {
    if (!fileList || fileList.length === 0 || isRunning) {
      return;
    }
    onSetReadError(null);
    try {
      const selected = Array.from(fileList);
      const loaded = await Promise.all(selected.map(readFileWithFileReader));
      if (mode === "replace") {
        onReplaceFiles(loaded);
      } else {
        onAppendFiles(loaded);
      }
    } catch (err) {
      onSetReadError(
        err instanceof Error
          ? err.message
          : "Không thể đọc tệp đã chọn. Vui lòng thử lại."
      );
    }
  }

  function handleDrop(e: React.DragEvent<HTMLDivElement>) {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
    if (isRunning) return;
    void readAndDispatch(e.dataTransfer.files, "append");
  }

  const totalSelectedBytes = files.reduce(
    (sum, f) => sum + (typeof f.size === "number" ? f.size : f.text.length),
    0
  );

  const agentData = runState.agent;
  const insightsData = runState.insights;
  const passedCheckpoints = agentData
    ? agentData.checkpoints.filter((c) => c.passed).length
    : null;
  const totalCheckpoints = agentData ? agentData.checkpoints.length : null;

  return (
    <section id="panel-data" role="tabpanel" aria-labelledby="tab-data">
      <div className="card">
        <h2>Chọn nguồn dữ liệu và chạy Agent</h2>
        <p className="muted" style={{ marginTop: 0 }}>
          Chọn dữ liệu mẫu có sẵn hoặc tải lên tệp giao dịch CSV để chạy chuỗi
          4 Skill Agent và tổng hợp insight rule-based.
        </p>

        <div className="source-options" role="radiogroup" aria-label="Nguồn dữ liệu">
          <label
            className={`source-option${
              source === "builtin" ? " source-option--selected" : ""
            }${isRunning ? " source-option--disabled" : ""}`}
          >
            <input
              type="radio"
              name="data-source"
              value="builtin"
              checked={source === "builtin"}
              disabled={isRunning}
              onChange={() => onChangeSource("builtin")}
            />
            <div style={{ display: "flex", gap: 10, alignItems: "flex-start" }}>
              <svg
                width="20"
                height="20"
                viewBox="0 0 20 20"
                fill="none"
                aria-hidden="true"
                style={{ color: "var(--blue)", flexShrink: 0, marginTop: 2 }}
              >
                <ellipse cx="10" cy="5" rx="6" ry="2.2" stroke="currentColor" strokeWidth="1.6" />
                <path
                  d="M4 5V10C4 11.2 6.69 12.2 10 12.2C13.31 12.2 16 11.2 16 10V5"
                  stroke="currentColor"
                  strokeWidth="1.6"
                />
                <path
                  d="M4 10V15C4 16.2 6.69 17.2 10 17.2C13.31 17.2 16 16.2 16 15V10"
                  stroke="currentColor"
                  strokeWidth="1.6"
                />
              </svg>
              <div>
                <strong>Dữ liệu có sẵn De_03</strong>
                <div className="muted" style={{ fontSize: "13.5px" }}>
                  Sử dụng bộ dữ liệu chuẩn trong thư mục hệ thống để kiểm chứng
                  đầy đủ quy trình.
                </div>
              </div>
            </div>
          </label>

          <label
            className={`source-option${
              source === "upload" ? " source-option--selected" : ""
            }${isRunning ? " source-option--disabled" : ""}`}
          >
            <input
              type="radio"
              name="data-source"
              value="upload"
              checked={source === "upload"}
              disabled={isRunning}
              onChange={() => onChangeSource("upload")}
            />
            <div style={{ display: "flex", gap: 10, alignItems: "flex-start" }}>
              <svg
                width="20"
                height="20"
                viewBox="0 0 20 20"
                fill="none"
                aria-hidden="true"
                style={{ color: "var(--blue)", flexShrink: 0, marginTop: 2 }}
              >
                <path
                  d="M10 13V4.5M10 4.5L6.5 8M10 4.5L13.5 8"
                  stroke="currentColor"
                  strokeWidth="1.7"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <path
                  d="M3.5 13.5V15.5C3.5 16.05 3.95 16.5 4.5 16.5H15.5C16.05 16.5 16.5 16.05 16.5 15.5V13.5"
                  stroke="currentColor"
                  strokeWidth="1.7"
                  strokeLinecap="round"
                />
              </svg>
              <div>
                <strong>Tải lên 1–3 file .csv</strong>
                <div className="muted" style={{ fontSize: "13.5px" }}>
                  Đọc trực tiếp văn bản CSV từ máy bạn và kiểm tra hợp lệ trước khi
                  gửi.
                </div>
              </div>
            </div>
          </label>
        </div>

        {source === "upload" && (
          <div style={{ marginTop: 16 }}>
            <div className="notice-banner notice-banner--info">
              <p style={{ margin: "0 0 6px" }}>
                <strong>Lưu ý dữ liệu tải lên:</strong> Chỉ nhận file dạng{" "}
                <code>source_A.csv</code> / <code>source_B.csv</code>; bảng danh
                mục, chỉ tiêu, sự kiện luôn lấy từ bộ dữ liệu có sẵn.
              </p>
              <p style={{ margin: 0, fontSize: "13.5px" }}>
                Giới hạn: tối đa {MAX_UPLOAD_FILES} tệp <code>.csv</code>; tổng
                dung lượng nội dung văn bản ≤{" "}
                <strong>{formatBytesVi(MAX_UPLOAD_BYTES)}</strong> (
                {formatIntVi(MAX_UPLOAD_BYTES)} byte); kích thước gói JSON &lt;{" "}
                <strong>{formatBytesVi(MAX_JSON_BODY_BYTES)}</strong> (
                {formatIntVi(MAX_JSON_BODY_BYTES)} byte).
              </p>
            </div>

            <div
              className={`dropzone${dragActive ? " dropzone--active" : ""}${
                isRunning ? " dropzone--disabled" : ""
              }`}
              onDragOver={(e) => {
                e.preventDefault();
                if (!isRunning) setDragActive(true);
              }}
              onDragLeave={(e) => {
                e.preventDefault();
                setDragActive(false);
              }}
              onDrop={handleDrop}
            >
              <div className="dropzone-icon" aria-hidden="true">
                <svg viewBox="0 0 24 24" fill="none">
                  <path
                    d="M7 18C4.79 18 3 16.21 3 14C3 11.98 4.5 10.31 6.45 10.04C7.2 7.15 9.83 5 13 5C16.87 5 20 8.13 20 12C20 12.16 19.99 12.31 19.98 12.46C21.17 13.09 22 14.34 22 15.8C22 17.85 20.34 19.5 18.3 19.5H7"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  <path
                    d="M12 18V11M12 11L9.2 13.8M12 11L14.8 13.8"
                    stroke="currentColor"
                    strokeWidth="1.9"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </div>
              <p style={{ margin: "0 0 10px", fontWeight: 600, color: "var(--navy)" }}>
                Kéo và thả 1–{MAX_UPLOAD_FILES} tệp .csv vào đây hoặc bấm chọn
                tệp
              </p>
              <input
                ref={replaceInputRef}
                type="file"
                accept=".csv,text/csv"
                multiple
                disabled={isRunning}
                className="file-input-hidden"
                aria-label="Chọn tệp CSV tải lên"
                onChange={(e) => {
                  void readAndDispatch(e.target.files, "replace");
                  e.target.value = "";
                }}
              />
              <input
                ref={appendInputRef}
                type="file"
                accept=".csv,text/csv"
                multiple
                disabled={isRunning}
                className="file-input-hidden"
                aria-label="Thêm tệp CSV vào danh sách"
                onChange={(e) => {
                  void readAndDispatch(e.target.files, "append");
                  e.target.value = "";
                }}
              />
              <div
                className="btn-row"
                style={{ justifyContent: "center", marginTop: 8 }}
              >
                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={isRunning}
                  onClick={() => replaceInputRef.current?.click()}
                >
                  Chọn tệp .csv
                </button>
                {files.length > 0 && files.length < MAX_UPLOAD_FILES && (
                  <button
                    type="button"
                    className="btn btn-secondary"
                    disabled={isRunning}
                    onClick={() => appendInputRef.current?.click()}
                  >
                    Thêm tệp
                  </button>
                )}
              </div>
            </div>

            {readError && (
              <div
                className="notice-banner notice-banner--error"
                role="alert"
                style={{ marginTop: 12 }}
              >
                {readError}
              </div>
            )}

            {validationError && (
              <div
                className="notice-banner notice-banner--error"
                role="alert"
                style={{ marginTop: 12 }}
              >
                <strong>Tệp tải lên chưa hợp lệ:</strong> {validationError}
              </div>
            )}

            {files.length > 0 ? (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Tên tệp</th>
                      <th className="num">Dung lượng</th>
                      <th className="num">Thao tác</th>
                    </tr>
                  </thead>
                  <tbody>
                    {files.map((file, idx) => (
                      <tr key={`${file.name}-${idx}`}>
                        <td>
                          <code>{file.name}</code>
                        </td>
                        <td className="num">
                          {formatBytesVi(file.size ?? file.text.length)} (
                          {formatIntVi(file.size ?? file.text.length)} byte)
                        </td>
                        <td className="num">
                          <button
                            type="button"
                            className="btn-danger-ghost"
                            disabled={isRunning}
                            onClick={() => onRemoveFile(idx)}
                          >
                            Xóa
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr>
                      <th>Tổng cộng ({files.length} tệp)</th>
                      <th className="num">
                        {formatBytesVi(totalSelectedBytes)} (
                        {formatIntVi(totalSelectedBytes)} byte)
                      </th>
                      <th className="num">
                        <button
                          type="button"
                          className="btn-danger-ghost"
                          disabled={isRunning}
                          onClick={onClearFiles}
                        >
                          Xóa hết
                        </button>
                      </th>
                    </tr>
                  </tfoot>
                </table>
              </div>
            ) : (
              <p className="muted" style={{ marginTop: 12, marginBottom: 0 }}>
                Chưa có dữ liệu tệp được chọn.
              </p>
            )}
          </div>
        )}

        <div className="btn-row">
          <button
            type="button"
            className="btn btn-primary btn-large"
            disabled={isRunning}
            onClick={onRunAgent}
          >
            {isRunning && (
              <span className="spinner spinner--light" aria-hidden="true" />
            )}
            <span>{isRunning ? "Đang chạy Agent..." : "Chạy Agent"}</span>
          </button>

          {runState.status !== "idle" && (
            <>
              <button
                type="button"
                className="btn btn-secondary"
                disabled={isRunning}
                onClick={onRunAgain}
              >
                Chạy lại
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                disabled={isRunning}
                onClick={onClearResults}
              >
                Xóa kết quả
              </button>
            </>
          )}
        </div>
      </div>

      {runState.status === "idle" && (
        <div className="card idle-guide-card" aria-label="Hướng dẫn nhanh 3 bước">
          <h3>Hướng dẫn nhanh (3 bước)</h3>
          <ol className="idle-guide-steps">
            <li className="idle-guide-step">
              <span className="idle-guide-num" aria-hidden="true">1</span>
              <div className="idle-guide-body">
                <strong>Chọn nguồn</strong>
                <p className="muted">
                  Dùng dữ liệu có sẵn De_03 hoặc tải lên 1–3 tệp CSV từ máy bạn.
                </p>
              </div>
            </li>
            <li className="idle-guide-step">
              <span className="idle-guide-num" aria-hidden="true">2</span>
              <div className="idle-guide-body">
                <strong>Chạy Agent</strong>
                <p className="muted">
                  Nhấn nút ở trên để kiểm toán dữ liệu, tính KPI và phân rã Q3 → Q4.
                </p>
              </div>
            </li>
            <li className="idle-guide-step">
              <span className="idle-guide-num" aria-hidden="true">3</span>
              <div className="idle-guide-body">
                <strong>Xem kết quả ở các tab</strong>
                <p className="muted">
                  Theo dõi biểu đồ và bảng chi tiết ở Chất lượng, EDA, KPI &amp; Chẩn đoán, Agent &amp; Báo cáo.
                </p>
              </div>
            </li>
          </ol>
        </div>
      )}

      {runState.status !== "idle" && (
        <div className="card" aria-live="polite">
          <h3>Tiến độ và trạng thái chạy</h3>

          <ul className="progress-list">
            <li
              className={`progress-item progress-item--${runState.stepProgress.agent}`}
            >
              <div className="progress-item-left">
                {runState.stepProgress.agent === "running" && (
                  <span className="spinner" aria-hidden="true" />
                )}
                <span>
                  <strong>Bước 1/2:</strong> Chạy chuỗi 4 Skill Agent (
                  <code>/api/agent/run</code>)
                </span>
              </div>
              <div className="progress-item-left">
                {runState.timings.agentMs !== null && (
                  <span className="muted" style={{ fontSize: "13px" }}>
                    {formatIntVi(runState.timings.agentMs)} ms
                  </span>
                )}
                <span
                  className={
                    renderStepProgressLabel(runState.stepProgress.agent)
                      .badgeClass
                  }
                >
                  {renderStepProgressLabel(runState.stepProgress.agent).text}
                </span>
              </div>
            </li>

            <li
              className={`progress-item progress-item--${runState.stepProgress.insights}`}
            >
              <div className="progress-item-left">
                {runState.stepProgress.insights === "running" && (
                  <span className="spinner" aria-hidden="true" />
                )}
                <span>
                  <strong>Bước 2/2:</strong> Tổng hợp giải thích &amp; insight
                  rule-based (<code>/api/insights</code>)
                </span>
              </div>
              <div className="progress-item-left">
                {runState.timings.insightsMs !== null && (
                  <span className="muted" style={{ fontSize: "13px" }}>
                    {formatIntVi(runState.timings.insightsMs)} ms
                  </span>
                )}
                <span
                  className={
                    renderStepProgressLabel(runState.stepProgress.insights)
                      .badgeClass
                  }
                >
                  {renderStepProgressLabel(runState.stepProgress.insights).text}
                </span>
              </div>
            </li>
          </ul>

          {isRunning && !agentData && (
            <div className="skeleton-grid" aria-hidden="true">
              <div className="skeleton-box" />
              <div className="skeleton-box" />
              <div className="skeleton-box" />
            </div>
          )}

          {runState.status === "done" && (
            <div
              className="notice-banner notice-banner--ok"
              style={{ marginTop: 14 }}
            >
              <strong>Trạng thái: Hoàn tất.</strong> Đã có đầy đủ kết quả
              Agent và insight rule-based cho đầu vào hiện tại (bấm &ldquo;Chạy
              lại&rdquo; nếu muốn thực thi lại).
            </div>
          )}

          {runState.status === "stopped" && runState.stopInfo && (
            <StopNoticeBanner
              code={runState.stopInfo.code}
              message={runState.stopInfo.message}
            />
          )}

          {runState.status === "error" && runState.errorInfo && (
            <div
              className="notice-banner notice-banner--error"
              role="alert"
              style={{ marginTop: 14 }}
            >
              <p style={{ margin: "0 0 6px", fontWeight: 700 }}>
                Không thể hoàn tất bước{" "}
                {runState.errorInfo.step === "agent"
                  ? "1 (Chạy Agent)"
                  : "2 (Tổng hợp insight)"}
              </p>
              <p style={{ margin: 0 }}>{runState.errorInfo.message}</p>
            </div>
          )}

          {(agentData || runState.timings.totalMs !== null) && (
            <div className="summary-grid">
              <div className="summary-box">
                <div className="summary-label">Mã phiên chạy</div>
                <div className="summary-value" style={{ fontSize: "13.5px" }}>
                  {agentData ? <code>{agentData.runId}</code> : "Chưa có dữ liệu"}
                </div>
              </div>
              <div className="summary-box">
                <div className="summary-label">Chốt kiểm tra đạt</div>
                <div className="summary-value">
                  {passedCheckpoints !== null && totalCheckpoints !== null
                    ? `${formatIntVi(passedCheckpoints)}/${formatIntVi(totalCheckpoints)} chốt`
                    : "Chưa có dữ liệu"}
                </div>
              </div>
              <div className="summary-box">
                <div className="summary-label">Tổng thời gian đo được</div>
                <div className="summary-value">
                  {runState.timings.totalMs !== null
                    ? `${formatIntVi(runState.timings.totalMs)} ms`
                    : "Chưa có dữ liệu"}
                </div>
              </div>
              <div className="summary-box">
                <div className="summary-label">Nguồn xử lý</div>
                <div className="summary-value">
                  {agentData
                    ? agentData.source === "builtin"
                      ? "Dữ liệu có sẵn De_03"
                      : `Tải lên (${formatIntVi(agentData.inputSummary.length)} tệp)`
                    : "Chưa có dữ liệu"}
                </div>
              </div>
              <div className="summary-box">
                <div className="summary-label">Trạng thái Agent</div>
                <div className="summary-value">
                  {agentData
                    ? translateAgentRunStatus(agentData.status)
                    : "Chưa có dữ liệu"}
                </div>
              </div>
              <div className="summary-box">
                <div className="summary-label">Insight &amp; Hành động</div>
                <div className="summary-value">
                  {insightsData
                    ? `${formatIntVi(insightsData.insights.length)} insight / ${formatIntVi(insightsData.actions.length)} hành động`
                    : "Chưa có dữ liệu"}
                </div>
              </div>
            </div>
          )}

          {agentData && agentData.steps.length > 0 && (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Skill</th>
                    <th>Trạng thái</th>
                    <th className="num">Thời gian (API)</th>
                  </tr>
                </thead>
                <tbody>
                  {agentData.steps.map((step) => {
                    const st = translateSkillStatus(step.status);
                    return (
                      <tr key={step.skillId}>
                        <td>{step.skillName}</td>
                        <td>
                          <span className={st.badgeClass}>{st.label}</span>
                        </td>
                        <td className="num">
                          {formatIntVi(step.durationMs)} ms
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {agentData && agentData.warnings.length > 0 && (
            <div
              className="notice-banner notice-banner--warn"
              style={{ marginTop: 12 }}
            >
              <strong>Cảnh báo từ Agent:</strong>
              <ul style={{ margin: "6px 0 0", paddingLeft: 18 }}>
                {agentData.warnings.map((w, idx) => (
                  <li key={`${w.code}-${idx}`}>
                    <code>{w.code}</code>: {w.message}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
