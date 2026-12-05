import {
  type AgentRunInput,
  type AgentRunResult,
  runAgent,
  type SkillDataPreparationOutput,
  type SkillDiagnosisOutput,
  type SkillKpiOutput,
} from "../agent";
import {
  type AiStatus,
  buildRuleExecutiveSummary,
  generateAiInsights,
  type InsightProvenance,
} from "../ai/ai_insight";
import type { AiValidationResult } from "../ai/validate";
import { computeDrivers, type DriversResult } from "../drivers";
import type { EdaResult } from "../eda";
import { explainEda, explainKpis } from "../explain";
import {
  type ActionItem,
  buildInsights,
  type InsightItem,
} from "../insights";
import type { InsightReport } from "../insights_run";
import { type Gate1FileResult, runPipeline } from "../pipeline";
import { runPipelineFromSources } from "../pipeline_input";
import { buildQualityReport, type QualityReport } from "../quality";

export type ReportAiStatus = AiStatus | "skipped_time";

export interface ReportAiMeta {
  status: ReportAiStatus;
  model: string | null;
  attempts: number;
  errorCode: string | null;
  validation: AiValidationResult;
  durationMs: number;
}

export interface ReportBundleStopped {
  ok: false;
  agent: AgentRunResult;
}

export interface ReportBundleSuccess {
  ok: true;
  agent: AgentRunResult;
  insightReport: InsightReport;
  qualityReport: QualityReport;
  gate1Results: Gate1FileResult[];
  prepOutput: SkillDataPreparationOutput;
  edaOutput: EdaResult;
  kpiOutput: SkillKpiOutput;
  diagnosisOutput: SkillDiagnosisOutput;
  drivers: DriversResult;
  insights: InsightItem[];
  actions: ActionItem[];
  executiveSummary: string;
  provenance: InsightProvenance;
  ai: ReportAiMeta;
  comparable: boolean;
  durationMs: number;
}

export type ReportBundleResult = ReportBundleStopped | ReportBundleSuccess;

const TOTAL_BUDGET_MS = 50_000;
const MIN_AI_REMAINING_MS = 8_000;

function assertFiniteBundle(value: unknown, loc = "bundle"): void {
  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      throw new Error(
        `NON_FINITE_REPORT_VALUE: Giá trị số không hữu hạn (${String(value)}) tại ${loc}.`
      );
    }
    return;
  }
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) {
      assertFiniteBundle(value[i], `${loc}[${i}]`);
    }
    return;
  }
  if (value && typeof value === "object") {
    for (const [k, v] of Object.entries(value)) {
      assertFiniteBundle(v, `${loc}.${k}`);
    }
  }
}

function buildRulesProvenance(
  insights: readonly InsightItem[],
  actions: readonly ActionItem[]
): InsightProvenance {
  const insProv: InsightProvenance["insights"] = {};
  for (const ins of insights) {
    insProv[ins.id] = {
      headline: "rules",
      finding: "rules",
      businessMeaning: "rules",
    };
  }
  const actProv: InsightProvenance["actions"] = {};
  for (const act of actions) {
    actProv[act.id] = { title: "rules" };
  }
  return {
    insights: insProv,
    actions: actProv,
    executiveSummary: "rules",
  };
}

function cloneRuleInsights(items: readonly InsightItem[]): InsightItem[] {
  return items.map((i) => ({
    ...i,
    evidence: [...i.evidence],
    nextChecks: [...i.nextChecks],
  }));
}

function cloneRuleActions(items: readonly ActionItem[]): ActionItem[] {
  return items.map((a) => ({
    ...a,
    how: [...a.how],
    kpi: [...a.kpi],
    evidenceRefs: [...a.evidenceRefs],
  }));
}

/**
 * Run Agent once, construct full InsightReport + QualityReport + Skill outputs,
 * and optionally rewrite phrasing via Module 12 Gemini within remaining 50s budget.
 * Never throws AI errors; falls back to Module 11 rule-based text cleanly.
 */
export async function runReportBundle(
  input: AgentRunInput,
  opts?: { useAi?: boolean }
): Promise<ReportBundleResult> {
  const startedAt = performance.now();
  const agent = await runAgent(input);

  if (agent.status === "stopped") {
    return { ok: false, agent };
  }

  const pipeline =
    input.source === "builtin"
      ? await runPipeline()
      : await runPipelineFromSources(input.files);

  if (!pipeline.ok) {
    throw new Error(
      "UNEXPECTED_PIPELINE_FAILURE: Agent hoàn tất nhưng pipeline không trả dữ liệu sạch."
    );
  }

  const prepStep = agent.steps.find(
    (s) => s.skillId === "skill_data_preparation"
  );
  const edaStep = agent.steps.find((s) => s.skillId === "skill_eda");
  const kpiStep = agent.steps.find((s) => s.skillId === "skill_kpi");
  const diagStep = agent.steps.find((s) => s.skillId === "skill_diagnosis");

  if (
    !prepStep?.output ||
    !edaStep?.output ||
    !kpiStep?.output ||
    !diagStep?.output
  ) {
    throw new Error(
      "MISSING_SKILL_OUTPUT: Thiếu kết quả đầu ra từ một trong 4 Skill của Agent."
    );
  }

  const prepOutput = prepStep.output as SkillDataPreparationOutput;
  const edaOutput = edaStep.output as EdaResult;
  const kpiOutput = kpiStep.output as SkillKpiOutput;
  const diagnosisOutput = diagStep.output as SkillDiagnosisOutput;

  const qualityReport = buildQualityReport(
    pipeline.rawTexts.sources,
    pipeline.prep,
    pipeline.enriched,
    pipeline.durationMs
  );
  const gate1Results: Gate1FileResult[] = pipeline.rawTexts.sources.map(
    ({ fileName }) => {
      // Reuse raw source count cleanly via gate1Results from pipeline when available
      const found = qualityReport.reconciliation.rawBySource[fileName] ?? 0;
      const colList = [
        "record_id",
        "record_date",
        "branch_id",
        "product_id",
        "dealer_id",
        "channel",
        "quantity",
        "unit_price",
        "unit_cost",
        "discount_rate",
        "status",
        "lead_days",
      ];
      return {
        fileName,
        ok: true,
        errors: [],
        warnings:
          found < 100
            ? [`Số dòng dữ liệu (${found}) thấp hơn mức khuyến nghị 100 dòng.`]
            : [],
        rowCount: found,
        mappedHeaders: colList,
      };
    }
  );

  const drivers = computeDrivers(pipeline.enriched.rows);
  const edaExplanation = explainEda(edaOutput);
  const kpiExplanation = explainKpis(
    kpiOutput.kpis.q3,
    kpiOutput.kpis.q4,
    kpiOutput.kpis.year2025,
    kpiOutput.definitions
  );
  const built = buildInsights({ agentResult: agent, drivers });

  const insightReport: InsightReport = {
    ok: true,
    generatedAt: new Date().toISOString(),
    source: input.source,
    agentStatus: agent.status,
    warnings: agent.warnings,
    metricExplanations: {
      eda: edaExplanation,
      kpi: kpiExplanation,
    },
    drivers,
    insights: built.insights,
    actions: built.actions,
    generatedBy: built.generatedBy,
    durationMs: Math.round(performance.now() - startedAt),
  };

  assertFiniteBundle(insightReport, "InsightReport");

  const ruleInsights = cloneRuleInsights(insightReport.insights);
  const ruleActions = cloneRuleActions(insightReport.actions);
  const ruleExecSummary = buildRuleExecutiveSummary(insightReport);
  const ruleProvenance = buildRulesProvenance(ruleInsights, ruleActions);

  let finalInsights = ruleInsights;
  let finalActions = ruleActions;
  let finalExecutiveSummary = ruleExecSummary;
  let finalProvenance = ruleProvenance;
  let aiMeta: ReportAiMeta = {
    status: "skipped",
    model: null,
    attempts: 0,
    errorCode: null,
    validation: { passed: true, errors: [] },
    durationMs: 0,
  };

  if (opts?.useAi === true) {
    const elapsedMs = performance.now() - startedAt;
    const remainingMs = TOTAL_BUDGET_MS - elapsedMs;

    if (remainingMs < MIN_AI_REMAINING_MS) {
      aiMeta = {
        status: "skipped_time",
        model: null,
        attempts: 0,
        errorCode: "AI_TIME_BUDGET_LOW",
        validation: {
          passed: false,
          errors: [
            `Thời gian còn lại (${Math.round(remainingMs)} ms) nhỏ hơn ${MIN_AI_REMAINING_MS} ms nên bỏ qua AI.`,
          ],
        },
        durationMs: 0,
      };
    } else {
      const aiStart = performance.now();
      let timerId: ReturnType<typeof setTimeout> | undefined;
      try {
        const timeoutSentinel = Symbol("ai_time_budget_exceeded");
        const timeoutPromise = new Promise<typeof timeoutSentinel>((resolve) => {
          timerId = setTimeout(() => resolve(timeoutSentinel), remainingMs);
        });

        const raceRes = await Promise.race([
          generateAiInsights(insightReport),
          timeoutPromise,
        ]);

        if (raceRes === timeoutSentinel) {
          aiMeta = {
            status: "skipped_time",
            model: null,
            attempts: 0,
            errorCode: "AI_TIME_BUDGET_EXCEEDED",
            validation: {
              passed: false,
              errors: ["Vượt thời gian chờ cho phép khi gọi AI."],
            },
            durationMs: Math.round(performance.now() - aiStart),
          };
        } else {
          aiMeta = raceRes.ai;
          if (raceRes.ai.status === "used") {
            finalInsights = raceRes.insights;
            finalActions = raceRes.actions;
            finalExecutiveSummary = raceRes.executiveSummary;
            finalProvenance = raceRes.provenance;
          }
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : "AI_UNEXPECTED_ERROR";
        aiMeta = {
          status: "failed_fallback",
          model: null,
          attempts: 0,
          errorCode: "AI_BAD_RESPONSE",
          validation: { passed: false, errors: [msg] },
          durationMs: Math.round(performance.now() - aiStart),
        };
      } finally {
        if (timerId !== undefined) {
          clearTimeout(timerId);
        }
      }
    }
  }

  return {
    ok: true,
    agent,
    insightReport,
    qualityReport,
    gate1Results,
    prepOutput,
    edaOutput,
    kpiOutput,
    diagnosisOutput,
    drivers,
    insights: finalInsights,
    actions: finalActions,
    executiveSummary: finalExecutiveSummary,
    provenance: finalProvenance,
    ai: aiMeta,
    comparable: built.comparable,
    durationMs: Math.round(performance.now() - startedAt),
  };
}
