"use client";

import { useRef, useState } from "react";
import { DataTab } from "../components/DataTab";
import { OverviewTab } from "../components/OverviewTab";
import { PlaceholderTab } from "../components/PlaceholderTab";
import { TabNav } from "../components/TabNav";
import {
  createInitialRunState,
  executeRunAllFlow,
  validateUploadFiles,
} from "../lib/ui";
import type { DataSourceMode, UploadFileInput } from "../lib/ui/request";
import type { RunState, TabId } from "../lib/ui/types";

function getHeaderStatusText(status: RunState["status"]): {
  label: string;
  chipClass: string;
} {
  switch (status) {
    case "running":
      return { label: "Đang chạy...", chipClass: "status-chip" };
    case "done":
      return { label: "Hoàn tất", chipClass: "status-chip status-chip--done" };
    case "stopped":
      return {
        label: "Dừng tại chốt",
        chipClass: "status-chip status-chip--stopped",
      };
    case "error":
      return { label: "Có lỗi", chipClass: "status-chip status-chip--error" };
    default:
      return { label: "Chưa có dữ liệu", chipClass: "status-chip" };
  }
}

export default function HomePage() {
  const [activeTab, setActiveTab] = useState<TabId>("overview");
  const [source, setSource] = useState<DataSourceMode>("builtin");
  const [files, setFiles] = useState<UploadFileInput[]>([]);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [readError, setReadError] = useState<string | null>(null);
  const [runState, setRunState] = useState<RunState>(() =>
    createInitialRunState("builtin")
  );

  // Synchronous lock to guarantee a double-click never triggers two concurrent runs.
  const runningRef = useRef<boolean>(false);

  function resetRunResults(nextSource: DataSourceMode) {
    setRunState(createInitialRunState(nextSource));
  }

  function handleChangeSource(nextSource: DataSourceMode) {
    if (runningRef.current || nextSource === source) {
      return;
    }
    setSource(nextSource);
    setReadError(null);
    if (nextSource === "upload" && files.length > 0) {
      const check = validateUploadFiles(files);
      setValidationError(check.ok ? null : check.message);
    } else {
      setValidationError(null);
    }
    resetRunResults(nextSource);
  }

  function applyUploadFileList(nextFiles: UploadFileInput[]) {
    setFiles(nextFiles);
    if (nextFiles.length === 0) {
      setValidationError(null);
    } else {
      const check = validateUploadFiles(nextFiles);
      setValidationError(check.ok ? null : check.message);
    }
    resetRunResults("upload");
  }

  function handleReplaceFiles(nextFiles: UploadFileInput[]) {
    if (runningRef.current) return;
    applyUploadFileList(nextFiles);
  }

  function handleAppendFiles(addedFiles: UploadFileInput[]) {
    if (runningRef.current) return;
    applyUploadFileList([...files, ...addedFiles]);
  }

  function handleRemoveFile(index: number) {
    if (runningRef.current) return;
    const nextFiles = files.filter((_, i) => i !== index);
    applyUploadFileList(nextFiles);
  }

  function handleClearFiles() {
    if (runningRef.current) return;
    setReadError(null);
    applyUploadFileList([]);
  }

  function handleClearResults() {
    if (runningRef.current) return;
    resetRunResults(source);
  }

  /**
   * Single unified execution flow:
   * 1) POST /api/agent/run via safeFetchJson
   * 2) POST /api/insights (rule-based) via safeFetchJson
   * Never re-runs for identical input while already done unless force=true.
   */
  async function runAll(options?: { force?: boolean }) {
    if (runningRef.current) {
      return;
    }
    runningRef.current = true;
    try {
      await executeRunAllFlow({
        source,
        files,
        previousState: runState,
        force: options?.force === true,
        onStateChange: setRunState,
        onValidationError: setValidationError,
      });
    } finally {
      runningRef.current = false;
    }
  }

  const headerStatus = getHeaderStatusText(runState.status);

  return (
    <div className="app-shell">
      <header className="app-header">
        <div className="header-inner">
          <div className="brand-block">
            <h1 className="brand-title">Đồng Xanh Analytics</h1>
            <p className="brand-subtitle">
              Phân tích doanh thu, chất lượng dữ liệu và tỷ lệ trả lại
            </p>
          </div>
          <div className={headerStatus.chipClass} aria-live="polite">
            {runState.status === "running" && (
              <span className="spinner spinner--light" aria-hidden="true" />
            )}
            <span>{headerStatus.label}</span>
          </div>
        </div>
      </header>

      <TabNav
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        runStatus={runState.status}
      />

      <main className="main-container">
        {activeTab === "overview" && (
          <OverviewTab onStart={() => setActiveTab("data")} />
        )}

        {activeTab === "data" && (
          <DataTab
            source={source}
            files={files}
            validationError={validationError}
            readError={readError}
            runState={runState}
            onChangeSource={handleChangeSource}
            onReplaceFiles={handleReplaceFiles}
            onAppendFiles={handleAppendFiles}
            onRemoveFile={handleRemoveFile}
            onClearFiles={handleClearFiles}
            onSetReadError={setReadError}
            onRunAgent={() => void runAll({ force: false })}
            onRunAgain={() => void runAll({ force: true })}
            onClearResults={handleClearResults}
          />
        )}

        {activeTab === "quality" && (
          <PlaceholderTab
            tabId="quality"
            title="Chất lượng dữ liệu"
            description="Đối soát tổng thể, lý do cách ly, chuẩn hóa đầu vào và kết quả Gate 1 / Gate 2."
            runState={runState}
            onGoToData={() => setActiveTab("data")}
          />
        )}

        {activeTab === "eda" && (
          <PlaceholderTab
            tabId="eda"
            title="Khám phá dữ liệu (EDA)"
            description="Thống kê mô tả, phân phối doanh thu theo tháng, tương quan và các giả thuyết quan sát."
            runState={runState}
            onGoToData={() => setActiveTab("data")}
          />
        )}

        {activeTab === "kpi" && (
          <PlaceholderTab
            tabId="kpi"
            title="KPI & Chẩn đoán biến động"
            description="Chỉ số KPI theo kỳ, phân rã chênh lệch doanh thu theo 4 chiều và phân tích tỷ lệ trả lại."
            runState={runState}
            onGoToData={() => setActiveTab("data")}
          />
        )}

        {activeTab === "agent" && (
          <PlaceholderTab
            tabId="agent"
            title="Agent & Báo cáo"
            description="Chi tiết 4 Skill của Agent, chốt kiểm tra, insight hành động và xuất báo cáo / CSV."
            runState={runState}
            onGoToData={() => setActiveTab("data")}
          />
        )}
      </main>

      <footer className="app-footer">
        Đồng Xanh Analytics — Dữ liệu giả lập phục vụ thi.
      </footer>
    </div>
  );
}
