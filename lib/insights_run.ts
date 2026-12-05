import {
  type AgentRunInput,
  type AgentRunResult,
  type AgentRunStatus,
  type AgentWarningItem,
  runAgent,
  type SkillKpiOutput,
} from "./agent";
import { computeDrivers, type DriversResult } from "./drivers";
import type { EdaResult } from "./eda";
import {
  type EdaExplanation,
  explainEda,
  explainKpis,
  type ExplainedKpiItem,
} from "./explain";
import {
  type ActionItem,
  buildInsights,
  type InsightItem,
} from "./insights";
import { runPipeline } from "./pipeline";
import { runPipelineFromSources } from "./pipeline_input";

export interface InsightReport {
  ok: true;
  generatedAt: string;
  source: "builtin" | "upload";
  agentStatus: AgentRunStatus;
  warnings: AgentWarningItem[];
  metricExplanations: {
    eda: EdaExplanation;
    kpi: ExplainedKpiItem[];
  };
  drivers: DriversResult;
  insights: InsightItem[];
  actions: ActionItem[];
  generatedBy: "rules";
  durationMs: number;
}

export interface InsightStoppedReport {
  ok: false;
  agent: AgentRunResult;
}

export type InsightsRunResult = InsightReport | InsightStoppedReport;

function assertFiniteReport(value: unknown, loc = "root"): void {
  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      throw new Error(
        `NON_FINITE_INSIGHT_VALUE: Giá trị số không hữu hạn (${String(value)}) tại ${loc}.`
      );
    }
    return;
  }
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) {
      assertFiniteReport(value[i], `${loc}[${i}]`);
    }
    return;
  }
  if (value && typeof value === "object") {
    for (const [k, v] of Object.entries(value)) {
      assertFiniteReport(v, `${loc}.${k}`);
    }
  }
}

/**
 * Orchestrate runAgent -> pipeline enriched rows -> computeDrivers -> explainEda/explainKpis
 * -> rule-based buildInsights without any AI/LLM calls.
 */
export async function runInsights(
  input: AgentRunInput
): Promise<InsightsRunResult> {
  const startedAt = performance.now();
  const agent = await runAgent(input);

  if (agent.status === "stopped") {
    return {
      ok: false,
      agent,
    };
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

  const edaStep = agent.steps.find((s) => s.skillId === "skill_eda");
  const kpiStep = agent.steps.find((s) => s.skillId === "skill_kpi");
  if (!edaStep?.output || !kpiStep?.output) {
    throw new Error(
      "MISSING_SKILL_OUTPUT: Thiếu kết quả từ skill_eda hoặc skill_kpi."
    );
  }

  const edaOutput = edaStep.output as EdaResult;
  const kpiOutput = kpiStep.output as SkillKpiOutput;

  const drivers = computeDrivers(pipeline.enriched.rows);
  const edaExplanation = explainEda(edaOutput);
  const kpiExplanation = explainKpis(
    kpiOutput.kpis.q3,
    kpiOutput.kpis.q4,
    kpiOutput.kpis.year2025,
    kpiOutput.definitions
  );
  const built = buildInsights({ agentResult: agent, drivers });

  const durationMs = Math.round(performance.now() - startedAt);

  const report: InsightReport = {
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
    durationMs,
  };

  assertFiniteReport(report, "InsightReport");
  return report;
}
