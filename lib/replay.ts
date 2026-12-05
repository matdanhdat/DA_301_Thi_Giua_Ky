import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { StandardRow } from "./columns";
import { enrich, type EnrichedRow } from "./enrich";
import { gate1, type Gate1Result } from "./gate1";
import { MONTHS_2025 } from "./kpi";
import { parseDecimalToScaled } from "./money";
import type { PipelineResult } from "./pipeline";
import { prepare } from "./prepare";

const REPLAY_SOURCE_FILE = "replay_batch.csv";
const MONTH_2025_SET = new Set<string>(MONTHS_2025);
const BIGINT_ONE = BigInt(1);
const BIGINT_TEN = BigInt(10);

let cachedEventsText: string | null = null;

function loadEventsText(): string {
  if (cachedEventsText !== null) {
    return cachedEventsText;
  }
  const eventsPath = path.join(process.cwd(), "data_de03", "events.csv");
  cachedEventsText = fs.readFileSync(eventsPath, "utf8");
  return cachedEventsText;
}

function pow10BigInt(exp: number): bigint {
  let result = BIGINT_ONE;
  for (let i = 0; i < exp; i++) {
    result *= BIGINT_TEN;
  }
  return result;
}

function normalizeDecimalForScaled(raw: string | number): string {
  let s = String(raw).trim();
  if (s.startsWith("+")) {
    s = s.slice(1);
  }
  if (/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(s)) {
    s = s.replace(/,/g, "");
  }
  if (s.startsWith(".")) {
    s = `0${s}`;
  } else if (s.startsWith("-.")) {
    s = `-0${s.slice(1)}`;
  }
  return s;
}

export function decimalsEqualExact(a: string | number, b: string | number): boolean {
  const sa = parseDecimalToScaled(normalizeDecimalForScaled(a));
  const sb = parseDecimalToScaled(normalizeDecimalForScaled(b));
  const maxScale = Math.max(sa.scale, sb.scale);
  const intA = sa.int * pow10BigInt(maxScale - sa.scale);
  const intB = sb.int * pow10BigInt(maxScale - sb.scale);
  return intA === intB;
}

function compareNormalizedContent(
  existing: EnrichedRow,
  candidate: StandardRow
): string[] {
  const diffFields: string[] = [];

  if (existing.record_date !== candidate.record_date) diffFields.push("record_date");
  if (existing.branch_id !== candidate.branch_id) diffFields.push("branch_id");
  if (existing.product_id !== candidate.product_id) diffFields.push("product_id");
  if (existing.dealer_id !== candidate.dealer_id) diffFields.push("dealer_id");
  if (existing.channel !== candidate.channel) diffFields.push("channel");
  if (existing.status !== candidate.status) diffFields.push("status");

  if (!decimalsEqualExact(existing.quantity, candidate.quantity)) {
    diffFields.push("quantity");
  }
  if (!decimalsEqualExact(existing.unit_price, candidate.unit_price)) {
    diffFields.push("unit_price");
  }
  if (!decimalsEqualExact(existing.unit_cost, candidate.unit_cost)) {
    diffFields.push("unit_cost");
  }
  if (!decimalsEqualExact(existing.discount_rate, candidate.discount_rate)) {
    diffFields.push("discount_rate");
  }
  if (!decimalsEqualExact(existing.lead_days, candidate.lead_days)) {
    diffFields.push("lead_days");
  }

  return diffFields;
}

export interface PipelineState {
  rows: EnrichedRow[];
  rawTotal: number;
  quarantineCount: number;
  quarantineIds: Set<string>;
  duplicateCount: number;
}

export interface StateSummary {
  cleanRows: number;
  uniqueKeys: number;
  quarantineRows: number;
  duplicateRows: number;
  rawTotal: number;
  balanced: boolean;
  statusCounts: {
    COMPLETED: number;
    RETURNED: number;
    CANCELLED: number;
  };
  totalRevenue: number;
  totalGrossProfit: number;
  revenueByMonth: Record<string, number>;
  revenue2025: number;
  keySetSha256: string;
}

export interface ReplayConflictDetail {
  record_id: string;
  reason: "ID_PREVIOUSLY_QUARANTINED" | "CONTENT_MISMATCH";
  diffFields?: string[];
}

export type ReplayErrorCode =
  | "GATE1_FAILED"
  | "REPLAY_CONFLICT"
  | "REPLAY_RECONCILIATION_FAILED";

export interface ReplayReport {
  replayRawRows: number;
  newKeys: number;
  duplicatesVsState: number;
  duplicatesInBatch: number;
  quarantinedInBatch: number;
  revenueAdded: number;
  grossProfitAdded: number;
  newStatusCounts: {
    COMPLETED: number;
    RETURNED: number;
    CANCELLED: number;
  };
  newMonths: Record<string, number>;
  eventsMatchedForNewRows: number;
}

export type ApplyReplayResult =
  | {
      ok: true;
      state: PipelineState;
      report: ReplayReport;
    }
  | {
      ok: false;
      code: ReplayErrorCode;
      message: string;
      details: Record<string, unknown>;
    };

export type ReplayScenarioResult =
  | {
      ok: true;
      baseBefore: StateSummary;
      baseAfter: StateSummary;
      run1Report: ReplayReport;
      run2Report: ReplayReport;
      secondLoadReport: ReplayReport;
      run1Summary: StateSummary;
      run2Summary: StateSummary;
      secondLoadSummary: StateSummary;
      durationMs: {
        run1: number;
        run2: number;
        secondLoad: number;
      };
      identical: {
        keySet: boolean;
        revenue: boolean;
        cleanRows: boolean;
      };
      secondLoadAddedKeys: number;
    }
  | {
      ok: false;
      code: ReplayErrorCode;
      message: string;
      details: Record<string, unknown>;
      baseBefore: StateSummary;
      baseAfter: StateSummary;
      stateUnchanged: true;
    };

/**
 * Construct an isolated historical base PipelineState from a successful runPipeline() result.
 */
export function buildBaseState(pipeline: PipelineResult): PipelineState {
  if (!pipeline.ok) {
    throw new Error("PIPELINE_FAILED: Không thể dựng base state khi Gate 1 thất bại.");
  }

  if (typeof pipeline.rawTexts["events.csv"] === "string") {
    cachedEventsText = pipeline.rawTexts["events.csv"];
  }

  const quarantineIds = new Set<string>();
  for (const q of pipeline.prep.quarantine) {
    const id = q.record_id.trim().toUpperCase();
    if (id !== "") {
      quarantineIds.add(id);
    }
  }

  return {
    rows: [...pipeline.enriched.rows],
    rawTotal: pipeline.prep.reconciliation.rawRows,
    quarantineCount: pipeline.prep.reconciliation.quarantine,
    quarantineIds,
    duplicateCount: pipeline.prep.reconciliation.duplicates,
  };
}

/**
 * Summarize a PipelineState including reconciliation, 2025 revenue, monthly breakdown,
 * and deterministic SHA-256 over the sorted key set.
 */
export function summarizeState(state: PipelineState): StateSummary {
  const keySet = new Set<string>();
  const statusCounts = {
    COMPLETED: 0,
    RETURNED: 0,
    CANCELLED: 0,
  };
  const monthMap = new Map<string, number>();

  let totalRevenue = 0;
  let totalGrossProfit = 0;
  let revenue2025 = 0;

  for (const row of state.rows) {
    keySet.add(row.record_id);

    if (row.status === "COMPLETED") {
      statusCounts.COMPLETED++;
    } else if (row.status === "RETURNED") {
      statusCounts.RETURNED++;
    } else if (row.status === "CANCELLED") {
      statusCounts.CANCELLED++;
    }

    totalRevenue += row.revenue;
    totalGrossProfit += row.grossProfit;
    monthMap.set(row.month, (monthMap.get(row.month) ?? 0) + row.revenue);
    if (MONTH_2025_SET.has(row.month)) {
      revenue2025 += row.revenue;
    }
  }

  const revenueByMonth: Record<string, number> = {};
  for (const month of Array.from(monthMap.keys()).sort((a, b) =>
    a < b ? -1 : a > b ? 1 : 0
  )) {
    revenueByMonth[month] = monthMap.get(month) ?? 0;
  }

  const sortedKeys = Array.from(keySet).sort((a, b) =>
    a < b ? -1 : a > b ? 1 : 0
  );
  const keySetSha256 = crypto
    .createHash("sha256")
    .update(sortedKeys.join("\n"), "utf8")
    .digest("hex");

  const cleanRows = state.rows.length;
  const quarantineRows = state.quarantineCount;
  const duplicateRows = state.duplicateCount;
  const rawTotal = state.rawTotal;

  return {
    cleanRows,
    uniqueKeys: keySet.size,
    quarantineRows,
    duplicateRows,
    rawTotal,
    balanced: rawTotal === cleanRows + quarantineRows + duplicateRows,
    statusCounts,
    totalRevenue,
    totalGrossProfit,
    revenueByMonth,
    revenue2025,
    keySetSha256,
  };
}

/**
 * Purely apply a replay CSV payload onto a copy of the given PipelineState.
 * Never mutates the input state; rejects on Gate 1 failures, ID conflicts, or unbalanced counts.
 */
export function applyReplay(
  state: PipelineState,
  replayText: string
): ApplyReplayResult {
  if (typeof replayText !== "string") {
    return {
      ok: false,
      code: "GATE1_FAILED",
      message: "Nội dung replayText phải là chuỗi CSV.",
      details: { reason: "INVALID_REPLAY_TEXT_TYPE" },
    };
  }

  // (a) Gate 1 structural check
  const gate1Result: Gate1Result = gate1(REPLAY_SOURCE_FILE, replayText);
  if (!gate1Result.ok) {
    return {
      ok: false,
      code: "GATE1_FAILED",
      message: "Lô replay không đạt Gate 1.",
      details: { gate1: gate1Result },
    };
  }

  // (b) Prepare normalization, internal deduplication, and validation
  const prep = prepare([{ fileName: REPLAY_SOURCE_FILE, text: replayText }]);
  if (!prep.reconciliation.balanced) {
    return {
      ok: false,
      code: "REPLAY_RECONCILIATION_FAILED",
      message: "Đối soát nội bộ prepare() của lô replay không cân bằng.",
      details: { reconciliation: prep.reconciliation },
    };
  }

  // (c) Compare clean replay rows against existing state and quarantined IDs
  const existingById = new Map<string, EnrichedRow>();
  for (const row of state.rows) {
    existingById.set(row.record_id, row);
  }

  const newCleanRows: StandardRow[] = [];
  let duplicatesVsState = 0;
  const conflicts: ReplayConflictDetail[] = [];

  for (const candidate of prep.clean) {
    if (state.quarantineIds.has(candidate.record_id)) {
      conflicts.push({
        record_id: candidate.record_id,
        reason: "ID_PREVIOUSLY_QUARANTINED",
      });
      continue;
    }

    const existing = existingById.get(candidate.record_id);
    if (existing) {
      const diffFields = compareNormalizedContent(existing, candidate);
      if (diffFields.length === 0) {
        duplicatesVsState++;
      } else {
        conflicts.push({
          record_id: candidate.record_id,
          reason: "CONTENT_MISMATCH",
          diffFields,
        });
      }
      continue;
    }

    newCleanRows.push(candidate);
  }

  // (d) Stop immediately for human review on any key conflict
  if (conflicts.length > 0) {
    return {
      ok: false,
      code: "REPLAY_CONFLICT",
      message:
        "Phát hiện record_id xung đột khác nội dung hoặc đã từng bị cách ly; dừng nạp để kiểm tra.",
      details: {
        recordIds: conflicts.map((c) => c.record_id),
        conflicts,
      },
    };
  }

  // (e) Enrich new rows with dimension tables and events.csv
  const eventsText = loadEventsText();
  const enrichedNew = enrich(newCleanRows, undefined, eventsText);

  // (f) Create next state without mutating input state
  const nextRows: EnrichedRow[] = [...state.rows, ...enrichedNew.rows];
  const nextRawTotal = state.rawTotal + prep.reconciliation.rawRows;
  const nextQuarantineCount = state.quarantineCount + prep.reconciliation.quarantine;
  const nextDuplicateCount =
    state.duplicateCount + prep.reconciliation.duplicates + duplicatesVsState;

  const nextQuarantineIds = new Set<string>(state.quarantineIds);
  for (const q of prep.quarantine) {
    const id = q.record_id.trim().toUpperCase();
    if (id !== "") {
      nextQuarantineIds.add(id);
    }
  }

  // (g) Verify batch reconciliation, total reconciliation, and unique IDs in next state
  const replayRawRows = prep.reconciliation.rawRows;
  const newKeys = enrichedNew.rows.length;
  const duplicatesInBatch = prep.reconciliation.duplicates;
  const quarantinedInBatch = prep.reconciliation.quarantine;

  if (
    replayRawRows !==
    newKeys + duplicatesInBatch + duplicatesVsState + quarantinedInBatch
  ) {
    return {
      ok: false,
      code: "REPLAY_RECONCILIATION_FAILED",
      message: "Đối soát số dòng lô replay không khớp.",
      details: {
        replayRawRows,
        newKeys,
        duplicatesInBatch,
        duplicatesVsState,
        quarantinedInBatch,
      },
    };
  }

  if (nextRawTotal !== nextRows.length + nextQuarantineCount + nextDuplicateCount) {
    return {
      ok: false,
      code: "REPLAY_RECONCILIATION_FAILED",
      message: "Tổng đối soát state mới không cân bằng.",
      details: {
        nextRawTotal,
        cleanRows: nextRows.length,
        quarantineCount: nextQuarantineCount,
        duplicateCount: nextDuplicateCount,
      },
    };
  }

  const nextKeyCheck = new Set<string>();
  for (const row of nextRows) {
    if (nextKeyCheck.has(row.record_id)) {
      return {
        ok: false,
        code: "REPLAY_RECONCILIATION_FAILED",
        message: `Phát hiện record_id trùng trong rows của state mới: ${row.record_id}`,
        details: { duplicateRecordId: row.record_id },
      };
    }
    nextKeyCheck.add(row.record_id);
  }

  const newMonthsMap = new Map<string, number>();
  for (const row of enrichedNew.rows) {
    newMonthsMap.set(row.month, (newMonthsMap.get(row.month) ?? 0) + 1);
  }
  const newMonths: Record<string, number> = {};
  for (const m of Array.from(newMonthsMap.keys()).sort((a, b) =>
    a < b ? -1 : a > b ? 1 : 0
  )) {
    newMonths[m] = newMonthsMap.get(m) ?? 0;
  }

  return {
    ok: true,
    state: {
      rows: nextRows,
      rawTotal: nextRawTotal,
      quarantineCount: nextQuarantineCount,
      quarantineIds: nextQuarantineIds,
      duplicateCount: nextDuplicateCount,
    },
    report: {
      replayRawRows,
      newKeys,
      duplicatesVsState,
      duplicatesInBatch,
      quarantinedInBatch,
      revenueAdded: enrichedNew.summary.totalRevenue,
      grossProfitAdded: enrichedNew.summary.totalGrossProfit,
      newStatusCounts: { ...enrichedNew.summary.statusCounts },
      newMonths,
      eventsMatchedForNewRows: enrichedNew.summary.rowsWithEvents,
    },
  };
}

function elapsedMs(startedAt: number): number {
  return Number((performance.now() - startedAt).toFixed(2));
}

/**
 * Execute the 3 replay verification runs (run1 & run2 independently on base,
 * plus secondLoad on run1's state) and verify base immutability & determinism.
 */
export function runReplayScenario(
  base: PipelineState,
  replayText: string
): ReplayScenarioResult {
  const baseBefore = summarizeState(base);

  const t1 = performance.now();
  const run1 = applyReplay(base, replayText);
  const run1Ms = elapsedMs(t1);
  if (!run1.ok) {
    return {
      ok: false,
      code: run1.code,
      message: run1.message,
      details: run1.details,
      baseBefore,
      baseAfter: summarizeState(base),
      stateUnchanged: true,
    };
  }

  const t2 = performance.now();
  const run2 = applyReplay(base, replayText);
  const run2Ms = elapsedMs(t2);
  if (!run2.ok) {
    return {
      ok: false,
      code: run2.code,
      message: run2.message,
      details: run2.details,
      baseBefore,
      baseAfter: summarizeState(base),
      stateUnchanged: true,
    };
  }

  const t3 = performance.now();
  const secondLoad = applyReplay(run1.state, replayText);
  const secondLoadMs = elapsedMs(t3);
  if (!secondLoad.ok) {
    return {
      ok: false,
      code: secondLoad.code,
      message: secondLoad.message,
      details: secondLoad.details,
      baseBefore,
      baseAfter: summarizeState(base),
      stateUnchanged: true,
    };
  }

  const baseAfter = summarizeState(base);
  const run1Summary = summarizeState(run1.state);
  const run2Summary = summarizeState(run2.state);
  const secondLoadSummary = summarizeState(secondLoad.state);

  return {
    ok: true,
    baseBefore,
    baseAfter,
    run1Report: run1.report,
    run2Report: run2.report,
    secondLoadReport: secondLoad.report,
    run1Summary,
    run2Summary,
    secondLoadSummary,
    durationMs: {
      run1: run1Ms,
      run2: run2Ms,
      secondLoad: secondLoadMs,
    },
    identical: {
      keySet: run1Summary.keySetSha256 === run2Summary.keySetSha256,
      revenue: run1Summary.totalRevenue === run2Summary.totalRevenue,
      cleanRows: run1Summary.cleanRows === run2Summary.cleanRows,
    },
    secondLoadAddedKeys: secondLoad.report.newKeys,
  };
}
