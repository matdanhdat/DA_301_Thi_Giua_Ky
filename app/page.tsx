"use client";

import { useEffect, useRef, useState } from "react";
import { AgentReportTab } from "../components/AgentReportTab";
import { DataTab } from "../components/DataTab";
import { EdaTab } from "../components/EdaTab";
import {
  KpiDiagnosisTab,
  type AiRewriteUiState,
} from "../components/KpiDiagnosisTab";
import { OverviewTab } from "../components/OverviewTab";
import { QualityTab } from "../components/QualityTab";
import { TabNav } from "../components/TabNav";
import {
  buildRequestBody,
  createInitialRunState,
  executeRunAllFlow,
  safeFetchJson,
  validateUploadFiles,
} from "../lib/ui";
import type { DataSourceMode, UploadFileInput } from "../lib/ui/request";
import type {
  AiInsightReportResponse,
  RunState,
  TabId,
} from "../lib/ui/types";

const TAB_HEADER_META: Record<
  TabId,
  { crumb: string; title: string; subtitle: string }
> = {
  overview: {
    crumb: "Tổng quan",
    title: "Tổng quan hệ thống",
    subtitle:
      "Khám phá quy trình 4 Skill Agent, chỉ số mục tiêu và câu hỏi chẩn đoán Q3 → Q4.",
  },
  data: {
    crumb: "Dữ liệu",
    title: "Nguồn dữ liệu & Điều phối Agent",
    subtitle:
      "Chọn bộ dữ liệu mẫu Đề 03 hoặc tải lên CSV để kiểm toán và tổng hợp insight.",
  },
  quality: {
    crumb: "Chất lượng",
    title: "Chất lượng dữ liệu",
    subtitle:
      "Chất lượng dữ liệu: đối soát từ dữ liệu thô tới dữ liệu sạch, cách ly và trùng lặp.",
  },
  eda: {
    crumb: "EDA",
    title: "Khám phá dữ liệu (EDA)",
    subtitle:
      "Phân phối doanh thu COMPLETED, tương quan, chuỗi 12 tháng và kiểm tra 3 giả thuyết.",
  },
  kpi: {
    crumb: "KPI & Chẩn đoán",
    title: "KPI & Chẩn đoán biến động",
    subtitle:
      "Theo dõi 6 chỉ số KPI, phân rã Q3 → Q4 theo 4 chiều, tỷ lệ trả lại và đề xuất.",
  },
  agent: {
    crumb: "Agent & Báo cáo",
    title: "Agent & Xuất báo cáo",
    subtitle:
      "Giám sát chuỗi 4 Skill, quy tắc dừng, tải CSV sạch và xuất báo cáo HTML độc lập.",
  },
};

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
  const [aiState, setAiState] = useState<AiRewriteUiState>({
    enabled: false,
    loading: false,
    response: null,
    errorMessage: null,
  });

  // Synchronous lock to guarantee a double-click never triggers two concurrent runs.
  const runningRef = useRef<boolean>(false);
  const runGenerationRef = useRef<number>(0);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  function showToast(message: string) {
    setToastMessage(message);
    if (toastTimerRef.current !== null) {
      clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = setTimeout(() => {
      setToastMessage(null);
      toastTimerRef.current = null;
    }, 3500);
  }

  function resetRunResults(nextSource: DataSourceMode) {
    runGenerationRef.current += 1;
    setRunState(createInitialRunState(nextSource));
    setAiState({
      enabled: false,
      loading: false,
      response: null,
      errorMessage: null,
    });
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
        onStateChange: (next) => {
          setRunState(next);
          if (next.status === "running" && next.currentStep === "agent") {
            runGenerationRef.current += 1;
            setAiState({
              enabled: false,
              loading: false,
              response: null,
              errorMessage: null,
            });
          }
        },
        onValidationError: setValidationError,
      });
    } finally {
      runningRef.current = false;
    }
  }

  async function handleToggleAi(enable: boolean) {
    if (!enable) {
      setAiState((prev) => ({
        ...prev,
        enabled: false,
        loading: false,
        errorMessage: null,
      }));
      return;
    }

    if (aiState.response) {
      setAiState((prev) => ({
        ...prev,
        enabled: true,
        loading: false,
        errorMessage: null,
      }));
      return;
    }

    if (aiState.loading) {
      return;
    }

    const gen = runGenerationRef.current;
    setAiState({
      enabled: true,
      loading: true,
      response: null,
      errorMessage: null,
    });

    const result = await safeFetchJson<AiInsightReportResponse>(
      "/api/insights/ai",
      buildRequestBody(source, files)
    );

    if (runGenerationRef.current !== gen) {
      return;
    }

    if (result.ok) {
      setAiState({
        enabled: true,
        loading: false,
        response: result.data,
        errorMessage: null,
      });
    } else {
      setAiState({
        enabled: false,
        loading: false,
        response: null,
        errorMessage: result.error.message,
      });
    }
  }

  function handleUseRuleBased() {
    runGenerationRef.current += 1;
    setAiState((prev) => ({
      enabled: false,
      loading: false,
      response: prev.response,
      errorMessage: null,
    }));
  }

  const headerStatus = getHeaderStatusText(runState.status);
  const headerMeta = TAB_HEADER_META[activeTab];

  return (
    <div className="app-shell">
      <TabNav
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        runStatus={runState.status}
      />

      <div className="app-workspace">
        <header className="app-header">
          <div className="header-inner">
            <div className="brand-block">
              <nav className="header-breadcrumb" aria-label="Đường dẫn">
                <span>Đồng Xanh Analytics</span>
                <span className="breadcrumb-sep" aria-hidden="true">/</span>
                <span className="breadcrumb-current">{headerMeta.crumb}</span>
              </nav>
              <h1 className="brand-title">{headerMeta.title}</h1>
              <p className="brand-subtitle">{headerMeta.subtitle}</p>
            </div>
            <div className={headerStatus.chipClass} aria-live="polite">
              {runState.status === "running" ? (
                <span className="spinner spinner--light" aria-hidden="true" />
              ) : (
                <span className="status-dot" aria-hidden="true" />
              )}
              <span>{headerStatus.label}</span>
            </div>
          </div>
        </header>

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
            <QualityTab
              runState={runState}
              onGoToData={() => setActiveTab("data")}
            />
          )}

          {activeTab === "eda" && (
            <EdaTab
              runState={runState}
              onGoToData={() => setActiveTab("data")}
            />
          )}

          {activeTab === "kpi" && (
            <KpiDiagnosisTab
              runState={runState}
              aiState={aiState}
              onToggleAi={(enable) => void handleToggleAi(enable)}
              onUseRuleBased={handleUseRuleBased}
              onGoToData={() => setActiveTab("data")}
            />
          )}

          {activeTab === "agent" && (
            <AgentReportTab
              source={source}
              files={files}
              runState={runState}
              onGoToData={() => setActiveTab("data")}
              onToast={showToast}
            />
          )}
        </main>

        <footer className="app-footer">
          Đồng Xanh Analytics — Dữ liệu giả lập phục vụ thi.
        </footer>
      </div>

      {toastMessage && (
        <div className="toast-banner" role="status" aria-live="polite">
          <svg
            className="toast-icon"
            viewBox="0 0 20 20"
            fill="none"
            aria-hidden="true"
          >
            <circle cx="10" cy="10" r="8" fill="#1E7E48" />
            <path
              d="M6.8 10.2L9 12.4L13.4 7.8"
              stroke="#FFFFFF"
              strokeWidth="1.9"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
          <span className="toast-text">{toastMessage}</span>
          <button
            type="button"
            className="toast-close-btn"
            aria-label="Đóng thông báo"
            onClick={() => setToastMessage(null)}
          >
            ×
          </button>
        </div>
      )}
    </div>
  );
}
