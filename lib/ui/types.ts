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

// ----- Skill 1: Data Preparation & Quality -----
export interface FileNormalizationStats {
  dateNotIso: number;
  numericWithComma: Record<string, number>;
  codeWhitespace: Record<string, number>;
  codeNotUppercase: Record<string, number>;
}

export interface FileReconciliationStats {
  clean: number;
  quarantine: number;
  duplicates: number;
}

export interface Gate2Finding {
  code: string;
  message: string;
}

export interface Gate2Result {
  ok: boolean;
  blockers: Gate2Finding[];
  warnings: Gate2Finding[];
  metrics: {
    rawTotal: number;
    clean: number;
    completedClean: number;
    cleanByQuarter: {
      Q3: number;
      Q4: number;
    };
  };
}

export interface SkillDataPreparationOutput {
  inputSummary: InputFileSummary[];
  reconciliation: {
    rawBySource: Record<string, number>;
    rawTotal: number;
    clean: number;
    quarantine: number;
    duplicates: number;
    balanced: boolean;
    cleanRatio: number;
  };
  byFile: Record<string, FileReconciliationStats>;
  quarantineByReason: Record<string, number>;
  before: {
    normalization: Record<string, FileNormalizationStats>;
  };
  gate2: Gate2Result;
  enrichChecks: {
    uniqueRecordIds: boolean;
    fanOutFree: boolean;
    eventJoinConsistent: boolean;
    revenueReconciled: boolean;
  };
  dimensionSource: "data_de03";
}

// ----- Skill 2: EDA -----
export interface RevenueSummary {
  n: number;
  mean: number | null;
  median: number | null;
  stdDdof1: number | null;
  stdDdof0: number | null;
  ddofNote: string;
  min: number | null;
  max: number | null;
  p25: number | null;
  p75: number | null;
  iqr: number | null;
  upperFence: number | null;
  lowerFence: number | null;
  nBelowLowerFence: number;
  nAboveUpperFence: number;
  percentileMethod: string;
  reason?: string;
}

export interface HistogramBin {
  from: number;
  to: number | null;
  label: string;
  count: number;
  pct: number;
}

export interface MonthlyRevenueItem {
  month: string;
  revenue: number;
  n: number;
}

export interface CorrelationResult {
  pairs: number;
  pearson: number | null;
  spearman: number | null;
  justification: string;
  interpretation: string;
  reason?: string;
}

export interface OutlierItem {
  record_id: string;
  revenue: number;
  quantity: number;
  unit_price: number;
  discount_rate: number;
  category: string;
  channel: string;
  region: string;
  multipleOfMedian: number | null;
  reasonText: string;
  reason?: string;
}

export interface EdaHypothesis {
  id: string;
  statement: string;
  evidenceRef: string;
  observation: string;
  limitation: string;
}

export interface EdaResult {
  summary: RevenueSummary;
  histogram: HistogramBin[];
  monthlyRevenue: MonthlyRevenueItem[];
  byCategory: Array<{
    category: string;
    n: number;
    sumRevenue: number;
    mean: number | null;
    median: number | null;
    p25: number | null;
    p75: number | null;
    min: number | null;
    max: number | null;
    reason?: string;
  }>;
  leadVsScore: {
    groups: Array<{
      group: string;
      label: string;
      n: number;
      pairs: number;
      meanScore: number | null;
      medianScore: number | null;
      meanRevenue: number | null;
      reason?: string;
    }>;
  };
  byDiscountBand: {
    bands: Array<{
      band: string;
      n: number;
      meanRevenue: number | null;
      meanQuantity: number | null;
      pairs: number;
      meanScore: number | null;
      reason?: string;
    }>;
    note: string;
  };
  correlation: CorrelationResult;
  outliers: OutlierItem[];
  outlierPolicy: string;
  hypotheses: EdaHypothesis[];
}

// ----- Skill 3: KPI -----
export type KpiId =
  | "revenue"
  | "grossProfit"
  | "grossMargin"
  | "aov"
  | "targetAttainment"
  | "returnRate";

export interface KpiDefinition {
  id: KpiId;
  name: string;
  formula: string;
  unit: string;
  dataLevel: string;
  numerator: string;
  denominator: string;
  zeroDenominator: string;
  meaning: string;
}

export interface KpiSummary {
  months: string[];
  rows: number;
  completed: number;
  returned: number;
  cancelled: number;
  revenue: number;
  grossProfit: number;
  grossMargin: number | null;
  aov: number | null;
  returnRate: number | null;
  targetAttainment: number | null;
  targetRevenue: number;
  targetKeysMatched: number;
  unmatchedRevenue: number;
  naReasons: string[];
}

export interface SkillKpiOutput {
  kpis: {
    year2025: KpiSummary;
    q3: KpiSummary;
    q4: KpiSummary;
  };
  definitions: readonly KpiDefinition[];
}

// ----- Skill 4: Diagnosis -----
export type DecomposeDimension = "region" | "channel" | "category" | "segment";

export interface DecomposeGroup {
  group: string;
  q3Revenue: number;
  q4Revenue: number;
  delta: number;
  pctChange: number | null;
  shareOfTotalDelta: number | null;
  rank: number;
}

export interface DecomposeResult {
  dimension: DecomposeDimension;
  comparable: boolean;
  message: string | null;
  totalQ3: number;
  totalQ4: number;
  totalDelta: number;
  pctChangeTotal: number | null;
  groups: DecomposeGroup[];
}

export type ReturnDimension =
  | "category"
  | "region"
  | "channel"
  | "segment"
  | "leadGroup";

export interface TwoProportionZTestResult {
  z: number | null;
  pValue: number | null;
  p1: number | null;
  p2: number | null;
  diffPP: number | null;
  reason: string | null;
}

export interface AttributionGroup {
  group: string;
  completed3: number;
  returned3: number;
  d3: number;
  r3: number | null;
  completed4: number;
  returned4: number;
  d4: number;
  r4: number | null;
  contributionPP: number | null;
  rateEffectPP: number | null;
  mixEffectPP: number | null;
  test: TwoProportionZTestResult;
  significantAt5pct: boolean;
  rank: number;
}

export interface AttributionResult {
  dimension: ReturnDimension;
  comparable: boolean;
  message: string | null;
  D3: number;
  D4: number;
  R3: number;
  R4: number;
  rate3: number | null;
  rate4: number | null;
  deltaTotalPP: number | null;
  overallTest: TwoProportionZTestResult;
  numGroupsSignificant: number;
  groups: AttributionGroup[];
  note: string;
}

export interface SkillDiagnosisOutput {
  decomposition: Record<DecomposeDimension, DecomposeResult>;
  returnRates: Record<ReturnDimension, unknown>;
  attribution: Record<ReturnDimension, AttributionResult>;
  headlineFacts: {
    comparable: boolean;
    totalDelta: number;
    dimensions: Array<{
      dimension: DecomposeDimension;
      topGroup: string | null;
      delta: number | null;
      pctChange: number | null;
      shareOfTotalDelta: number | null;
    }>;
    returnRateChange: {
      comparable: boolean;
      deltaTotalPP: number | null;
      pValue: number | null;
      significantGroups: number;
    };
  };
}

// ----- Insights & AI -----
export interface InsightItem {
  id: string;
  category: string;
  headline: string;
  finding: string;
  evidence: string[];
  businessMeaning: string;
  nextChecks: string[];
  limitation: string;
}

export interface ActionItem {
  id: string;
  title: string;
  owner: string;
  audience: string;
  how: string[];
  kpi: string[];
  limitation: string;
  evidenceRefs: string[];
}

export interface ExplainedEdaMetrics {
  n: string;
  mean: string;
  median: string;
  std: string;
  minmax: string;
  quartiles: string;
  fences: string;
}

export interface EdaExplanation {
  metrics: ExplainedEdaMetrics;
  meanVsMedian: string;
  correlation: string;
  hypotheses: Array<{
    id: string;
    statement: string;
    observation: string;
    verdict: string;
    limitation: string;
  }>;
}

export interface ExplainedKpiItem extends KpiDefinition {
  q3: number | null;
  q4: number | null;
  year2025: number | null;
  sentence: string;
}

export interface InsightReportResponse {
  ok: true;
  generatedAt: string;
  source: "builtin" | "upload";
  agentStatus: AgentRunStatus;
  warnings: AgentWarningItem[];
  metricExplanations: {
    eda: EdaExplanation;
    kpi: ExplainedKpiItem[];
  };
  drivers: unknown;
  insights: InsightItem[];
  actions: ActionItem[];
  generatedBy: "rules";
  durationMs: number;
}

export type AiStatus =
  | "used"
  | "not_configured"
  | "failed_fallback"
  | "skipped";

export type FieldSource = "gemini" | "rules";

export interface InsightProvenance {
  insights: Record<
    string,
    {
      headline: FieldSource;
      finding: FieldSource;
      businessMeaning: FieldSource;
    }
  >;
  actions: Record<string, { title: FieldSource }>;
  executiveSummary: FieldSource;
}

export interface AiInsightReportResponse
  extends Omit<InsightReportResponse, "generatedBy"> {
  generatedBy: FieldSource;
  executiveSummary: string;
  provenance: InsightProvenance;
  ruleBased: {
    insights: InsightItem[];
    actions: ActionItem[];
  };
  ai: {
    status: AiStatus;
    model: string | null;
    attempts: number;
    errorCode: string | null;
    validation: {
      passed: boolean;
      errors: string[];
    };
    durationMs: number;
  };
}

// ----- Skills Registry (/api/agent/skills) -----
export interface StopRule {
  checkId: string;
  skillId: SkillId;
  skillName: string;
  checkName: string;
  severity: CheckSeverity;
  action: "STOP" | "CONTINUE";
  condition: string;
  description: string;
}

export interface SkillsRegistryResponse {
  skills: Array<{
    id: SkillId;
    name: string;
    goal: string;
    inputs: string[];
    outputs: string[];
    howToCall: string;
    dependsOn: SkillId[];
    modules: string[];
    checks: Array<{
      id: string;
      name: string;
      severity: CheckSeverity;
      stopsAgent: boolean;
      condition: string;
    }>;
  }>;
  kpiDefinitions: readonly KpiDefinition[];
  stopRules: readonly StopRule[];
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
