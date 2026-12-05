import crypto from "node:crypto";
import { attributeReturnRateChange, type AttributionResult, verifyAttribution } from "./attribution";
import { parseCsv } from "./csv";
import { computeEda, type EdaResult, verifyHistogram } from "./eda";
import { decomposeQ3Q4, type DecomposeResult, verifyDecomposition } from "./decompose";
import {
  computeKpis,
  type KpiSummary,
  MONTHS_2025,
  MONTHS_Q3,
  MONTHS_Q4,
} from "./kpi";
import { runPipeline, type PipelineResult } from "./pipeline";
import { runPipelineFromSources } from "./pipeline_input";
import type { SourceFileInput } from "./prepare";
import { buildQualityReport, type QualityReport } from "./quality";
import {
  compareReturnRates,
  type ReturnRateComparisonResult,
} from "./returns";
import {
  type CheckSeverity,
  KPI_DEFINITIONS,
  type KpiDefinition,
  type SkillId,
  SKILLS,
} from "./skills/definitions";
import { loadTargets } from "./targets";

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

export type StepStatus = "passed" | "warning" | "stopped" | "skipped";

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

export interface SkillDataPreparationOutput {
  inputSummary: InputFileSummary[];
  reconciliation: QualityReport["reconciliation"];
  byFile: QualityReport["byFile"];
  quarantineByReason: QualityReport["quarantineByReason"];
  before: {
    normalization: QualityReport["before"]["normalization"];
  };
  gate2: QualityReport["gate2"];
  enrichChecks: {
    uniqueRecordIds: boolean;
    fanOutFree: boolean;
    eventJoinConsistent: boolean;
    revenueReconciled: boolean;
  };
  dimensionSource: "data_de03";
}

export interface SkillKpiOutput {
  kpis: {
    year2025: KpiSummary;
    q3: KpiSummary;
    q4: KpiSummary;
  };
  definitions: readonly KpiDefinition[];
}

export interface DiagnosisHeadlineDimension {
  dimension: "region" | "channel" | "category" | "segment";
  topGroup: string | null;
  delta: number | null;
  pctChange: number | null;
  shareOfTotalDelta: number | null;
}

export interface SkillDiagnosisOutput {
  decomposition: {
    region: DecomposeResult;
    channel: DecomposeResult;
    category: DecomposeResult;
    segment: DecomposeResult;
  };
  returnRates: {
    category: ReturnRateComparisonResult;
    region: ReturnRateComparisonResult;
    channel: ReturnRateComparisonResult;
    segment: ReturnRateComparisonResult;
    leadGroup: ReturnRateComparisonResult;
  };
  attribution: {
    category: AttributionResult;
    region: AttributionResult;
    channel: AttributionResult;
    segment: AttributionResult;
    leadGroup: AttributionResult;
  };
  headlineFacts: {
    comparable: boolean;
    totalDelta: number;
    dimensions: DiagnosisHeadlineDimension[];
    returnRateChange: {
      comparable: boolean;
      deltaTotalPP: number | null;
      pValue: number | null;
      significantGroups: number;
    };
  };
}

export interface AgentContext {
  source: "builtin" | "upload";
  uploadFiles?: SourceFileInput[];
  inputSummary?: InputFileSummary[];
  pipeline?: PipelineResult;
  quality?: QualityReport;
  dimensionSource: "data_de03";
  eda?: EdaResult;
  kpiOutput?: SkillKpiOutput;
  diagnosisOutput?: SkillDiagnosisOutput;
}

export interface RunSkillResult {
  checks: StepCheckResult[];
  output: unknown | null;
  warnings: AgentWarningItem[];
  stopped?: {
    code: string;
    message: string;
    blockers?: unknown;
  };
}

export type AgentRunStatus = "completed" | "completed_with_warnings" | "stopped";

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

export type AgentRunInput =
  | { source: "builtin" }
  | { source: "upload"; files: SourceFileInput[] };

export const MAX_UPLOAD_BYTES = 4_200_000;
export const UPLOAD_FILENAME_REGEX = /^[A-Za-z0-9._-]{1,80}\.csv$/i;
export const INVALID_FILENAME_MSG =
  "Chỉ nhận tệp .csv với tên chỉ gồm chữ, số, dấu chấm, gạch ngang, gạch dưới";

export type UploadValidationResult =
  | { ok: true; files: SourceFileInput[]; totalBytes: number }
  | { ok: false; status: 400 | 413; error: string };

/**
 * Shared validator for upload payloads used across POST /api/agent/run and POST /api/agent/export.
 */
export function validateUploadFiles(rawFiles: unknown): UploadValidationResult {
  if (!Array.isArray(rawFiles) || rawFiles.length < 1 || rawFiles.length > 3) {
    return {
      ok: false,
      status: 400,
      error: "INVALID_UPLOAD_COUNT: Chế độ tải lên chỉ nhận từ 1 đến 3 tệp CSV.",
    };
  }

  const seenNames = new Set<string>();
  const validated: SourceFileInput[] = [];
  let totalBytes = 0;

  for (const item of rawFiles) {
    if (!item || typeof item !== "object") {
      return {
        ok: false,
        status: 400,
        error: "INVALID_UPLOAD_ITEM: Mỗi phần tử tệp phải là object { fileName, text }.",
      };
    }

    const candidate = item as { fileName?: unknown; text?: unknown };
    if (
      typeof candidate.fileName !== "string" ||
      !UPLOAD_FILENAME_REGEX.test(candidate.fileName)
    ) {
      return {
        ok: false,
        status: 400,
        error: `INVALID_FILENAME: ${INVALID_FILENAME_MSG}`,
      };
    }

    const lowerName = candidate.fileName.toLowerCase();
    if (seenNames.has(lowerName)) {
      return {
        ok: false,
        status: 400,
        error: `DUPLICATE_FILENAME: Không được trùng tên tệp tải lên ("${candidate.fileName}").`,
      };
    }
    seenNames.add(lowerName);

    if (typeof candidate.text !== "string") {
      return {
        ok: false,
        status: 400,
        error: `INVALID_FILE_TEXT: Nội dung tệp "${candidate.fileName}" phải là chuỗi.`,
      };
    }

    totalBytes += Buffer.byteLength(candidate.text, "utf8");
    validated.push({
      fileName: candidate.fileName,
      text: candidate.text,
    });
  }

  if (totalBytes > MAX_UPLOAD_BYTES) {
    return {
      ok: false,
      status: 413,
      error: `PAYLOAD_TOO_LARGE: Tổng dung lượng các tệp tải lên (${totalBytes} byte) vượt quá giới hạn ${MAX_UPLOAD_BYTES} byte. Thân yêu cầu JSON không được vượt 4.500.000 byte do giới hạn nền tảng.`,
    };
  }

  return { ok: true, files: validated, totalBytes };
}

function safeCountCsvRows(text: string): number | null {
  try {
    return parseCsv(text).rows.length;
  } catch {
    return null;
  }
}

function summarizeInputFiles(sources: SourceFileInput[]): InputFileSummary[] {
  return sources.map((s) => ({
    fileName: s.fileName,
    bytes: Buffer.byteLength(s.text, "utf8"),
    rows: safeCountCsvRows(s.text),
  }));
}

function extractErrorCode(error: unknown): { code: string; message: string } {
  const message =
    error instanceof Error ? error.message : String(error ?? "UNKNOWN_ERROR");
  const colonIdx = message.indexOf(":");
  if (colonIdx > 0) {
    const prefix = message.slice(0, colonIdx).trim();
    if (/^[A-Z0-9_]+$/.test(prefix)) {
      return { code: prefix, message };
    }
  }
  return { code: "SKILL_EXECUTION_ERROR", message };
}

function ensureNoNonFiniteValues(value: unknown, pathLabel = "root"): void {
  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      throw new Error(
        `NON_FINITE_NUMBER: Phát hiện giá trị không hữu hạn (${String(value)}) tại ${pathLabel}.`
      );
    }
    return;
  }
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) {
      ensureNoNonFiniteValues(value[i], `${pathLabel}[${i}]`);
    }
    return;
  }
  if (value && typeof value === "object") {
    for (const [k, v] of Object.entries(value)) {
      ensureNoNonFiniteValues(v, `${pathLabel}.${k}`);
    }
  }
}

function isKpiNullsExplained(kpis: KpiSummary, periodLabel: string): string[] {
  const missing: string[] = [];
  const hasNull =
    kpis.grossMargin === null ||
    kpis.aov === null ||
    kpis.returnRate === null ||
    kpis.targetAttainment === null;
  if (hasNull && kpis.naReasons.length === 0) {
    missing.push(`${periodLabel} thiếu giải thích naReasons khi có KPI null`);
  }
  return missing;
}

/**
 * Execute exactly one named Skill on the shared AgentContext using the verified
 * production modules without duplicating business calculations.
 */
export async function runSkill(
  skillId: SkillId,
  ctx: AgentContext
): Promise<RunSkillResult> {
  if (skillId === "skill_data_preparation") {
    if (ctx.source === "upload") {
      ctx.inputSummary = summarizeInputFiles(ctx.uploadFiles ?? []);
    }

    const pipeline =
      ctx.source === "builtin"
        ? await runPipeline()
        : await runPipelineFromSources(ctx.uploadFiles ?? []);
    ctx.pipeline = pipeline;
    ctx.dimensionSource = "data_de03";

    if (!pipeline.ok) {
      if (!ctx.inputSummary) {
        ctx.inputSummary = pipeline.gate1Results.map((g) => ({
          fileName: g.fileName,
          bytes: 0,
          rows: g.rowCount,
        }));
      }
      const failedSummary = pipeline.gate1Results
        .filter((g) => !g.ok)
        .map((g) => `${g.fileName}: ${g.errors.join("; ")}`)
        .join(" | ");

      return {
        checks: [
          {
            id: "CP_GATE1",
            severity: "blocker",
            passed: false,
            detail: `Gate 1 thất bại: ${failedSummary}`,
          },
        ],
        output: null,
        warnings: [],
        stopped: {
          code: "GATE1_FAILED",
          message: `Gate 1 không đạt cấu trúc tệp: ${failedSummary}`,
        },
      };
    }

    ctx.inputSummary = summarizeInputFiles(pipeline.rawTexts.sources);

    const quality = buildQualityReport(
      pipeline.rawTexts.sources,
      pipeline.prep,
      pipeline.enriched,
      pipeline.durationMs
    );
    ctx.quality = quality;

    const recon = quality.reconciliation;
    const reconPassed =
      recon.balanced &&
      recon.rawTotal === recon.clean + recon.quarantine + recon.duplicates;

    const enrichChecks = pipeline.enriched.summary.checks;
    const joinPassed =
      enrichChecks.uniqueRecordIds &&
      enrichChecks.fanOutFree &&
      enrichChecks.eventJoinConsistent &&
      enrichChecks.revenueReconciled;

    const gate2 = quality.gate2;

    const checks: StepCheckResult[] = [
      {
        id: "CP_GATE1",
        severity: "blocker",
        passed: true,
        detail: `${pipeline.rawTexts.sources.length} tệp đạt Gate 1 (rawTotal=${recon.rawTotal}).`,
      },
      {
        id: "CP_RECONCILIATION",
        severity: "blocker",
        passed: reconPassed,
        detail: `${recon.rawTotal} = clean ${recon.clean} + quarantine ${recon.quarantine} + duplicates ${recon.duplicates} (balanced=${reconPassed}).`,
      },
      {
        id: "CP_JOIN_INTEGRITY",
        severity: "blocker",
        passed: joinPassed,
        detail: `uniqueRecordIds=${enrichChecks.uniqueRecordIds}, fanOutFree=${enrichChecks.fanOutFree}, eventJoinConsistent=${enrichChecks.eventJoinConsistent}, revenueReconciled=${enrichChecks.revenueReconciled}.`,
      },
      {
        id: "CP_GATE2",
        severity: "blocker",
        passed: gate2.ok,
        detail: gate2.ok
          ? `Gate 2 đạt (clean=${gate2.metrics.clean}, completed=${gate2.metrics.completedClean}).`
          : `Gate 2 chặn: ${gate2.blockers.map((b) => `${b.code}: ${b.message}`).join("; ")}`,
      },
      {
        id: "CP_GATE2_SOFT",
        severity: "warning",
        passed: gate2.warnings.length === 0,
        detail:
          gate2.warnings.length === 0
            ? "Không có cảnh báo mềm từ Gate 2."
            : gate2.warnings.map((w) => `${w.code}: ${w.message}`).join("; "),
      },
    ];

    if (!reconPassed) {
      return {
        checks,
        output: null,
        warnings: [],
        stopped: {
          code: "RECONCILIATION_FAILED",
          message: checks[1].detail,
        },
      };
    }

    if (!joinPassed) {
      return {
        checks,
        output: null,
        warnings: [],
        stopped: {
          code: "JOIN_INTEGRITY_FAILED",
          message: checks[2].detail,
        },
      };
    }

    if (!gate2.ok) {
      return {
        checks,
        output: null,
        warnings: [],
        stopped: {
          code: "GATE2_BLOCKED",
          message: `Gate 2 chặn: ${gate2.blockers.map((b) => `${b.code} (${b.message})`).join("; ")}`,
          blockers: gate2.blockers,
        },
      };
    }

    const warnings: AgentWarningItem[] = gate2.warnings.map((w) => ({
      code: w.code,
      message: w.message,
      step: "skill_data_preparation",
    }));

    const output: SkillDataPreparationOutput = {
      inputSummary: ctx.inputSummary,
      reconciliation: quality.reconciliation,
      byFile: quality.byFile,
      quarantineByReason: quality.quarantineByReason,
      before: {
        normalization: quality.before.normalization,
      },
      gate2,
      enrichChecks,
      dimensionSource: "data_de03",
    };

    return { checks, output, warnings };
  }

  if (!ctx.pipeline || !ctx.pipeline.ok) {
    throw new Error(
      `MISSING_PREREQUISITE: Skill "${skillId}" cần kết quả hợp lệ từ skill_data_preparation.`
    );
  }

  if (skillId === "skill_eda") {
    const eda = computeEda(ctx.pipeline.enriched.rows);
    ctx.eda = eda;

    verifyHistogram(eda.histogram, eda.summary.n);
    const histSum = eda.histogram.reduce((acc, b) => acc + b.count, 0);

    const month2025Set = new Set<string>(MONTHS_2025);
    const expected2025CompletedRev = ctx.pipeline.enriched.rows.reduce(
      (acc, r) =>
        r.status === "COMPLETED" && month2025Set.has(r.month)
          ? acc + r.revenue
          : acc,
      0
    );
    const monthlySum = eda.monthlyRevenue.reduce(
      (acc, m) => acc + m.revenue,
      0
    );
    const monthlyOk = monthlySum === expected2025CompletedRev;
    if (!monthlyOk) {
      throw new Error(
        `MONTHLY_REVENUE_MISMATCH: Tổng 12 tháng (${monthlySum}) khác tổng COMPLETED 2025 (${expected2025CompletedRev}).`
      );
    }

    const corrValid =
      eda.correlation.pearson !== null && eda.correlation.spearman !== null;

    const checks: StepCheckResult[] = [
      {
        id: "EDA_HISTOGRAM_SUM",
        severity: "blocker",
        passed: histSum === eda.summary.n,
        detail: `Tổng histogram=${histSum} / n=${eda.summary.n}.`,
      },
      {
        id: "EDA_MONTHLY_SUM",
        severity: "blocker",
        passed: monthlyOk,
        detail: `Tổng doanh thu 12 tháng 2025=${monthlySum}.`,
      },
      {
        id: "EDA_CORRELATION_VALID",
        severity: "warning",
        passed: corrValid,
        detail: corrValid
          ? `pairs=${eda.correlation.pairs}, spearman=${eda.correlation.spearman}.`
          : eda.correlation.reason ??
            "Không tính được tương quan do thiếu cặp hợp lệ hoặc phương sai bằng 0.",
      },
    ];

    const warnings: AgentWarningItem[] = [];
    if (!corrValid) {
      warnings.push({
        code: "EDA_CORRELATION_UNAVAILABLE",
        message: checks[2].detail,
        step: "skill_eda",
      });
    }

    return { checks, output: eda, warnings };
  }

  if (skillId === "skill_kpi") {
    const targets = loadTargets();
    const rows = ctx.pipeline.enriched.rows;

    const year2025 = computeKpis(rows, targets, MONTHS_2025);
    const q3 = computeKpis(rows, targets, MONTHS_Q3);
    const q4 = computeKpis(rows, targets, MONTHS_Q4);

    const missingReasons = [
      ...isKpiNullsExplained(year2025, "year2025"),
      ...isKpiNullsExplained(q3, "Q3"),
      ...isKpiNullsExplained(q4, "Q4"),
    ];

    const checks: StepCheckResult[] = [
      {
        id: "KPI_TARGET_JOIN",
        severity: "info",
        passed: true,
        detail: `Khớp ${year2025.targetKeysMatched} khóa (tháng, chi nhánh); doanh thu chưa có chỉ tiêu unmatchedRevenue=${year2025.unmatchedRevenue}.`,
      },
      {
        id: "KPI_NA_EXPLAINED",
        severity: "warning",
        passed: missingReasons.length === 0,
        detail:
          missingReasons.length === 0
            ? "Mọi chỉ số null (nếu có) đều có lý do trong naReasons."
            : missingReasons.join("; "),
      },
    ];

    const warnings: AgentWarningItem[] = [];
    if (missingReasons.length > 0) {
      warnings.push({
        code: "KPI_NA_UNEXPLAINED",
        message: missingReasons.join("; "),
        step: "skill_kpi",
      });
    }

    const output: SkillKpiOutput = {
      kpis: { year2025, q3, q4 },
      definitions: KPI_DEFINITIONS,
    };
    ctx.kpiOutput = output;

    return { checks, output, warnings };
  }

  if (skillId === "skill_diagnosis") {
    const rows = ctx.pipeline.enriched.rows;

    const decomposition = {
      region: decomposeQ3Q4(rows, "region"),
      channel: decomposeQ3Q4(rows, "channel"),
      category: decomposeQ3Q4(rows, "category"),
      segment: decomposeQ3Q4(rows, "segment"),
    };

    const decompList: DecomposeResult[] = [
      decomposition.region,
      decomposition.channel,
      decomposition.category,
      decomposition.segment,
    ];
    for (const d of decompList) {
      verifyDecomposition(d.groups, d.totalDelta);
    }

    const returnRates = {
      category: compareReturnRates(rows, "category"),
      region: compareReturnRates(rows, "region"),
      channel: compareReturnRates(rows, "channel"),
      segment: compareReturnRates(rows, "segment"),
      leadGroup: compareReturnRates(rows, "leadGroup"),
    };

    const attribution = {
      category: attributeReturnRateChange(rows, "category"),
      region: attributeReturnRateChange(rows, "region"),
      channel: attributeReturnRateChange(rows, "channel"),
      segment: attributeReturnRateChange(rows, "segment"),
      leadGroup: attributeReturnRateChange(rows, "leadGroup"),
    };

    const attrList: AttributionResult[] = [
      attribution.category,
      attribution.region,
      attribution.channel,
      attribution.segment,
      attribution.leadGroup,
    ];
    for (const a of attrList) {
      if (a.comparable && a.deltaTotalPP !== null) {
        verifyAttribution(a.groups, a.deltaTotalPP);
      }
    }

    const allDecompComparable = decompList.every((d) => d.comparable);
    const allAttrComparable = attrList.every((a) => a.comparable);
    const comparable = allDecompComparable && allAttrComparable;

    const checks: StepCheckResult[] = [
      {
        id: "CP_DECOMPOSITION",
        severity: "blocker",
        passed: true,
        detail: `Cả 4 chiều phân rã (region, channel, category, segment) đối soát riêng từng chiều khớp totalDelta=${decomposition.region.totalDelta}.`,
      },
      {
        id: "CP_ATTRIBUTION",
        severity: "blocker",
        passed: true,
        detail: comparable
          ? `Cả 5 chiều phân rã tỷ lệ trả lại khớp deltaTotalPP=${attribution.category.deltaTotalPP}.`
          : "Các chiều đều xử lý an toàn ở trạng thái comparable=false (không đủ Q3/Q4).",
      },
      {
        id: "CP_COMPARABLE_Q3_Q4",
        severity: "warning",
        passed: comparable,
        detail: comparable
          ? "Đủ dữ liệu Q3 và Q4 để so sánh và chẩn đoán biến động."
          : attribution.category.message ??
            decomposition.region.message ??
            "Không đủ dữ liệu Q3 hoặc Q4 để so sánh Q3 và Q4.",
      },
    ];

    const warnings: AgentWarningItem[] = [];
    if (!comparable) {
      warnings.push({
        code: "INSUFFICIENT_Q3_Q4",
        message: checks[2].detail,
        step: "skill_diagnosis",
      });
    }

    const headlineDimensions: DiagnosisHeadlineDimension[] = decompList.map(
      (d) => {
        const top = d.groups[0];
        return {
          dimension: d.dimension,
          topGroup: top ? top.group : null,
          delta: top ? top.delta : null,
          pctChange: top ? top.pctChange : null,
          shareOfTotalDelta: top ? top.shareOfTotalDelta : null,
        };
      }
    );

    const significantGroups = attrList.reduce(
      (sum, a) => sum + a.numGroupsSignificant,
      0
    );

    const output: SkillDiagnosisOutput = {
      decomposition,
      returnRates,
      attribution,
      headlineFacts: {
        comparable,
        totalDelta: decomposition.region.totalDelta,
        dimensions: headlineDimensions,
        returnRateChange: {
          comparable,
          deltaTotalPP: attribution.category.deltaTotalPP,
          pValue: attribution.category.overallTest.pValue,
          significantGroups,
        },
      },
    };
    ctx.diagnosisOutput = output;

    return { checks, output, warnings };
  }

  throw new Error(`UNKNOWN_SKILL: Không tồn tại Skill "${String(skillId)}".`);
}

/**
 * Orchestrate the 4 Skills in sequence using real wall-clock timestamps, stopping
 * immediately on blocker failures or thrown domain errors while skipping downstream skills.
 */
export async function runAgent(input: AgentRunInput): Promise<AgentRunResult> {
  const runId = crypto.randomUUID();
  const runStartedPerf = performance.now();
  const runStartedAt = new Date().toISOString();

  const ctx: AgentContext = {
    source: input.source,
    uploadFiles: input.source === "upload" ? input.files : undefined,
    inputSummary:
      input.source === "upload" ? summarizeInputFiles(input.files) : [],
    dimensionSource: "data_de03",
  };

  const steps: AgentStepResult[] = [];
  const checkpoints: AgentCheckpointItem[] = [];
  const warnings: AgentWarningItem[] = [];

  let stoppedAt: AgentRunResult["stoppedAt"] | undefined;
  let hasAnyWarning = false;

  for (const skill of SKILLS) {
    if (stoppedAt) {
      const skippedNow = new Date().toISOString();
      steps.push({
        skillId: skill.id,
        skillName: skill.name,
        status: "skipped",
        startedAt: skippedNow,
        endedAt: skippedNow,
        durationMs: 0,
        checks: [],
        output: null,
      });
      continue;
    }

    const stepStartPerf = performance.now();
    const stepStartedAt = new Date().toISOString();

    try {
      const outcome = await runSkill(skill.id, ctx);
      const stepEndedAt = new Date().toISOString();
      const stepDurationMs = Number(
        (performance.now() - stepStartPerf).toFixed(2)
      );

      for (const chk of outcome.checks) {
        checkpoints.push({
          id: chk.id,
          step: skill.id,
          severity: chk.severity,
          passed: chk.passed,
          detail: chk.detail,
        });
      }

      if (outcome.stopped) {
        stoppedAt = {
          step: skill.id,
          code: outcome.stopped.code,
          message: outcome.stopped.message,
          ...(outcome.stopped.blockers !== undefined
            ? { details: { blockers: outcome.stopped.blockers } }
            : {}),
        };
        steps.push({
          skillId: skill.id,
          skillName: skill.name,
          status: "stopped",
          startedAt: stepStartedAt,
          endedAt: stepEndedAt,
          durationMs: stepDurationMs,
          checks: outcome.checks,
          output: null,
        });
        continue;
      }

      const hasStepWarning = outcome.checks.some(
        (c) => c.severity === "warning" && !c.passed
      );
      if (hasStepWarning || outcome.warnings.length > 0) {
        hasAnyWarning = true;
        warnings.push(...outcome.warnings);
      }

      const stepStatus: StepStatus = hasStepWarning ? "warning" : "passed";
      steps.push({
        skillId: skill.id,
        skillName: skill.name,
        status: stepStatus,
        startedAt: stepStartedAt,
        endedAt: stepEndedAt,
        durationMs: stepDurationMs,
        checks: outcome.checks,
        output: outcome.output,
      });
    } catch (err) {
      const stepEndedAt = new Date().toISOString();
      const stepDurationMs = Number(
        (performance.now() - stepStartPerf).toFixed(2)
      );
      const { code, message } = extractErrorCode(err);

      const errCheckId =
        skill.checks.find((c) => c.severity === "blocker")?.id ?? skill.id;
      const errCheck: StepCheckResult = {
        id: errCheckId,
        severity: "blocker",
        passed: false,
        detail: message,
      };
      checkpoints.push({
        id: errCheck.id,
        step: skill.id,
        severity: errCheck.severity,
        passed: false,
        detail: message,
      });

      stoppedAt = {
        step: skill.id,
        code,
        message,
      };

      steps.push({
        skillId: skill.id,
        skillName: skill.name,
        status: "stopped",
        startedAt: stepStartedAt,
        endedAt: stepEndedAt,
        durationMs: stepDurationMs,
        checks: [errCheck],
        output: null,
      });
    }
  }

  const runEndedAt = new Date().toISOString();
  const runDurationMs = Math.round(performance.now() - runStartedPerf);

  const status: AgentRunStatus = stoppedAt
    ? "stopped"
    : hasAnyWarning
      ? "completed_with_warnings"
      : "completed";

  const result: AgentRunResult = {
    runId,
    source: input.source,
    startedAt: runStartedAt,
    endedAt: runEndedAt,
    durationMs: runDurationMs,
    status,
    ...(stoppedAt ? { stoppedAt } : {}),
    steps,
    checkpoints,
    warnings,
    inputSummary: ctx.inputSummary ?? [],
    ...(status === "stopped" ? { stateUnchanged: true as const } : {}),
  };

  ensureNoNonFiniteValues(result, "AgentRunResult");
  return result;
}
