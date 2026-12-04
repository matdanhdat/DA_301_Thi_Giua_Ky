import type { EnrichedRow } from "./enrich";
import { MONTHS_2025, MONTHS_Q3, MONTHS_Q4 } from "./kpi";

export type ReturnDimension =
  | "category"
  | "region"
  | "channel"
  | "segment"
  | "leadGroup";

export const DESCRIPTIVE_NOTE =
  "So sánh mô tả, không suy ra quan hệ nhân quả.";

export const LEAD_GROUP_DEFINITION = {
  note: "Cách chia nhóm thời gian giao hàng do nhóm tự chọn (đề bài không quy định).",
  buckets: [
    { key: "0-3", label: "0-3 ngày", minDays: 0, maxDays: 3 },
    { key: "4-7", label: "4-7 ngày", minDays: 4, maxDays: 7 },
    { key: "8-14", label: "8-14 ngày", minDays: 8, maxDays: 14 },
    { key: "15-30", label: "15-30 ngày", minDays: 15, maxDays: 30 },
    { key: ">30", label: "Trên 30 ngày", minDays: 31, maxDays: null },
  ],
} as const;

const LEAD_GROUP_ORDER = ["0-3", "4-7", "8-14", "15-30", ">30"] as const;

export interface ReturnRateGroupStats {
  group: string;
  completed: number;
  returned: number;
  returnRate: number | null;
}

export interface ReturnRateResult {
  dimension: ReturnDimension;
  months: string[];
  groups: ReturnRateGroupStats[];
  leadGroupDefinition?: typeof LEAD_GROUP_DEFINITION;
  note: string;
}

export interface ReturnRateComparisonGroup {
  group: string;
  q3: { completed: number; returned: number; returnRate: number | null };
  q4: { completed: number; returned: number; returnRate: number | null };
  year2025: { completed: number; returned: number; returnRate: number | null };
  deltaPP: number | null;
}

export interface ReturnRateComparisonResult {
  dimension: ReturnDimension;
  groups: ReturnRateComparisonGroup[];
  leadGroupDefinition?: typeof LEAD_GROUP_DEFINITION;
  note: string;
}

export function getLeadGroup(leadDays: number): string {
  if (leadDays <= 3) return "0-3";
  if (leadDays <= 7) return "4-7";
  if (leadDays <= 14) return "8-14";
  if (leadDays <= 30) return "15-30";
  return ">30";
}

function getGroupKey(
  row: EnrichedRow,
  dimension: ReturnDimension
): string {
  return dimension === "leadGroup" ? getLeadGroup(row.leadDays) : row[dimension];
}

function sortGroupKeys(
  keys: Iterable<string>,
  dimension: ReturnDimension
): string[] {
  const arr = [...keys];
  if (dimension === "leadGroup") {
    const orderMap = new Map<string, number>(
      LEAD_GROUP_ORDER.map((k, idx) => [k, idx])
    );
    return arr.sort(
      (a, b) => (orderMap.get(a) ?? 999) - (orderMap.get(b) ?? 999)
    );
  }
  return arr.sort((a, b) => a.localeCompare(b));
}

/**
 * Compute descriptive return rates = RETURNED / (COMPLETED + RETURNED)
 * across a given dimension or leadGroup for rows matching the given months.
 */
export function returnRateBy(
  rows: EnrichedRow[],
  dimensionOrLeadGroup: ReturnDimension,
  months: readonly string[]
): ReturnRateResult {
  const monthSet = new Set(months);
  const counts = new Map<string, { completed: number; returned: number }>();

  for (const row of rows) {
    if (!monthSet.has(row.month)) {
      continue;
    }

    const key = getGroupKey(row, dimensionOrLeadGroup);
    const entry = counts.get(key) ?? { completed: 0, returned: 0 };

    if (row.status === "COMPLETED") {
      entry.completed++;
    } else if (row.status === "RETURNED") {
      entry.returned++;
    }

    counts.set(key, entry);
  }

  const orderedKeys = sortGroupKeys(counts.keys(), dimensionOrLeadGroup);
  const groups: ReturnRateGroupStats[] = orderedKeys.map((group) => {
    const { completed, returned } = counts.get(group) ?? {
      completed: 0,
      returned: 0,
    };
    const denom = completed + returned;
    return {
      group,
      completed,
      returned,
      returnRate: denom === 0 ? null : returned / denom,
    };
  });

  return {
    dimension: dimensionOrLeadGroup,
    months: [...months],
    groups,
    ...(dimensionOrLeadGroup === "leadGroup"
      ? { leadGroupDefinition: LEAD_GROUP_DEFINITION }
      : {}),
    note: DESCRIPTIVE_NOTE,
  };
}

/**
 * Compare descriptive return rates across Q3, Q4, and full year 2025,
 * computing deltaPP = (Q4 returnRate - Q3 returnRate) * 100 when both exist.
 */
export function compareReturnRates(
  rows: EnrichedRow[],
  dimensionOrLeadGroup: ReturnDimension
): ReturnRateComparisonResult {
  const q3Res = returnRateBy(rows, dimensionOrLeadGroup, MONTHS_Q3);
  const q4Res = returnRateBy(rows, dimensionOrLeadGroup, MONTHS_Q4);
  const y2025Res = returnRateBy(rows, dimensionOrLeadGroup, MONTHS_2025);

  const q3Map = new Map(q3Res.groups.map((g) => [g.group, g]));
  const q4Map = new Map(q4Res.groups.map((g) => [g.group, g]));
  const y2025Map = new Map(y2025Res.groups.map((g) => [g.group, g]));

  const allKeys = new Set<string>([
    ...q3Map.keys(),
    ...q4Map.keys(),
    ...y2025Map.keys(),
  ]);
  const orderedKeys = sortGroupKeys(allKeys, dimensionOrLeadGroup);

  const emptyBucket = { completed: 0, returned: 0, returnRate: null };

  const groups: ReturnRateComparisonGroup[] = orderedKeys.map((group) => {
    const q3 = q3Map.get(group) ?? emptyBucket;
    const q4 = q4Map.get(group) ?? emptyBucket;
    const y2025 = y2025Map.get(group) ?? emptyBucket;

    const deltaPP =
      q3.returnRate !== null && q4.returnRate !== null
        ? (q4.returnRate - q3.returnRate) * 100
        : null;

    return {
      group,
      q3: {
        completed: q3.completed,
        returned: q3.returned,
        returnRate: q3.returnRate,
      },
      q4: {
        completed: q4.completed,
        returned: q4.returned,
        returnRate: q4.returnRate,
      },
      year2025: {
        completed: y2025.completed,
        returned: y2025.returned,
        returnRate: y2025.returnRate,
      },
      deltaPP,
    };
  });

  return {
    dimension: dimensionOrLeadGroup,
    groups,
    ...(dimensionOrLeadGroup === "leadGroup"
      ? { leadGroupDefinition: LEAD_GROUP_DEFINITION }
      : {}),
    note: DESCRIPTIVE_NOTE,
  };
}
