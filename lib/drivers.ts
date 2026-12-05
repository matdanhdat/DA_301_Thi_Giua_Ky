import type { EnrichedRow } from "./enrich";
import { MONTHS_Q3, MONTHS_Q4 } from "./kpi";

export type DriverDimension = "channel" | "category" | "region" | "segment";

export const DRIVER_DIMENSIONS: readonly DriverDimension[] = [
  "channel",
  "category",
  "region",
  "segment",
] as const;

export const DRIVERS_NOTE =
  "Mô tả thống kê theo từng chiều riêng. Hiệu ứng số giao dịch và hiệu ứng giá trị mỗi giao dịch chỉ cộng khớp trong từng nhóm, không cộng giữa các nhóm hay giữa các chiều. Không suy ra quan hệ nhân quả.";

export interface PeriodDriverStats {
  rows: number;
  completed: number;
  returned: number;
  cancelled: number;
  revenue: number;
  avgDiscount: number | null;
  avgQuantity: number | null;
  avgUnitPrice: number | null;
  aov: number | null;
  cancelRate: number | null;
  reason?: string;
}

export interface GroupDriverComparison {
  group: string;
  q3: PeriodDriverStats;
  q4: PeriodDriverStats;
  deltaRevenue: number;
  cancelRateDelta: number | null;
  avgDiscountDelta: number | null;
  avgQuantityPct: number | null;
  aovPct: number | null;
  volumeEffect: number | null;
  valueEffect: number | null;
  reason?: string;
}

export interface CellPeriodStats {
  rows: number;
  completed: number;
  cancelled: number;
  revenue: number;
  avgQuantity: number | null;
  avgDiscount: number | null;
  reason?: string;
}

export interface DriverCell {
  channel: string;
  category: string;
  q3: CellPeriodStats;
  q4: CellPeriodStats;
}

export interface DriversResult {
  dimensions: Record<DriverDimension, GroupDriverComparison[]>;
  cells: DriverCell[];
  totals: {
    q3: PeriodDriverStats;
    q4: PeriodDriverStats;
  };
  comparable: boolean;
  reason?: string;
  note: string;
}

const Q3_SET = new Set<string>(MONTHS_Q3);
const Q4_SET = new Set<string>(MONTHS_Q4);
const EFFECT_TOLERANCE = 0.001;

interface PeriodAccumulator {
  rows: number;
  completed: number;
  returned: number;
  cancelled: number;
  revenue: number;
  discountSum: number;
  quantitySum: number;
  unitPriceSum: number;
}

function createAccumulator(): PeriodAccumulator {
  return {
    rows: 0,
    completed: 0,
    returned: 0,
    cancelled: 0,
    revenue: 0,
    discountSum: 0,
    quantitySum: 0,
    unitPriceSum: 0,
  };
}

function addRowToAccumulator(acc: PeriodAccumulator, row: EnrichedRow): void {
  acc.rows += 1;
  if (row.status === "COMPLETED") {
    const disc = Number(row.discount_rate);
    const price = Number(row.unit_price);
    if (
      !Number.isFinite(disc) ||
      !Number.isFinite(price) ||
      !Number.isFinite(row.quantity) ||
      !Number.isFinite(row.revenue)
    ) {
      throw new Error(
        `INVALID_DRIVER_ROW: Dòng COMPLETED ${row.record_id} chứa giá trị số không hữu hạn.`
      );
    }
    acc.completed += 1;
    acc.revenue += row.revenue;
    acc.discountSum += disc;
    acc.quantitySum += row.quantity;
    acc.unitPriceSum += price;
  } else if (row.status === "RETURNED") {
    acc.returned += 1;
  } else if (row.status === "CANCELLED") {
    acc.cancelled += 1;
  }
}

function finalizePeriodStats(
  acc: PeriodAccumulator,
  periodLabel: string
): PeriodDriverStats {
  const cancelRate = acc.rows === 0 ? null : acc.cancelled / acc.rows;
  const avgDiscount =
    acc.completed === 0 ? null : acc.discountSum / acc.completed;
  const avgQuantity =
    acc.completed === 0 ? null : acc.quantitySum / acc.completed;
  const avgUnitPrice =
    acc.completed === 0 ? null : acc.unitPriceSum / acc.completed;
  const aov = acc.completed === 0 ? null : acc.revenue / acc.completed;

  const stats: PeriodDriverStats = {
    rows: acc.rows,
    completed: acc.completed,
    returned: acc.returned,
    cancelled: acc.cancelled,
    revenue: acc.revenue,
    avgDiscount,
    avgQuantity,
    avgUnitPrice,
    aov,
    cancelRate,
  };

  if (acc.rows === 0) {
    stats.reason = `Không có dòng nào trong kỳ ${periodLabel}.`;
  } else if (acc.completed === 0) {
    stats.reason = `Không có giao dịch COMPLETED nào trong kỳ ${periodLabel}.`;
  }

  return stats;
}

function finalizeCellPeriodStats(
  acc: PeriodAccumulator,
  periodLabel: string
): CellPeriodStats {
  const avgQuantity =
    acc.completed === 0 ? null : acc.quantitySum / acc.completed;
  const avgDiscount =
    acc.completed === 0 ? null : acc.discountSum / acc.completed;

  const stats: CellPeriodStats = {
    rows: acc.rows,
    completed: acc.completed,
    cancelled: acc.cancelled,
    revenue: acc.revenue,
    avgQuantity,
    avgDiscount,
  };

  if (acc.completed === 0) {
    stats.reason = `Ô không có giao dịch COMPLETED nào trong kỳ ${periodLabel}.`;
  }

  return stats;
}

function buildGroupComparison(
  group: string,
  q3Acc: PeriodAccumulator,
  q4Acc: PeriodAccumulator
): GroupDriverComparison {
  const q3 = finalizePeriodStats(q3Acc, "Q3");
  const q4 = finalizePeriodStats(q4Acc, "Q4");

  const deltaRevenue = q4.revenue - q3.revenue;
  const cancelRateDelta =
    q3.cancelRate !== null && q4.cancelRate !== null
      ? q4.cancelRate - q3.cancelRate
      : null;
  const avgDiscountDelta =
    q3.avgDiscount !== null && q4.avgDiscount !== null
      ? q4.avgDiscount - q3.avgDiscount
      : null;
  const avgQuantityPct =
    q3.avgQuantity !== null && q4.avgQuantity !== null && q3.avgQuantity !== 0
      ? q4.avgQuantity / q3.avgQuantity - 1
      : null;

  let aovPct: number | null = null;
  let volumeEffect: number | null = null;
  let valueEffect: number | null = null;
  const reasons: string[] = [];

  if (q3.completed === 0 || q4.completed === 0) {
    if (q3.completed === 0) {
      reasons.push("q3.completed = 0");
    }
    if (q4.completed === 0) {
      reasons.push("q4.completed = 0");
    }
  } else {
    const aov3 = q3.aov as number;
    const aov4 = q4.aov as number;
    aovPct = aov3 === 0 ? null : aov4 / aov3 - 1;
    if (aov3 === 0) {
      reasons.push("q3.aov = 0 nên không tính được aovPct");
    }
    volumeEffect = (q4.completed - q3.completed) * aov3;
    valueEffect = q4.completed * (aov4 - aov3);
  }

  const entry: GroupDriverComparison = {
    group,
    q3,
    q4,
    deltaRevenue,
    cancelRateDelta,
    avgDiscountDelta,
    avgQuantityPct,
    aovPct,
    volumeEffect,
    valueEffect,
  };

  if (reasons.length > 0) {
    entry.reason = `Không tính được đầy đủ hiệu ứng do ${reasons.join(" và ")}.`;
  }

  return entry;
}

function compareAscii(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * Verify two structural invariants on computed driver results:
 * (1) Every dimension's sum of deltaRevenue strictly equals total Q4 - Q3 revenue.
 * (2) Whenever volumeEffect and valueEffect are non-null, volumeEffect + valueEffect matches deltaRevenue within 0.001.
 */
export function verifyDrivers(result: DriversResult): void {
  const totalDelta = result.totals.q4.revenue - result.totals.q3.revenue;

  for (const dim of DRIVER_DIMENSIONS) {
    const groups = result.dimensions[dim];
    const sumDelta = groups.reduce((acc, g) => acc + g.deltaRevenue, 0);
    if (sumDelta !== totalDelta) {
      throw new Error(
        `DRIVERS_DELTA_MISMATCH: Tổng deltaRevenue của chiều ${dim} (${sumDelta}) khác chênh lệch tổng (${totalDelta}).`
      );
    }

    for (const g of groups) {
      if (g.volumeEffect !== null && g.valueEffect !== null) {
        const diff = Math.abs(g.volumeEffect + g.valueEffect - g.deltaRevenue);
        if (!Number.isFinite(diff) || diff > EFFECT_TOLERANCE) {
          throw new Error(
            `DRIVERS_EFFECT_MISMATCH: Chiều ${dim}, nhóm ${g.group}: volumeEffect + valueEffect (${g.volumeEffect + g.valueEffect}) khác deltaRevenue (${g.deltaRevenue}).`
          );
        }
      }
    }
  }
}

/**
 * Compute Module 11 Q3 -> Q4 descriptive driver statistics (transactions, AOV,
 * volumeEffect, valueEffect, quantity, discount, cancel rate) strictly filtering
 * by row.month ("2025-07".."2025-09" vs "2025-10".."2025-12").
 */
export function computeDrivers(rows: readonly EnrichedRow[]): DriversResult {
  const totalQ3 = createAccumulator();
  const totalQ4 = createAccumulator();

  const dimAccumulators: Record<
    DriverDimension,
    Map<string, { q3: PeriodAccumulator; q4: PeriodAccumulator }>
  > = {
    channel: new Map(),
    category: new Map(),
    region: new Map(),
    segment: new Map(),
  };

  const cellAccumulators = new Map<
    string,
    {
      channel: string;
      category: string;
      q3: PeriodAccumulator;
      q4: PeriodAccumulator;
    }
  >();

  for (const row of rows) {
    const isQ3 = Q3_SET.has(row.month);
    const isQ4 = Q4_SET.has(row.month);
    if (!isQ3 && !isQ4) {
      continue;
    }

    addRowToAccumulator(isQ3 ? totalQ3 : totalQ4, row);

    for (const dim of DRIVER_DIMENSIONS) {
      const key = row[dim];
      let pair = dimAccumulators[dim].get(key);
      if (!pair) {
        pair = { q3: createAccumulator(), q4: createAccumulator() };
        dimAccumulators[dim].set(key, pair);
      }
      addRowToAccumulator(isQ3 ? pair.q3 : pair.q4, row);
    }

    const cellKey = `${row.channel}\u0000${row.category}`;
    let cellPair = cellAccumulators.get(cellKey);
    if (!cellPair) {
      cellPair = {
        channel: row.channel,
        category: row.category,
        q3: createAccumulator(),
        q4: createAccumulator(),
      };
      cellAccumulators.set(cellKey, cellPair);
    }
    addRowToAccumulator(isQ3 ? cellPair.q3 : cellPair.q4, row);
  }

  const dimensions: Record<DriverDimension, GroupDriverComparison[]> = {
    channel: [],
    category: [],
    region: [],
    segment: [],
  };

  for (const dim of DRIVER_DIMENSIONS) {
    const keys = [...dimAccumulators[dim].keys()].sort(compareAscii);
    dimensions[dim] = keys.map((key) => {
      const pair = dimAccumulators[dim].get(key)!;
      return buildGroupComparison(key, pair.q3, pair.q4);
    });
  }

  const cells: DriverCell[] = [...cellAccumulators.values()]
    .sort((a, b) => {
      const cCmp = compareAscii(a.channel, b.channel);
      return cCmp !== 0 ? cCmp : compareAscii(a.category, b.category);
    })
    .map((entry) => ({
      channel: entry.channel,
      category: entry.category,
      q3: finalizeCellPeriodStats(entry.q3, "Q3"),
      q4: finalizeCellPeriodStats(entry.q4, "Q4"),
    }));

  const finalizedQ3 = finalizePeriodStats(totalQ3, "Q3");
  const finalizedQ4 = finalizePeriodStats(totalQ4, "Q4");

  const comparable =
    finalizedQ3.rows > 0 &&
    finalizedQ4.rows > 0 &&
    finalizedQ3.completed > 0 &&
    finalizedQ4.completed > 0;

  const result: DriversResult = {
    dimensions,
    cells,
    totals: {
      q3: finalizedQ3,
      q4: finalizedQ4,
    },
    comparable,
    ...(comparable
      ? {}
      : {
          reason: `Không đủ dữ liệu để so sánh Q3 và Q4 (Q3: ${finalizedQ3.rows} dòng/${finalizedQ3.completed} COMPLETED, Q4: ${finalizedQ4.rows} dòng/${finalizedQ4.completed} COMPLETED).`,
        }),
    note: DRIVERS_NOTE,
  };

  verifyDrivers(result);
  return result;
}
