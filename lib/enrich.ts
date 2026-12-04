import fs from "node:fs";
import path from "node:path";
import type { StandardRow } from "./columns";
import { parseCsv } from "./csv";
import { aggregateEvents, type EventStats } from "./events";
import { costRounded, revenueRounded } from "./money";

export type Quarter = "Q1" | "Q2" | "Q3" | "Q4";

export interface EnrichedRow
  extends Omit<StandardRow, "quantity"> {
  quantity: number;
  leadDays: number;
  month: string;
  quarter: Quarter;
  region: string;
  category: string;
  segment: string;
  revenue: number;
  cost: number;
  grossProfit: number;
  event_count: number;
  event_score_mean: number | null;
}

export interface DimensionTextsInput {
  unitsText?: string;
  itemsText?: string;
  partiesText?: string;
}

export interface EnrichSummary {
  rows: number;
  statusCounts: {
    COMPLETED: number;
    RETURNED: number;
    CANCELLED: number;
  };
  totalRevenue: number;
  totalGrossProfit: number;
  revenueByMonth: Record<string, number>;
  events: EventStats;
  rowsWithEvents: number;
  rowsWithoutEvents: number;
  completedRowsWithEvents: number;
}

export interface EnrichResult {
  rows: EnrichedRow[];
  summary: EnrichSummary;
}

function readDimensionFile(
  fileName: "units.csv" | "items.csv" | "parties.csv"
): string {
  return fs.readFileSync(
    path.join(process.cwd(), "data_de03", fileName),
    "utf8"
  );
}

function buildDimensionLookup(
  csvText: string,
  keyColumn: string,
  valueColumn: string
): Map<string, string> {
  const { rows } = parseCsv(csvText);
  const lookup = new Map<string, string>();

  for (const row of rows) {
    const key = (row[keyColumn] ?? "").trim().toUpperCase();
    const val = (row[valueColumn] ?? "").trim().toUpperCase();
    if (key === "") {
      continue;
    }

    const existing = lookup.get(key);
    if (existing !== undefined && existing !== val) {
      throw new Error(
        `DUPLICATE_DIMENSION_KEY: Khoá "${key}" ở cột "${keyColumn}" xuất hiện nhiều lần với nội dung khác nhau ("${existing}" vs "${val}").`
      );
    }

    lookup.set(key, val);
  }

  return lookup;
}

function getQuarterFromMonth(month: string): Quarter {
  const monthNum = Number(month.slice(5, 7));
  if (monthNum <= 3) return "Q1";
  if (monthNum <= 6) return "Q2";
  if (monthNum <= 9) return "Q3";
  return "Q4";
}

function parseStrictSafeInt(raw: string, label: string): number {
  const num = Number(raw);
  if (!Number.isSafeInteger(num)) {
    throw new Error(`INVALID_INTEGER: ${label} không phải số nguyên an toàn: "${raw}"`);
  }
  return num;
}

/**
 * Enrich clean rows with dimension attributes (region, category, segment),
 * exact BigInt-computed revenue/cost/grossProfit, and event aggregates.
 */
export function enrich(
  clean: StandardRow[],
  dims?: DimensionTextsInput | unknown,
  eventsText?: string
): EnrichResult {
  const dimInput =
    dims && typeof dims === "object" ? (dims as DimensionTextsInput) : {};

  const unitsText =
    typeof dimInput.unitsText === "string"
      ? dimInput.unitsText
      : readDimensionFile("units.csv");
  const itemsText =
    typeof dimInput.itemsText === "string"
      ? dimInput.itemsText
      : readDimensionFile("items.csv");
  const partiesText =
    typeof dimInput.partiesText === "string"
      ? dimInput.partiesText
      : readDimensionFile("parties.csv");

  const regionLookup = buildDimensionLookup(unitsText, "branch_id", "region");
  const categoryLookup = buildDimensionLookup(
    itemsText,
    "product_id",
    "category"
  );
  const segmentLookup = buildDimensionLookup(
    partiesText,
    "dealer_id",
    "segment"
  );

  const validRecordIds = new Set<string>(clean.map((row) => row.record_id));
  const resolvedEventsText =
    typeof eventsText === "string"
      ? eventsText
      : fs.readFileSync(
          path.join(process.cwd(), "data_de03", "events.csv"),
          "utf8"
        );
  const { events: eventMap, stats: eventStats } = aggregateEvents(
    resolvedEventsText,
    validRecordIds
  );

  const enrichedRows: EnrichedRow[] = [];
  const statusCounts = {
    COMPLETED: 0,
    RETURNED: 0,
    CANCELLED: 0,
  };

  let totalRevenue = 0;
  let totalGrossProfit = 0;
  const revenueByMonthMap = new Map<string, number>();

  let rowsWithEvents = 0;
  let rowsWithoutEvents = 0;
  let completedRowsWithEvents = 0;

  for (const row of clean) {
    const region = regionLookup.get(row.branch_id);
    if (region === undefined) {
      throw new Error(
        `MISSING_DIMENSION: Không tìm thấy branch_id "${row.branch_id}" trong units.csv.`
      );
    }

    const category = categoryLookup.get(row.product_id);
    if (category === undefined) {
      throw new Error(
        `MISSING_DIMENSION: Không tìm thấy product_id "${row.product_id}" trong items.csv.`
      );
    }

    const segment = segmentLookup.get(row.dealer_id);
    if (segment === undefined) {
      throw new Error(
        `MISSING_DIMENSION: Không tìm thấy dealer_id "${row.dealer_id}" trong parties.csv.`
      );
    }

    const month = row.record_date.slice(0, 7);
    const quarter = getQuarterFromMonth(month);
    const quantity = parseStrictSafeInt(row.quantity, "quantity");
    const leadDays = parseStrictSafeInt(row.lead_days, "lead_days");

    const isCompleted = row.status === "COMPLETED";
    const revenue = isCompleted
      ? revenueRounded(row.quantity, row.unit_price, row.discount_rate)
      : 0;
    const cost = isCompleted ? costRounded(row.quantity, row.unit_cost) : 0;
    const grossProfit = revenue - cost;

    if (row.status === "COMPLETED") {
      statusCounts.COMPLETED++;
    } else if (row.status === "RETURNED") {
      statusCounts.RETURNED++;
    } else if (row.status === "CANCELLED") {
      statusCounts.CANCELLED++;
    }

    totalRevenue += revenue;
    totalGrossProfit += grossProfit;
    revenueByMonthMap.set(
      month,
      (revenueByMonthMap.get(month) ?? 0) + revenue
    );

    const eventAgg = eventMap.get(row.record_id);
    const event_count = eventAgg ? eventAgg.event_count : 0;
    const event_score_mean = eventAgg ? eventAgg.event_score_mean : null;

    if (event_count > 0) {
      rowsWithEvents++;
      if (isCompleted) {
        completedRowsWithEvents++;
      }
    } else {
      rowsWithoutEvents++;
    }

    enrichedRows.push({
      ...row,
      quantity,
      leadDays,
      month,
      quarter,
      region,
      category,
      segment,
      revenue,
      cost,
      grossProfit,
      event_count,
      event_score_mean,
    });
  }

  if (enrichedRows.length !== clean.length) {
    throw new Error(
      `FAN_OUT_DETECTED: Số dòng sau enrich (${enrichedRows.length}) khác số dòng clean (${clean.length}).`
    );
  }

  const revenueByMonth: Record<string, number> = {};
  for (const monthKey of [...revenueByMonthMap.keys()].sort()) {
    revenueByMonth[monthKey] = revenueByMonthMap.get(monthKey) ?? 0;
  }

  return {
    rows: enrichedRows,
    summary: {
      rows: enrichedRows.length,
      statusCounts,
      totalRevenue,
      totalGrossProfit,
      revenueByMonth,
      events: eventStats,
      rowsWithEvents,
      rowsWithoutEvents,
      completedRowsWithEvents,
    },
  };
}
