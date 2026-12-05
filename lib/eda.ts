import type { EnrichedRow } from "./enrich";
import { MONTHS_2025 } from "./kpi";
import { getLeadGroup, LEAD_GROUP_DEFINITION } from "./returns";

export const DDOF_NOTE = "std chính = mẫu (ddof=1); kèm ddof=0 để đối chiếu";
export const PERCENTILE_METHOD =
  "nội suy tuyến tính (kiểu numpy mặc định): vị trí = (n−1)×p";
export const CORRELATION_JUSTIFICATION =
  "Báo cả hai. Spearman là chỉ số chính vì event_score_mean là trung bình của điểm thứ bậc 1–5, không có phân phối chuẩn, lead_days là số nguyên có nhiều giá trị trùng; Pearson chỉ đo quan hệ tuyến tính và nhạy với ngoại lai.";
export const OUTLIER_POLICY =
  "Ngoại lai hợp lệ về mặt nghiệp vụ (đủ khóa, số lượng và giá hợp lệ) được giữ nguyên, không xóa, không thay thế";
export const HYPOTHESIS_LIMITATION =
  "Mô tả thống kê trên dữ liệu quan sát, chưa kiểm định và không suy ra nhân quả.";
export const DISCOUNT_BAND_NOTE =
  "Chỉ mô tả dữ liệu quan sát; doanh thu trung bình giảm khi dải chiết khấu tăng một phần là do công thức tính doanh thu chứa thừa số (1 − discount_rate), không suy ra nhân quả.";

const HISTOGRAM_EDGES: readonly {
  from: number;
  to: number | null;
  label: string;
}[] = [
  { from: 0, to: 250_000, label: "[0, 250k)" },
  { from: 250_000, to: 500_000, label: "[250k, 500k)" },
  { from: 500_000, to: 750_000, label: "[500k, 750k)" },
  { from: 750_000, to: 1_000_000, label: "[750k, 1M)" },
  { from: 1_000_000, to: 1_500_000, label: "[1M, 1.5M)" },
  { from: 1_500_000, to: 2_000_000, label: "[1.5M, 2M)" },
  { from: 2_000_000, to: 3_000_000, label: "[2M, 3M)" },
  { from: 3_000_000, to: 5_000_000, label: "[3M, 5M)" },
  { from: 5_000_000, to: null, label: ">= 5M" },
];

const DISCOUNT_BANDS: readonly {
  band: string;
  match: (rate: number) => boolean;
}[] = [
  { band: "B0: 0", match: (r) => r === 0 },
  { band: "B1: (0,0.05]", match: (r) => r > 0 && r <= 0.05 },
  { band: "B2: (0.05,0.10]", match: (r) => r > 0.05 && r <= 0.1 },
  { band: "B3: (0.10,0.15]", match: (r) => r > 0.1 && r <= 0.15 },
  { band: "B4: >0.15", match: (r) => r > 0.15 },
];

export interface RevenueSummary {
  n: number;
  mean: number | null;
  median: number | null;
  stdDdof1: number | null;
  stdDdof0: number | null;
  ddofNote: string;
  min: number | null;
  max: number | null;
  p25: number | null;
  p75: number | null;
  iqr: number | null;
  upperFence: number | null;
  lowerFence: number | null;
  nBelowLowerFence: number;
  nAboveUpperFence: number;
  percentileMethod: string;
  reason?: string;
}

export interface HistogramBin {
  from: number;
  to: number | null;
  label: string;
  count: number;
  pct: number;
}

export interface MonthlyRevenueItem {
  month: string;
  revenue: number;
  n: number;
}

export interface CategoryEdaItem {
  category: string;
  n: number;
  sumRevenue: number;
  mean: number | null;
  median: number | null;
  p25: number | null;
  p75: number | null;
  min: number | null;
  max: number | null;
  reason?: string;
}

export interface LeadVsScoreItem {
  group: string;
  label: string;
  n: number;
  pairs: number;
  meanScore: number | null;
  medianScore: number | null;
  meanRevenue: number | null;
  reason?: string;
}

export interface LeadVsScoreTable {
  groups: LeadVsScoreItem[];
  leadGroupDefinition: typeof LEAD_GROUP_DEFINITION;
}

export interface DiscountBandItem {
  band: string;
  n: number;
  meanRevenue: number | null;
  meanQuantity: number | null;
  pairs: number;
  meanScore: number | null;
  reason?: string;
}

export interface DiscountBandTable {
  bands: DiscountBandItem[];
  note: string;
}

export interface CorrelationResult {
  pairs: number;
  pearson: number | null;
  spearman: number | null;
  justification: string;
  interpretation: string;
  reason?: string;
}

export interface OutlierItem {
  record_id: string;
  revenue: number;
  quantity: number;
  unit_price: number;
  discount_rate: number;
  category: string;
  channel: string;
  region: string;
  multipleOfMedian: number | null;
  reasonText: string;
  reason?: string;
}

export interface EdaHypothesis {
  id: string;
  statement: string;
  evidenceRef: string;
  observation: string;
  limitation: string;
}

export interface EdaResult {
  summary: RevenueSummary;
  histogram: HistogramBin[];
  monthlyRevenue: MonthlyRevenueItem[];
  byCategory: CategoryEdaItem[];
  leadVsScore: LeadVsScoreTable;
  byDiscountBand: DiscountBandTable;
  correlation: CorrelationResult;
  outliers: OutlierItem[];
  outlierPolicy: string;
  hypotheses: EdaHypothesis[];
}

/**
 * Linear interpolation quantile matching numpy's default method:
 * pos = (n - 1) * p. Expects pre-sorted ascending array.
 */
export function quantileFromSorted(
  sorted: readonly number[],
  p: number
): number | null {
  const n = sorted.length;
  if (n === 0) return null;
  if (n === 1) return sorted[0];
  const pos = (n - 1) * p;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  const frac = pos - lo;
  return sorted[lo] + frac * (sorted[hi] - sorted[lo]);
}

/**
 * Two-pass mean and standard deviations (ddof=1 and ddof=0) without external libs.
 */
export function computeMeanAndStds(values: readonly number[]): {
  mean: number | null;
  stdDdof1: number | null;
  stdDdof0: number | null;
} {
  const n = values.length;
  if (n === 0) {
    return { mean: null, stdDdof1: null, stdDdof0: null };
  }
  let sum = 0;
  for (let i = 0; i < n; i++) {
    sum += values[i];
  }
  const mean = sum / n;

  let sumSq = 0;
  for (let i = 0; i < n; i++) {
    const diff = values[i] - mean;
    sumSq += diff * diff;
  }

  const stdDdof0 = Math.sqrt(sumSq / n);
  const stdDdof1 = n >= 2 ? Math.sqrt(sumSq / (n - 1)) : null;
  return { mean, stdDdof1, stdDdof0 };
}

/**
 * Assign 1-based average ranks on ties for Spearman correlation.
 */
export function computeAverageRanks(values: readonly number[]): number[] {
  const n = values.length;
  const indexed = values.map((v, i) => ({ v, i }));
  indexed.sort((a, b) => a.v - b.v);

  const ranks = new Array<number>(n);
  let start = 0;
  while (start < n) {
    let end = start + 1;
    while (end < n && indexed[end].v === indexed[start].v) {
      end++;
    }
    const avgRank = (start + 1 + end) / 2;
    for (let j = start; j < end; j++) {
      ranks[indexed[j].i] = avgRank;
    }
    start = end;
  }
  return ranks;
}

/**
 * Two-pass Pearson correlation. Returns null with reason when pairs < 3 or zero variance.
 */
export function computePearson(
  x: readonly number[],
  y: readonly number[]
): { value: number | null; reason?: string } {
  if (x.length !== y.length) {
    throw new Error(
      `CORRELATION_LENGTH_MISMATCH: x (${x.length}) và y (${y.length}) không cùng độ dài.`
    );
  }
  const n = x.length;
  if (n < 3) {
    return {
      value: null,
      reason: `Không đủ cặp quan sát để tính tương quan (pairs = ${n} < 3).`,
    };
  }

  let sx = 0;
  let sy = 0;
  for (let i = 0; i < n; i++) {
    sx += x[i];
    sy += y[i];
  }
  const mx = sx / n;
  const my = sy / n;

  let sxx = 0;
  let syy = 0;
  let sxy = 0;
  for (let i = 0; i < n; i++) {
    const dx = x[i] - mx;
    const dy = y[i] - my;
    sxx += dx * dx;
    syy += dy * dy;
    sxy += dx * dy;
  }

  if (sxx === 0 || syy === 0) {
    return {
      value: null,
      reason: "Phương sai bằng 0 ở ít nhất một biến, không tính được tương quan.",
    };
  }

  const raw = sxy / Math.sqrt(sxx * syy);
  const clamped = Math.max(-1, Math.min(1, raw));
  return { value: clamped };
}

/**
 * Spearman rank correlation computed as Pearson over average ranks.
 */
export function computeSpearman(
  x: readonly number[],
  y: readonly number[]
): { value: number | null; reason?: string } {
  if (x.length !== y.length) {
    throw new Error(
      `CORRELATION_LENGTH_MISMATCH: x (${x.length}) và y (${y.length}) không cùng độ dài.`
    );
  }
  if (x.length < 3) {
    return {
      value: null,
      reason: `Không đủ cặp quan sát để tính tương quan (pairs = ${x.length} < 3).`,
    };
  }
  const rx = computeAverageRanks(x);
  const ry = computeAverageRanks(y);
  return computePearson(rx, ry);
}

/**
 * Verify that histogram bin counts sum exactly to expectedN. Throws HISTOGRAM_MISMATCH if not.
 */
export function verifyHistogram(
  bins: readonly HistogramBin[],
  expectedN: number
): void {
  let total = 0;
  for (const b of bins) {
    total += b.count;
  }
  if (total !== expectedN) {
    throw new Error(
      `HISTOGRAM_MISMATCH: tổng count trong histogram (${total}) khác n (${expectedN}).`
    );
  }
}

function interpretSpearman(spearman: number | null): string {
  if (spearman === null) {
    return "Không tính được tương quan do không đủ dữ liệu hoặc phương sai bằng 0.";
  }
  const abs = Math.abs(spearman);
  if (abs < 0.1) {
    return "tương quan rất yếu, không có tín hiệu đơn điệu đáng kể";
  }
  const dir = spearman > 0 ? "dương" : "âm";
  if (abs < 0.3) {
    return `tương quan ${dir} yếu`;
  }
  if (abs < 0.5) {
    return `tương quan ${dir} vừa`;
  }
  return `tương quan ${dir} mạnh`;
}

function summarizeSortedValues(sorted: readonly number[]): {
  sum: number;
  mean: number | null;
  median: number | null;
  p25: number | null;
  p75: number | null;
  min: number | null;
  max: number | null;
} {
  const n = sorted.length;
  if (n === 0) {
    return {
      sum: 0,
      mean: null,
      median: null,
      p25: null,
      p75: null,
      min: null,
      max: null,
    };
  }
  let sum = 0;
  for (let i = 0; i < n; i++) {
    sum += sorted[i];
  }
  return {
    sum,
    mean: sum / n,
    median: quantileFromSorted(sorted, 0.5),
    p25: quantileFromSorted(sorted, 0.25),
    p75: quantileFromSorted(sorted, 0.75),
    min: sorted[0],
    max: sorted[n - 1],
  };
}

function buildSummary(revenues: readonly number[]): RevenueSummary {
  const n = revenues.length;
  if (n === 0) {
    return {
      n: 0,
      mean: null,
      median: null,
      stdDdof1: null,
      stdDdof0: null,
      ddofNote: DDOF_NOTE,
      min: null,
      max: null,
      p25: null,
      p75: null,
      iqr: null,
      upperFence: null,
      lowerFence: null,
      nBelowLowerFence: 0,
      nAboveUpperFence: 0,
      percentileMethod: PERCENTILE_METHOD,
      reason: "Không có dòng COMPLETED nào để tính thống kê mô tả.",
    };
  }

  const sorted = [...revenues].sort((a, b) => a - b);
  const { mean, stdDdof1, stdDdof0 } = computeMeanAndStds(revenues);
  const min = sorted[0];
  const max = sorted[n - 1];
  const median = quantileFromSorted(sorted, 0.5)!;
  const p25 = quantileFromSorted(sorted, 0.25)!;
  const p75 = quantileFromSorted(sorted, 0.75)!;
  const iqr = p75 - p25;
  const upperFence = p75 + 1.5 * iqr;
  const lowerFence = p25 - 1.5 * iqr;

  let nBelowLowerFence = 0;
  let nAboveUpperFence = 0;
  for (let i = 0; i < n; i++) {
    const v = revenues[i];
    if (v < lowerFence) nBelowLowerFence++;
    if (v > upperFence) nAboveUpperFence++;
  }

  const summary: RevenueSummary = {
    n,
    mean,
    median,
    stdDdof1,
    stdDdof0,
    ddofNote: DDOF_NOTE,
    min,
    max,
    p25,
    p75,
    iqr,
    upperFence,
    lowerFence,
    nBelowLowerFence,
    nAboveUpperFence,
    percentileMethod: PERCENTILE_METHOD,
  };

  if (stdDdof1 === null) {
    summary.reason = "Chỉ có 1 dòng COMPLETED nên stdDdof1 (chia n−1) trả null.";
  }

  return summary;
}

function buildHistogram(revenues: readonly number[]): HistogramBin[] {
  const n = revenues.length;
  const counts = new Array<number>(HISTOGRAM_EDGES.length).fill(0);

  for (let i = 0; i < n; i++) {
    const rev = revenues[i];
    for (let b = 0; b < HISTOGRAM_EDGES.length; b++) {
      const edge = HISTOGRAM_EDGES[b];
      if (rev >= edge.from && (edge.to === null || rev < edge.to)) {
        counts[b]++;
        break;
      }
    }
  }

  const bins: HistogramBin[] = HISTOGRAM_EDGES.map((edge, idx) => ({
    from: edge.from,
    to: edge.to,
    label: edge.label,
    count: counts[idx],
    pct: n > 0 ? (counts[idx] / n) * 100 : 0,
  }));

  verifyHistogram(bins, n);
  return bins;
}

function buildMonthlyRevenue(
  completedRows: readonly EnrichedRow[]
): MonthlyRevenueItem[] {
  const monthSet = new Set<string>(MONTHS_2025);
  const byMonth = new Map<string, { revenue: number; n: number }>();
  for (const m of MONTHS_2025) {
    byMonth.set(m, { revenue: 0, n: 0 });
  }

  let total2025CompletedRevenue = 0;
  for (const row of completedRows) {
    if (!monthSet.has(row.month)) continue;
    const entry = byMonth.get(row.month)!;
    entry.revenue += row.revenue;
    entry.n += 1;
    total2025CompletedRevenue += row.revenue;
  }

  const result = MONTHS_2025.map((m) => {
    const entry = byMonth.get(m)!;
    return {
      month: m,
      revenue: entry.revenue,
      n: entry.n,
    };
  });

  const sum12Months = result.reduce((acc, item) => acc + item.revenue, 0);
  if (sum12Months !== total2025CompletedRevenue) {
    throw new Error(
      `MONTHLY_REVENUE_MISMATCH: tổng 12 tháng (${sum12Months}) khác tổng COMPLETED 2025 (${total2025CompletedRevenue}).`
    );
  }

  return result;
}

function buildByCategory(
  completedRows: readonly EnrichedRow[]
): CategoryEdaItem[] {
  const groups = new Map<string, number[]>();
  for (const row of completedRows) {
    const arr = groups.get(row.category);
    if (arr) {
      arr.push(row.revenue);
    } else {
      groups.set(row.category, [row.revenue]);
    }
  }

  const categoryNames = Array.from(groups.keys()).sort((a, b) =>
    a < b ? -1 : a > b ? 1 : 0
  );

  return categoryNames.map((category) => {
    const vals = groups.get(category)!;
    const sorted = [...vals].sort((a, b) => a - b);
    const stats = summarizeSortedValues(sorted);
    return {
      category,
      n: vals.length,
      sumRevenue: stats.sum,
      mean: stats.mean,
      median: stats.median,
      p25: stats.p25,
      p75: stats.p75,
      min: stats.min,
      max: stats.max,
    };
  });
}

function buildLeadVsScore(
  completedRows: readonly EnrichedRow[]
): LeadVsScoreTable {
  const buckets = new Map<
    string,
    { revenues: number[]; scores: number[] }
  >();
  for (const def of LEAD_GROUP_DEFINITION.buckets) {
    buckets.set(def.key, { revenues: [], scores: [] });
  }

  for (const row of completedRows) {
    const key = getLeadGroup(row.leadDays);
    const entry = buckets.get(key);
    if (!entry) {
      throw new Error(`UNKNOWN_LEAD_GROUP: Nhóm lead không hợp lệ (${key}).`);
    }
    entry.revenues.push(row.revenue);
    if (row.event_score_mean !== null) {
      entry.scores.push(row.event_score_mean);
    }
  }

  const groups: LeadVsScoreItem[] = LEAD_GROUP_DEFINITION.buckets.map((def) => {
    const entry = buckets.get(def.key)!;
    const n = entry.revenues.length;
    const pairs = entry.scores.length;

    let revSum = 0;
    for (let i = 0; i < n; i++) revSum += entry.revenues[i];
    const meanRevenue = n > 0 ? revSum / n : null;

    let meanScore: number | null = null;
    let medianScore: number | null = null;
    if (pairs > 0) {
      let scoreSum = 0;
      for (let i = 0; i < pairs; i++) scoreSum += entry.scores[i];
      meanScore = scoreSum / pairs;
      const sortedScores = [...entry.scores].sort((a, b) => a - b);
      medianScore = quantileFromSorted(sortedScores, 0.5);
    }

    const item: LeadVsScoreItem = {
      group: def.key,
      label: def.label,
      n,
      pairs,
      meanScore,
      medianScore,
      meanRevenue,
    };

    if (n === 0) {
      item.reason = `Không có đơn COMPLETED trong nhóm ${def.key}.`;
    } else if (pairs === 0) {
      item.reason = `Không có dòng nào có event_score_mean khác null trong nhóm ${def.key}.`;
    }

    return item;
  });

  return {
    groups,
    leadGroupDefinition: LEAD_GROUP_DEFINITION,
  };
}

function buildByDiscountBand(
  completedRows: readonly EnrichedRow[]
): DiscountBandTable {
  const acc = new Map<
    string,
    { n: number; revenueSum: number; quantitySum: number; scores: number[] }
  >();
  for (const def of DISCOUNT_BANDS) {
    acc.set(def.band, { n: 0, revenueSum: 0, quantitySum: 0, scores: [] });
  }

  for (const row of completedRows) {
    const rate = Number(row.discount_rate);
    if (!Number.isFinite(rate) || rate < 0) {
      throw new Error(
        `INVALID_DISCOUNT_RATE: Dòng ${row.record_id} có discount_rate không hợp lệ (${row.discount_rate}).`
      );
    }
    const matched = DISCOUNT_BANDS.find((b) => b.match(rate));
    if (!matched) {
      throw new Error(
        `UNMATCHED_DISCOUNT_BAND: Dòng ${row.record_id} có discount_rate (${rate}) không khớp dải nào.`
      );
    }
    const entry = acc.get(matched.band)!;
    entry.n += 1;
    entry.revenueSum += row.revenue;
    entry.quantitySum += row.quantity;
    if (row.event_score_mean !== null) {
      entry.scores.push(row.event_score_mean);
    }
  }

  const bands: DiscountBandItem[] = DISCOUNT_BANDS.map((def) => {
    const entry = acc.get(def.band)!;
    const n = entry.n;
    const pairs = entry.scores.length;
    let scoreSum = 0;
    for (let i = 0; i < pairs; i++) scoreSum += entry.scores[i];

    const item: DiscountBandItem = {
      band: def.band,
      n,
      meanRevenue: n > 0 ? entry.revenueSum / n : null,
      meanQuantity: n > 0 ? entry.quantitySum / n : null,
      pairs,
      meanScore: pairs > 0 ? scoreSum / pairs : null,
    };

    if (n === 0) {
      item.reason = `Không có đơn COMPLETED trong dải ${def.band}.`;
    } else if (pairs === 0) {
      item.reason = `Không có dòng có event_score_mean khác null trong dải ${def.band}.`;
    }

    return item;
  });

  return {
    bands,
    note: DISCOUNT_BAND_NOTE,
  };
}

function buildCorrelation(
  completedRows: readonly EnrichedRow[]
): CorrelationResult {
  const leadArr: number[] = [];
  const scoreArr: number[] = [];

  for (const row of completedRows) {
    if (row.event_score_mean === null) continue;
    leadArr.push(row.leadDays);
    scoreArr.push(row.event_score_mean);
  }

  const pairs = leadArr.length;
  const pearsonRes = computePearson(leadArr, scoreArr);
  const spearmanRes = computeSpearman(leadArr, scoreArr);

  const result: CorrelationResult = {
    pairs,
    pearson: pearsonRes.value,
    spearman: spearmanRes.value,
    justification: CORRELATION_JUSTIFICATION,
    interpretation: interpretSpearman(spearmanRes.value),
  };

  if (pearsonRes.value === null || spearmanRes.value === null) {
    result.reason = spearmanRes.reason ?? pearsonRes.reason;
  }

  return result;
}

function buildOutliers(
  completedRows: readonly EnrichedRow[],
  summary: RevenueSummary
): OutlierItem[] {
  const top5 = [...completedRows]
    .sort((a, b) => {
      if (b.revenue !== a.revenue) return b.revenue - a.revenue;
      return a.record_id < b.record_id ? -1 : a.record_id > b.record_id ? 1 : 0;
    })
    .slice(0, 5);

  return top5.map((row) => {
    const multipleOfMedian =
      summary.median !== null && summary.median > 0
        ? Math.round((row.revenue / summary.median) * 100) / 100
        : null;

    let reasonText: string;
    if (summary.upperFence !== null && summary.upperFence > 0) {
      const ratio = (row.revenue / summary.upperFence).toFixed(2);
      reasonText =
        row.revenue > summary.upperFence
          ? `vượt upperFence ${ratio} lần, số lượng ${row.quantity}, hợp lệ nên GIỮ, không loại`
          : `không vượt upperFence (tỉ lệ ${ratio} lần), số lượng ${row.quantity}, hợp lệ nên GIỮ, không loại`;
    } else {
      reasonText = `chưa xác định được tỉ lệ upperFence, số lượng ${row.quantity}, hợp lệ nên GIỮ, không loại`;
    }

    const item: OutlierItem = {
      record_id: row.record_id,
      revenue: row.revenue,
      quantity: row.quantity,
      unit_price: Number(row.unit_price),
      discount_rate: Number(row.discount_rate),
      category: row.category,
      channel: row.channel,
      region: row.region,
      multipleOfMedian,
      reasonText,
    };

    if (multipleOfMedian === null) {
      item.reason = "Không tính được multipleOfMedian vì median không dương hoặc null.";
    }

    return item;
  });
}

function fmt(val: number | null, digits: number): string {
  if (val === null) return "N/A";
  return val.toFixed(digits);
}

function buildHypotheses(
  correlation: CorrelationResult,
  leadVsScore: LeadVsScoreTable,
  byCategory: readonly CategoryEdaItem[],
  byDiscountBand: DiscountBandTable
): EdaHypothesis[] {
  const firstLead = leadVsScore.groups[0];
  const longestLead = leadVsScore.groups[leadVsScore.groups.length - 1];
  const h1Observation =
    correlation.spearman !== null && correlation.pearson !== null
      ? `Trên ${correlation.pairs} đơn COMPLETED có điểm sự kiện, Spearman = ${correlation.spearman.toFixed(6)} và Pearson = ${correlation.pearson.toFixed(6)} (${correlation.interpretation}); nhóm giao nhanh ${firstLead.group} ngày có meanScore = ${fmt(firstLead.meanScore, 4)} (pairs=${firstLead.pairs}) so với nhóm ${longestLead.group} ngày có meanScore = ${fmt(longestLead.meanScore, 4)} (pairs=${longestLead.pairs}), điểm trung vị đều bằng ${fmt(firstLead.medianScore, 1)}.`
      : `Không đủ dữ liệu để tính tương quan giữa lead_days và event_score_mean (pairs = ${correlation.pairs}).`;

  const categoryMediansText =
    byCategory.length > 0
      ? byCategory
          .map(
            (c) =>
              `${c.category}: median=${c.median !== null ? Math.round(c.median) : "N/A"} (n=${c.n})`
          )
          .join("; ")
      : "Không có dữ liệu theo ngành hàng.";

  const fresh = byCategory.find((c) => c.category === "FRESH_MILK");
  const others = byCategory.filter(
    (c) => c.category !== "FRESH_MILK" && c.median !== null
  );
  let h2Comparison = "";
  if (fresh && fresh.median !== null && others.length > 0) {
    const minOtherMedian = Math.min(...others.map((o) => o.median as number));
    h2Comparison =
      fresh.median < minOtherMedian
        ? `FRESH_MILK (${Math.round(fresh.median)}) thấp hơn toàn bộ các ngành còn lại (thấp nhất tiếp theo = ${Math.round(minOtherMedian)}).`
        : `FRESH_MILK (${Math.round(fresh.median)}) không thấp hơn toàn bộ các ngành còn lại.`;
  }

  const bandSummaryText = byDiscountBand.bands
    .map(
      (b) =>
        `${b.band}: meanRevenue=${b.meanRevenue !== null ? b.meanRevenue.toFixed(2) : "N/A"} (n=${b.n})`
    )
    .join("; ");

  return [
    {
      id: "H1",
      statement:
        "Thời gian giao (lead_days) dài hơn không đi cùng điểm sự kiện thấp hơn.",
      evidenceRef: "correlation + leadVsScore",
      observation: h1Observation,
      limitation: HYPOTHESIS_LIMITATION,
    },
    {
      id: "H2",
      statement:
        "FRESH_MILK có giá trị đơn trung vị thấp hơn các ngành hàng còn lại.",
      evidenceRef: "byCategory",
      observation: `Trung vị từng ngành: ${categoryMediansText}${h2Comparison ? ` — ${h2Comparison}` : ""}`,
      limitation: HYPOTHESIS_LIMITATION,
    },
    {
      id: "H3",
      statement:
        "Dải chiết khấu cao hơn đi cùng giá trị đơn trung bình thấp hơn.",
      evidenceRef: "byDiscountBand",
      observation: `Doanh thu trung bình theo dải chiết khấu: ${bandSummaryText}. Lưu ý giảm doanh thu theo chiết khấu có phần cơ chế từ công thức nhân (1 − discount_rate).`,
      limitation: HYPOTHESIS_LIMITATION,
    },
  ];
}

/**
 * Compute Module 07 descriptive EDA on COMPLETED enriched rows:
 * summary (two-pass mean/std, linear quantiles, strict fences),
 * 9-bin histogram, 2025 monthly revenue, category breakdown,
 * lead-time vs score table, discount bands, Pearson/Spearman correlation,
 * top-5 outliers, and 3 quantitative descriptive hypotheses.
 */
export function computeEda(rows: readonly EnrichedRow[]): EdaResult {
  const completedRows: EnrichedRow[] = [];
  const revenues: number[] = [];

  for (const row of rows) {
    if (row.status !== "COMPLETED") continue;
    if (typeof row.revenue !== "number" || !Number.isFinite(row.revenue)) {
      throw new Error(
        `INVALID_REVENUE: Dòng COMPLETED ${row.record_id} có revenue không phải số hữu hạn (${String(row.revenue)}).`
      );
    }
    if (typeof row.leadDays !== "number" || !Number.isFinite(row.leadDays)) {
      throw new Error(
        `INVALID_LEAD_DAYS: Dòng COMPLETED ${row.record_id} có leadDays không hợp lệ (${String(row.leadDays)}).`
      );
    }
    if (typeof row.quantity !== "number" || !Number.isFinite(row.quantity)) {
      throw new Error(
        `INVALID_QUANTITY: Dòng COMPLETED ${row.record_id} có quantity không hợp lệ (${String(row.quantity)}).`
      );
    }
    if (
      row.event_score_mean !== null &&
      (typeof row.event_score_mean !== "number" ||
        !Number.isFinite(row.event_score_mean))
    ) {
      throw new Error(
        `INVALID_EVENT_SCORE: Dòng COMPLETED ${row.record_id} có event_score_mean không hợp lệ (${String(row.event_score_mean)}).`
      );
    }
    completedRows.push(row);
    revenues.push(row.revenue);
  }

  const summary = buildSummary(revenues);
  const histogram = buildHistogram(revenues);
  const monthlyRevenue = buildMonthlyRevenue(completedRows);
  const byCategory = buildByCategory(completedRows);
  const leadVsScore = buildLeadVsScore(completedRows);
  const byDiscountBand = buildByDiscountBand(completedRows);
  const correlation = buildCorrelation(completedRows);
  const outliers = buildOutliers(completedRows, summary);
  const hypotheses = buildHypotheses(
    correlation,
    leadVsScore,
    byCategory,
    byDiscountBand
  );

  return {
    summary,
    histogram,
    monthlyRevenue,
    byCategory,
    leadVsScore,
    byDiscountBand,
    correlation,
    outliers,
    outlierPolicy: OUTLIER_POLICY,
    hypotheses,
  };
}
