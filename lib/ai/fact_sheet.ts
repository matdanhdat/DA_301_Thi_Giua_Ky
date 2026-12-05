import type { ActionItem, InsightItem } from "../insights";
import type { InsightReport } from "../insights_run";
import { extractNumberTokens } from "./validate";

export interface FactSheet {
  insights: InsightItem[];
  actions: ActionItem[];
  kpiSentences: string[];
  edaSentences: string[];
}

/**
 * Extract only pre-aggregated Vietnamese summary strings and numbers from a Module 11
 * InsightReport. Never includes raw transaction rows, record IDs, or dealer IDs.
 */
export function buildFactSheet(report: InsightReport): FactSheet {
  const eda = report.metricExplanations.eda;
  const edaSentences: string[] = [
    eda.metrics.n,
    eda.metrics.mean,
    eda.metrics.median,
    eda.metrics.std,
    eda.metrics.minmax,
    eda.metrics.quartiles,
    eda.metrics.fences,
    eda.meanVsMedian,
    eda.correlation,
  ];

  return {
    insights: report.insights.map((item) => ({
      ...item,
      evidence: [...item.evidence],
      nextChecks: [...item.nextChecks],
    })),
    actions: report.actions.map((act) => ({
      ...act,
      how: [...act.how],
      kpi: [...act.kpi],
      evidenceRefs: [...act.evidenceRefs],
    })),
    kpiSentences: report.metricExplanations.kpi.map((k) => k.sentence),
    edaSentences,
  };
}

function collectStringsFromValue(value: unknown, out: string[]): void {
  if (typeof value === "string") {
    out.push(value);
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      collectStringsFromValue(item, out);
    }
    return;
  }
  if (value && typeof value === "object") {
    for (const val of Object.values(value)) {
      collectStringsFromValue(val, out);
    }
  }
}

/**
 * Traverse every string inside a FactSheet and return the normalized Set of all
 * observed number tokens permitted in AI rewrites.
 */
export function collectAllowedNumbers(factSheet: FactSheet): Set<string> {
  const allowed = new Set<string>();
  const allStrings: string[] = [];
  collectStringsFromValue(factSheet, allStrings);

  for (const s of allStrings) {
    for (const tok of extractNumberTokens(s)) {
      allowed.add(tok);
    }
  }
  return allowed;
}
