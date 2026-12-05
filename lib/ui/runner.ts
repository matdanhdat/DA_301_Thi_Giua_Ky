import { safeFetchJson } from "./fetch_json";
import {
  buildRequestBody,
  type DataSourceMode,
  type UploadFileInput,
} from "./request";
import type {
  AgentRunResult,
  InsightReportResponse,
  RunState,
} from "./types";
import { validateUploadFiles } from "./upload";

const CHECKPOINT_STOP_CODES = new Set<string>([
  "GATE1_FAILED",
  "GATE2_BLOCKED",
  "RECONCILIATION_FAILED",
  "JOIN_INTEGRITY_FAILED",
  "AGENT_STOPPED",
  "CLEAN_TOO_FEW",
  "CLEAN_RATIO_TOO_LOW",
  "NO_COMPLETED",
  "HISTOGRAM_MISMATCH",
  "MONTHLY_REVENUE_MISMATCH",
  "DECOMPOSITION_MISMATCH",
  "ATTRIBUTION_MISMATCH",
  "NON_FINITE_NUMBER",
  "SKILL_EXECUTION_ERROR",
  "MISSING_PREREQUISITE",
  "UNKNOWN_SKILL",
]);

/**
 * Distinguish domain checkpoint stops (valid 422 Agent stops) from system/network/input errors.
 */
export function isCheckpointStopCode(code: string): boolean {
  return CHECKPOINT_STOP_CODES.has(code);
}

function hashStringFnv1a(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16);
}

/**
 * Compute a deterministic key representing the selected source and exact file contents.
 */
export function buildInputKey(
  source: DataSourceMode,
  files: readonly UploadFileInput[]
): string {
  if (source === "builtin") {
    return "builtin";
  }
  const parts = files.map(
    (file) =>
      `${file.name}:${file.size ?? file.text.length}:${file.text.length}:${hashStringFnv1a(file.text)}`
  );
  return `upload:${parts.join("|")}`;
}

export function createInitialRunState(
  source: DataSourceMode = "builtin"
): RunState {
  return {
    status: "idle",
    currentStep: null,
    stepProgress: {
      agent: "pending",
      insights: "pending",
    },
    timings: {
      agentMs: null,
      insightsMs: null,
      totalMs: null,
    },
    inputKey: null,
    source,
    agent: null,
    insights: null,
    stopInfo: null,
    errorInfo: null,
  };
}

export function formatBytesVi(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) {
    return "Chưa có dữ liệu";
  }
  if (bytes < 1024) {
    return `${Math.round(bytes)} byte`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1).replace(".", ",")} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(2).replace(".", ",")} MB`;
}

export function formatIntVi(value: number | null | undefined): string {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return "Chưa có dữ liệu";
  }
  const rounded = Math.round(value);
  const absStr = String(Math.abs(rounded)).replace(
    /\B(?=(\d{3})+(?!\d))/g,
    "."
  );
  return rounded < 0 ? `-${absStr}` : absStr;
}

export interface ExecuteRunAllParams {
  source: DataSourceMode;
  files: readonly UploadFileInput[];
  previousState: RunState;
  force?: boolean;
  onStateChange: (nextState: RunState) => void;
  onValidationError?: (message: string | null) => void;
}

/**
 * Pure two-step orchestration (POST /api/agent/run -> POST /api/insights)
 * using safeFetchJson. Preserves Agent output if insights fails, treats
 * checkpoint stops as valid "stopped" state, and skips duplicate runs for
 * identical inputs when already done unless force=true.
 */
export async function executeRunAllFlow({
  source,
  files,
  previousState,
  force = false,
  onStateChange,
  onValidationError,
}: ExecuteRunAllParams): Promise<RunState | null> {
  if (source === "upload") {
    const check = validateUploadFiles(files);
    if (!check.ok) {
      onValidationError?.(check.message);
      return null;
    }
    onValidationError?.(null);
  }

  const currentInputKey = buildInputKey(source, files);
  if (
    !force &&
    previousState.status === "done" &&
    previousState.inputKey === currentInputKey &&
    previousState.agent !== null &&
    previousState.insights !== null
  ) {
    return previousState;
  }

  const totalStart = performance.now();
  const requestBody = buildRequestBody(source, files);

  const runningAgentState: RunState = {
    status: "running",
    currentStep: "agent",
    stepProgress: {
      agent: "running",
      insights: "pending",
    },
    timings: {
      agentMs: null,
      insightsMs: null,
      totalMs: null,
    },
    inputKey: currentInputKey,
    source,
    agent: null,
    insights: null,
    stopInfo: null,
    errorInfo: null,
  };
  onStateChange(runningAgentState);

  let agentResult: AgentRunResult | null = null;
  let agentMs = 0;

  try {
    const agentStart = performance.now();
    const agentRes = await safeFetchJson<AgentRunResult>(
      "/api/agent/run",
      requestBody
    );
    agentMs = Math.round(performance.now() - agentStart);

    if (!agentRes.ok) {
      const totalMs = Math.round(performance.now() - totalStart);
      const stoppedByCheckpoint = isCheckpointStopCode(agentRes.error.code);
      const nextState: RunState = {
        status: stoppedByCheckpoint ? "stopped" : "error",
        currentStep: null,
        stepProgress: {
          agent: stoppedByCheckpoint ? "stopped" : "error",
          insights: "skipped",
        },
        timings: {
          agentMs,
          insightsMs: null,
          totalMs,
        },
        inputKey: currentInputKey,
        source,
        agent: null,
        insights: null,
        stopInfo: stoppedByCheckpoint
          ? { code: agentRes.error.code, message: agentRes.error.message }
          : null,
        errorInfo: stoppedByCheckpoint
          ? null
          : {
              step: "agent",
              code: agentRes.error.code,
              message: agentRes.error.message,
            },
      };
      onStateChange(nextState);
      return nextState;
    }

    agentResult = agentRes.data;
    if (agentResult.status === "stopped") {
      const totalMs = Math.round(performance.now() - totalStart);
      const stopCode = agentResult.stoppedAt?.code ?? "AGENT_STOPPED";
      const stopMsg =
        agentResult.stoppedAt?.message ??
        "Agent dừng theo chốt kiểm tra dữ liệu.";
      const nextState: RunState = {
        status: "stopped",
        currentStep: null,
        stepProgress: {
          agent: "stopped",
          insights: "skipped",
        },
        timings: {
          agentMs,
          insightsMs: null,
          totalMs,
        },
        inputKey: currentInputKey,
        source,
        agent: agentResult,
        insights: null,
        stopInfo: { code: stopCode, message: stopMsg },
        errorInfo: null,
      };
      onStateChange(nextState);
      return nextState;
    }

    onStateChange({
      status: "running",
      currentStep: "insights",
      stepProgress: {
        agent: "done",
        insights: "running",
      },
      timings: {
        agentMs,
        insightsMs: null,
        totalMs: null,
      },
      inputKey: currentInputKey,
      source,
      agent: agentResult,
      insights: null,
      stopInfo: null,
      errorInfo: null,
    });
  } catch (err) {
    const totalMs = Math.round(performance.now() - totalStart);
    const message =
      err instanceof Error
        ? err.message
        : "Không thể hoàn tất bước chạy Agent.";
    const nextState: RunState = {
      status: "error",
      currentStep: null,
      stepProgress: {
        agent: "error",
        insights: "skipped",
      },
      timings: {
        agentMs: agentMs || null,
        insightsMs: null,
        totalMs,
      },
      inputKey: currentInputKey,
      source,
      agent: null,
      insights: null,
      stopInfo: null,
      errorInfo: {
        step: "agent",
        code: "AGENT_CLIENT_ERROR",
        message,
      },
    };
    onStateChange(nextState);
    return nextState;
  }

  try {
    const insightsStart = performance.now();
    const insightsRes = await safeFetchJson<InsightReportResponse>(
      "/api/insights",
      requestBody
    );
    const insightsMs = Math.round(performance.now() - insightsStart);
    const totalMs = Math.round(performance.now() - totalStart);

    if (!insightsRes.ok) {
      const stoppedByCheckpoint = isCheckpointStopCode(insightsRes.error.code);
      const nextState: RunState = {
        status: stoppedByCheckpoint ? "stopped" : "error",
        currentStep: null,
        stepProgress: {
          agent: "done",
          insights: stoppedByCheckpoint ? "stopped" : "error",
        },
        timings: {
          agentMs,
          insightsMs,
          totalMs,
        },
        inputKey: currentInputKey,
        source,
        agent: agentResult,
        insights: null,
        stopInfo: stoppedByCheckpoint
          ? {
              code: insightsRes.error.code,
              message: insightsRes.error.message,
            }
          : null,
        errorInfo: stoppedByCheckpoint
          ? null
          : {
              step: "insights",
              code: insightsRes.error.code,
              message: insightsRes.error.message,
            },
      };
      onStateChange(nextState);
      return nextState;
    }

    const doneState: RunState = {
      status: "done",
      currentStep: null,
      stepProgress: {
        agent: "done",
        insights: "done",
      },
      timings: {
        agentMs,
        insightsMs,
        totalMs,
      },
      inputKey: currentInputKey,
      source,
      agent: agentResult,
      insights: insightsRes.data,
      stopInfo: null,
      errorInfo: null,
    };
    onStateChange(doneState);
    return doneState;
  } catch (err) {
    const totalMs = Math.round(performance.now() - totalStart);
    const message =
      err instanceof Error
        ? err.message
        : "Không thể hoàn tất bước tổng hợp insight.";
    const errState: RunState = {
      status: "error",
      currentStep: null,
      stepProgress: {
        agent: "done",
        insights: "error",
      },
      timings: {
        agentMs,
        insightsMs: null,
        totalMs,
      },
      inputKey: currentInputKey,
      source,
      agent: agentResult,
      insights: null,
      stopInfo: null,
      errorInfo: {
        step: "insights",
        code: "INSIGHTS_CLIENT_ERROR",
        message,
      },
    };
    onStateChange(errState);
    return errState;
  }
}
