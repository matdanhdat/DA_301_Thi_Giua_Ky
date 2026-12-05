import type { EnrichedRow } from "./enrich";
import { MONTHS_Q3, MONTHS_Q4 } from "./kpi";
import {
  getLeadGroup,
  LEAD_GROUP_DEFINITION,
  type ReturnDimension,
} from "./returns";
import {
  twoProportionZTest,
  type TwoProportionZTestResult,
} from "./stats";

export interface AttributionGroup {
  group: string;
  completed3: number;
  returned3: number;
  d3: number;
  r3: number | null;
  completed4: number;
  returned4: number;
  d4: number;
  r4: number | null;
  contributionPP: number | null;
  rateEffectPP: number | null;
  mixEffectPP: number | null;
  test: TwoProportionZTestResult;
  significantAt5pct: boolean;
  rank: number;
}

export interface AttributionResult {
  dimension: ReturnDimension;
  comparable: boolean;
  message: string | null;
  D3: number;
  D4: number;
  R3: number;
  R4: number;
  rate3: number | null;
  rate4: number | null;
  deltaTotalPP: number | null;
  overallTest: TwoProportionZTestResult;
  numGroupsSignificant: number;
  groups: AttributionGroup[];
  leadGroupDefinition?: typeof LEAD_GROUP_DEFINITION;
  note: string;
}

export const ATTRIBUTION_NOTE =
  "Mô tả thống kê, không suy ra quan hệ nhân quả. Kiểm định từng nhóm là so sánh nhiều lần nên cần thận trọng khi diễn giải mức p.";

const Q3_SET = new Set<string>(MONTHS_Q3);
const Q4_SET = new Set<string>(MONTHS_Q4);
const RECONCILIATION_TOLERANCE = 1e-9;

function getGroupKey(row: EnrichedRow, dimension: ReturnDimension): string {
  return dimension === "leadGroup" ? getLeadGroup(row.leadDays) : row[dimension];
}

/**
 * Verify that the sum of group contributionPP matches deltaTotalPP within 1e-9.
 */
export function verifyAttribution(
  groups: Pick<AttributionGroup, "contributionPP">[],
  deltaTotalPP: number
): void {
  const sum = groups.reduce(
    (acc, item) => acc + (item.contributionPP ?? 0),
    0
  );
  if (Math.abs(sum - deltaTotalPP) > RECONCILIATION_TOLERANCE) {
    throw new Error(
      `ATTRIBUTION_MISMATCH: Tổng contributionPP (${sum}) khác deltaTotalPP (${deltaTotalPP}).`
    );
  }
}

/**
 * Decompose Q3 -> Q4 return rate change into rateEffectPP + mixEffectPP = contributionPP
 * across the given dimension and run pooled two-proportion z-tests.
 */
export function attributeReturnRateChange(
  rows: EnrichedRow[],
  dimension: ReturnDimension
): AttributionResult {
  const q3Counts = new Map<string, { completed: number; returned: number }>();
  const q4Counts = new Map<string, { completed: number; returned: number }>();
  const groupNames = new Set<string>();

  let D3 = 0;
  let R3 = 0;
  let D4 = 0;
  let R4 = 0;

  for (const row of rows) {
    if (row.status !== "COMPLETED" && row.status !== "RETURNED") {
      continue;
    }

    const isQ3 = Q3_SET.has(row.month);
    const isQ4 = Q4_SET.has(row.month);
    if (!isQ3 && !isQ4) {
      continue;
    }

    const key = getGroupKey(row, dimension);
    groupNames.add(key);

    if (isQ3) {
      D3++;
      const entry = q3Counts.get(key) ?? { completed: 0, returned: 0 };
      if (row.status === "COMPLETED") {
        entry.completed++;
      } else {
        entry.returned++;
        R3++;
      }
      q3Counts.set(key, entry);
    } else {
      D4++;
      const entry = q4Counts.get(key) ?? { completed: 0, returned: 0 };
      if (row.status === "COMPLETED") {
        entry.completed++;
      } else {
        entry.returned++;
        R4++;
      }
      q4Counts.set(key, entry);
    }
  }

  const rate3 = D3 === 0 ? null : R3 / D3;
  const rate4 = D4 === 0 ? null : R4 / D4;
  const comparable = D3 > 0 && D4 > 0;
  const deltaTotalPP =
    rate3 !== null && rate4 !== null ? (rate4 - rate3) * 100 : null;
  const overallTest = twoProportionZTest(R3, D3, R4, D4);

  const unsortedGroups: Omit<AttributionGroup, "rank">[] = [];
  for (const group of groupNames) {
    const q3 = q3Counts.get(group) ?? { completed: 0, returned: 0 };
    const q4 = q4Counts.get(group) ?? { completed: 0, returned: 0 };

    const d3 = q3.completed + q3.returned;
    const d4 = q4.completed + q4.returned;
    const r3 = d3 === 0 ? null : q3.returned / d3;
    const r4 = d4 === 0 ? null : q4.returned / d4;

    let contributionPP: number | null = null;
    let rateEffectPP: number | null = null;
    let mixEffectPP: number | null = null;

    if (comparable) {
      contributionPP = (q4.returned / D4 - q3.returned / D3) * 100;
      if (d3 === 0 || d4 === 0) {
        rateEffectPP = 0;
        mixEffectPP = contributionPP;
      } else {
        const w3 = d3 / D3;
        const w4 = d4 / D4;
        const r3Val = r3 as number;
        const r4Val = r4 as number;
        rateEffectPP = w4 * (r4Val - r3Val) * 100;
        mixEffectPP = (w4 - w3) * r3Val * 100;
      }

      if (
        Math.abs(rateEffectPP + mixEffectPP - contributionPP) >
        RECONCILIATION_TOLERANCE
      ) {
        throw new Error(
          `ATTRIBUTION_MISMATCH: rateEffectPP + mixEffectPP != contributionPP cho nhóm "${group}".`
        );
      }
    }

    const test = twoProportionZTest(q3.returned, d3, q4.returned, d4);
    const significantAt5pct = test.pValue !== null && test.pValue < 0.05;

    unsortedGroups.push({
      group,
      completed3: q3.completed,
      returned3: q3.returned,
      d3,
      r3,
      completed4: q4.completed,
      returned4: q4.returned,
      d4,
      r4,
      contributionPP,
      rateEffectPP,
      mixEffectPP,
      test,
      significantAt5pct,
    });
  }

  unsortedGroups.sort((a, b) => {
    const absA = a.contributionPP === null ? -1 : Math.abs(a.contributionPP);
    const absB = b.contributionPP === null ? -1 : Math.abs(b.contributionPP);
    if (absB !== absA) {
      return absB - absA;
    }
    return a.group.localeCompare(b.group);
  });

  const groups: AttributionGroup[] = unsortedGroups.map((item, idx) => ({
    ...item,
    rank: idx + 1,
  }));

  if (comparable && deltaTotalPP !== null) {
    verifyAttribution(groups, deltaTotalPP);
  }

  const numGroupsSignificant = groups.filter(
    (g) => g.significantAt5pct
  ).length;

  const message = comparable
    ? null
    : `không đủ dữ liệu để so sánh Q3 và Q4 (D3=${D3}, D4=${D4}).`;

  return {
    dimension,
    comparable,
    message,
    D3,
    D4,
    R3,
    R4,
    rate3,
    rate4,
    deltaTotalPP,
    overallTest,
    numGroupsSignificant,
    groups,
    ...(dimension === "leadGroup"
      ? { leadGroupDefinition: LEAD_GROUP_DEFINITION }
      : {}),
    note: ATTRIBUTION_NOTE,
  };
}
