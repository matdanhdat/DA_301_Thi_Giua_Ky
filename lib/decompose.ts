import type { EnrichedRow } from "./enrich";
import { MONTHS_Q3, MONTHS_Q4 } from "./kpi";

export type DecomposeDimension =
  | "region"
  | "channel"
  | "category"
  | "segment";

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

const Q3_SET = new Set<string>(MONTHS_Q3);
const Q4_SET = new Set<string>(MONTHS_Q4);

/**
 * Verify that the sum of group deltas strictly equals totalDelta.
 * Throws DECOMPOSITION_MISMATCH if they differ.
 */
export function verifyDecomposition(
  groups: Pick<DecomposeGroup, "delta">[],
  totalDelta: number
): void {
  const sumDelta = groups.reduce((acc, item) => acc + item.delta, 0);
  if (sumDelta !== totalDelta) {
    throw new Error(
      `DECOMPOSITION_MISMATCH: Tổng delta của các nhóm (${sumDelta}) khác totalDelta (${totalDelta}).`
    );
  }
}

/**
 * Decompose Q3 -> Q4 revenue change along a single dimension, filtering strictly
 * by row.month ("2025-07".."2025-09" vs "2025-10".."2025-12").
 */
export function decomposeQ3Q4(
  rows: EnrichedRow[],
  dimension: DecomposeDimension
): DecomposeResult {
  const q3Map = new Map<string, number>();
  const q4Map = new Map<string, number>();
  const groupNames = new Set<string>();

  let q3RowCount = 0;
  let q4RowCount = 0;
  let totalQ3 = 0;
  let totalQ4 = 0;

  for (const row of rows) {
    const groupKey = row[dimension];
    if (Q3_SET.has(row.month)) {
      q3RowCount++;
      totalQ3 += row.revenue;
      q3Map.set(groupKey, (q3Map.get(groupKey) ?? 0) + row.revenue);
      groupNames.add(groupKey);
    } else if (Q4_SET.has(row.month)) {
      q4RowCount++;
      totalQ4 += row.revenue;
      q4Map.set(groupKey, (q4Map.get(groupKey) ?? 0) + row.revenue);
      groupNames.add(groupKey);
    }
  }

  const totalDelta = totalQ4 - totalQ3;
  const pctChangeTotal = totalQ3 === 0 ? null : totalDelta / totalQ3;

  const unsortedGroups: Omit<DecomposeGroup, "rank">[] = [];
  for (const group of groupNames) {
    const q3Revenue = q3Map.get(group) ?? 0;
    const q4Revenue = q4Map.get(group) ?? 0;
    const delta = q4Revenue - q3Revenue;
    const pctChange = q3Revenue === 0 ? null : delta / q3Revenue;
    const shareOfTotalDelta = totalDelta === 0 ? null : delta / totalDelta;

    unsortedGroups.push({
      group,
      q3Revenue,
      q4Revenue,
      delta,
      pctChange,
      shareOfTotalDelta,
    });
  }

  unsortedGroups.sort((a, b) => {
    const absDiff = Math.abs(b.delta) - Math.abs(a.delta);
    if (absDiff !== 0) {
      return absDiff;
    }
    return a.group.localeCompare(b.group);
  });

  const groups: DecomposeGroup[] = unsortedGroups.map((item, idx) => ({
    ...item,
    rank: idx + 1,
  }));

  verifyDecomposition(groups, totalDelta);

  const comparable = q3RowCount > 0 && q4RowCount > 0;
  const message = comparable
    ? null
    : `không đủ dữ liệu để so sánh Q3 và Q4 (Q3=${q3RowCount} dòng, Q4=${q4RowCount} dòng).`;

  return {
    dimension,
    comparable,
    message,
    totalQ3,
    totalQ4,
    totalDelta,
    pctChangeTotal,
    groups,
  };
}
