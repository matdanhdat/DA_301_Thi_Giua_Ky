export type TabId =
  | "overview"
  | "data"
  | "quality"
  | "eda"
  | "kpi"
  | "agent";

export type RunStatus = "idle" | "running" | "done" | "stopped" | "error";

export type StepProgressStatus =
  | "pending"
  | "running"
  | "done"
  | "stopped"
  | "error"
  | "skipped";

export type SkillId =
  | "skill_data_preparation"
  | "skill_eda"
  | "skill_kpi"
  | "skill_diagnosis";

export type CheckSeverity = "blocker" | "warning" | "info";

export type StepStatus = "passed" | "warning" | "stopped" | "skipped";

export type AgentRunStatus = "completed" | "completed_with_warnings" | "stopped";

export interface InputFileSummary {
  fileName: string;
  bytes: number;
  rows: number | null;
}

export interface StepCheckResult {
  id: string;
  severity: CheckSeverity;
  passed: boolean;
  detail: string;
}

export interface AgentCheckpointItem {
  id: string;
  step: SkillId;
  severity: CheckSeverity;
  passed: boolean;
  detail: string;
}

export interface AgentWarningItem {
  code: string;
  message: string;
  step: SkillId;
}

export interface AgentStepResult {
  skillId: SkillId;
  skillName: string;
  status: StepStatus;
  startedAt: string;
  endedAt: string;
  durationMs: number;
  checks: StepCheckResult[];
  output: unknown | null;
}

export interface AgentRunResult {
  runId: string;
  source: "builtin" | "upload";
  startedAt: string;
  endedAt: string;
  durationMs: number;
  status: AgentRunStatus;
  stoppedAt?: {
    step: SkillId;
    code: string;
    message: string;
    details?: unknown;
  };
  steps: AgentStepResult[];
  checkpoints: AgentCheckpointItem[];
  warnings: AgentWarningItem[];
  inputSummary: InputFileSummary[];
  stateUnchanged?: true;
}

export interface InsightReportResponse {
  ok: true;
  generatedAt: string;
  source: "builtin" | "upload";
  agentStatus: AgentRunStatus;
  warnings: AgentWarningItem[];
  metricExplanations: unknown;
  drivers: unknown;
  insights: Array<{
    id: string;
    category: string;
    headline: string;
    finding: string;
    evidence: string[];
    businessMeaning: string;
    nextChecks: string[];
    limitation: string;
  }>;
  actions: Array<{
    id: string;
    title: string;
    owner: string;
    audience: string;
    how: string[];
    kpi: string[];
    limitation: string;
    evidenceRefs: string[];
  }>;
  generatedBy: "rules";
  durationMs: number;
}

export interface RunTimings {
  agentMs: number | null;
  insightsMs: number | null;
  totalMs: number | null;
}

export interface RunState {
  status: RunStatus;
  currentStep: "agent" | "insights" | null;
  stepProgress: {
    agent: StepProgressStatus;
    insights: StepProgressStatus;
  };
  timings: RunTimings;
  inputKey: string | null;
  source: "builtin" | "upload";
  agent: AgentRunResult | null;
  insights: InsightReportResponse | null;
  stopInfo: { code: string; message: string } | null;
  errorInfo: {
    step: "agent" | "insights";
    code: string;
    message: string;
  } | null;
}
