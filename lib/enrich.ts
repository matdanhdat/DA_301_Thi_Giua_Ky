import fs from "node:fs";
import path from "node:path";
import type { StandardRow } from "./columns";
import { parseCsv } from "./csv";
import {
  aggregateEvents,
  type EventQuality,
  type EventStats,
} from "./events";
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

export interface EnrichChecks {
  uniqueRecordIds: boolean;
  fanOutFree: boolean;
  eventJoinConsistent: boolean;
  revenueReconciled: boolean;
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
  eventQuality: EventQuality;
  rowsWithEvents: number;
  rowsWithoutEvents: number;
  completedRowsWithEvents: number;
  checks: EnrichChecks;
}

export interface EnrichResult {
  rows: EnrichedRow[];
  summary: EnrichSummary;
}

const ALLOWED_DIMS_KEYS = new Set(["unitsText", "itemsText", "partiesText"]);
const REGION_DOMAIN = new Set(["BAC", "TRUNG", "NAM"]);
const CATEGORY_DOMAIN = new Set([
  "CHEESE",
  "FRESH_MILK",
  "NUT_MILK",
  "YOGURT",
]);
const SEGMENT_DOMAIN = new Set(["NEW", "REGULAR", "PRIORITY"]);
const ISO_DATE_PATTERN = /^\d{4}-(0[1-9]|1[0-2])-\d{2}$/;

function validateDimsInput(
  dims: DimensionTextsInput | null | undefined
): DimensionTextsInput {
  if (dims === undefined || dims === null) {
    return {};
  }

  if (typeof dims !== "object" || Array.isArray(dims)) {
    throw new Error(
      "INVALID_DIMS_INPUT: Tham số dims phải là object thường hoặc null/undefined."
    );
  }

  const proto = Object.getPrototypeOf(dims);
  if (proto !== Object.prototype && proto !== null) {
    throw new Error(
      "INVALID_DIMS_INPUT: Tham số dims phải là object thường."
    );
  }

  for (const [key, value] of Object.entries(dims)) {
    if (!ALLOWED_DIMS_KEYS.has(key)) {
      throw new Error(
        `INVALID_DIMS_INPUT: Khóa không hợp lệ "${key}" trong dims (chỉ cho phép unitsText, itemsText, partiesText).`
      );
    }
    if (typeof value !== "string") {
      throw new Error(
        `INVALID_DIMS_INPUT: Giá trị của khóa "${key}" trong dims phải là string.`
      );
    }
  }

  return dims;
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
  valueColumn: string,
  allowedDomain: Set<string>
): Map<string, string> {
  const { rows } = parseCsv(csvText);
  const lookup = new Map<string, string>();

  for (const row of rows) {
    const key = (row[keyColumn] ?? "").trim().toUpperCase();
    const val = (row[valueColumn] ?? "").trim().toUpperCase();
    if (key === "") {
      continue;
    }

    if (!allowedDomain.has(val)) {
      throw new Error(
        `DIMENSION_VALUE_OUT_OF_DOMAIN: Giá trị "${val}" ở cột "${valueColumn}" cho khóa "${key}" nằm ngoài miền cho phép.`
      );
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

function canonicalDecimal(s: string): string {
  const withoutPlus = s.startsWith("+") ? s.slice(1) : s;
  if (withoutPlus.startsWith(".")) {
    return `0${withoutPlus}`;
  }
  if (withoutPlus.startsWith("-.")) {
    return `-0${withoutPlus.slice(1)}`;
  }
  return withoutPlus;
}

function parseStrictSafeInt(raw: string, label: string): number {
  if (raw === "" || /\s/.test(raw)) {
    throw new Error(
      `INVALID_INTEGER: ${label} không phải số nguyên an toàn: "${raw}"`
    );
  }
  const num = Number(raw);
  if (!Number.isSafeInteger(num)) {
    throw new Error(
      `INVALID_INTEGER: ${label} không phải số nguyên an toàn: "${raw}"`
    );
  }
  return num;
}

/**
 * Enrich clean rows with dimension attributes (region, category, segment),
 * exact BigInt-computed revenue/cost/grossProfit, and event aggregates.
 */
export function enrich(
  clean: StandardRow[],
  dims?: DimensionTextsInput | null,
  eventsText?: string
): EnrichResult {
  const dimInput = validateDimsInput(dims);

  const validRecordIds = new Set<string>();
  for (const row of clean) {
    if (validRecordIds.has(row.record_id)) {
      throw new Error(
        `DUPLICATE_RECORD_ID_IN_CLEAN: Phát hiện record_id trùng lặp trong tập clean: "${row.record_id}".`
      );
    }
    validRecordIds.add(row.record_id);
  }

  const unitsText =
    dimInput.unitsText !== undefined
      ? dimInput.unitsText
      : readDimensionFile("units.csv");
  const itemsText =
    dimInput.itemsText !== undefined
      ? dimInput.itemsText
      : readDimensionFile("items.csv");
  const partiesText =
    dimInput.partiesText !== undefined
      ? dimInput.partiesText
      : readDimensionFile("parties.csv");

  const regionLookup = buildDimensionLookup(
    unitsText,
    "branch_id",
    "region",
    REGION_DOMAIN
  );
  const categoryLookup = buildDimensionLookup(
    itemsText,
    "product_id",
    "category",
    CATEGORY_DOMAIN
  );
  const segmentLookup = buildDimensionLookup(
    partiesText,
    "dealer_id",
    "segment",
    SEGMENT_DOMAIN
  );

  const resolvedEventsText =
    typeof eventsText === "string"
      ? eventsText
      : fs.readFileSync(
          path.join(process.cwd(), "data_de03", "events.csv"),
          "utf8"
        );
  const {
    events: eventMap,
    stats: eventStats,
    quality: eventQuality,
  } = aggregateEvents(resolvedEventsText, validRecordIds);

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
    if (!ISO_DATE_PATTERN.test(row.record_date)) {
      throw new Error(
        `INVALID_DATE_FORMAT: record_date "${row.record_date}" không đúng YYYY-MM-DD (record_id: "${row.record_id}").`
      );
    }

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

    const canonicalQuantity = canonicalDecimal(row.quantity);
    const canonicalUnitPrice = canonicalDecimal(row.unit_price);
    const canonicalUnitCost = canonicalDecimal(row.unit_cost);
    const canonicalDiscountRate = canonicalDecimal(row.discount_rate);
    const canonicalLeadDays = canonicalDecimal(row.lead_days);

    const quantity = parseStrictSafeInt(canonicalQuantity, "quantity");
    const leadDays = parseStrictSafeInt(canonicalLeadDays, "lead_days");

    const isCompleted = row.status === "COMPLETED";
    const revenue = isCompleted
      ? revenueRounded(
          canonicalQuantity,
          canonicalUnitPrice,
          canonicalDiscountRate
        )
      : 0;
    const cost = isCompleted
      ? costRounded(canonicalQuantity, canonicalUnitCost)
      : 0;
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

  const totalByStatus =
    statusCounts.COMPLETED + statusCounts.RETURNED + statusCounts.CANCELLED;
  const orderMatches =
    enrichedRows.length === clean.length &&
    totalByStatus === enrichedRows.length &&
    enrichedRows.every((outRow, idx) => outRow.record_id === clean[idx].record_id);

  if (!orderMatches) {
    throw new Error(
      `FAN_OUT_DETECTED: Dữ liệu sau enrich không khớp 1-1 với tập clean (in=${clean.length}, out=${enrichedRows.length}, statusSum=${totalByStatus}).`
    );
  }

  const joinedEventTotal = enrichedRows.reduce(
    (sum, item) => sum + item.event_count,
    0
  );
  if (joinedEventTotal !== eventStats.matchedEventRows) {
    throw new Error(
      `EVENT_JOIN_MISMATCH: Tổng event_count (${joinedEventTotal}) khác matchedEventRows (${eventStats.matchedEventRows}).`
    );
  }

  const revenueByMonth: Record<string, number> = {};
  for (const monthKey of [...revenueByMonthMap.keys()].sort()) {
    revenueByMonth[monthKey] = revenueByMonthMap.get(monthKey) ?? 0;
  }

  const recomputedRevenue = enrichedRows.reduce(
    (sum, item) => sum + item.revenue,
    0
  );
  const sumRevenueByMonth = Object.values(revenueByMonth).reduce(
    (sum, val) => sum + val,
    0
  );
  if (
    recomputedRevenue !== totalRevenue ||
    sumRevenueByMonth !== totalRevenue
  ) {
    throw new Error(
      `AGGREGATE_MISMATCH: Tổng doanh thu không khớp (totalRevenue=${totalRevenue}, recomputed=${recomputedRevenue}, byMonth=${sumRevenueByMonth}).`
    );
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
      eventQuality,
      rowsWithEvents,
      rowsWithoutEvents,
      completedRowsWithEvents,
      checks: {
        uniqueRecordIds: true,
        fanOutFree: true,
        eventJoinConsistent: true,
        revenueReconciled: true,
      },
    },
  };
}
