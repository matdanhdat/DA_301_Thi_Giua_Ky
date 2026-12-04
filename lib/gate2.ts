export interface Gate2Metrics {
  rawTotal: number;
  clean: number;
  completedClean: number;
  cleanByQuarter: {
    Q3: number;
    Q4: number;
  };
}

export interface Gate2Finding {
  code: string;
  message: string;
}

export interface Gate2Result {
  ok: boolean;
  blockers: Gate2Finding[];
  warnings: Gate2Finding[];
  metrics: Gate2Metrics;
}

const MIN_CLEAN_ROWS = 100;
const MIN_CLEAN_RATIO_BLOCK = 0.2;
const MIN_CLEAN_RATIO_WARN = 0.8;
const MIN_QUARTER_ROWS = 100;

/**
 * Gate 2: block downstream KPI / export if clean data is practically unusable,
 * or emit soft warnings when clean ratio is low or Q3/Q4 sample sizes are small.
 */
export function gate2(metrics: Gate2Metrics): Gate2Result {
  const blockers: Gate2Finding[] = [];
  const warnings: Gate2Finding[] = [];

  if (metrics.rawTotal <= 0) {
    blockers.push({
      code: "CLEAN_TOO_FEW",
      message: `Không có dữ liệu đầu vào hợp lệ (rawTotal = ${metrics.rawTotal}, clean = ${metrics.clean}); cần tối thiểu ${MIN_CLEAN_ROWS} dòng sạch.`,
    });
    return {
      ok: false,
      blockers,
      warnings,
      metrics,
    };
  }

  const ratio = metrics.clean / metrics.rawTotal;
  const ratioPct = (ratio * 100).toFixed(2);

  if (metrics.clean < MIN_CLEAN_ROWS) {
    blockers.push({
      code: "CLEAN_TOO_FEW",
      message: `Chỉ còn ${metrics.clean} dòng sạch, ít hơn mức tối thiểu ${MIN_CLEAN_ROWS} dòng nên không đủ dữ liệu để tiếp tục.`,
    });
  }

  if (ratio < MIN_CLEAN_RATIO_BLOCK) {
    blockers.push({
      code: "CLEAN_RATIO_TOO_LOW",
      message: `Tỷ lệ dữ liệu sạch quá thấp (${ratioPct}% = ${metrics.clean}/${metrics.rawTotal}, dưới ngưỡng 20.00%).`,
    });
  }

  if (metrics.completedClean === 0) {
    blockers.push({
      code: "NO_COMPLETED",
      message: `Không có dòng COMPLETED nào sau làm sạch (completedClean = 0/${metrics.clean}).`,
    });
  }

  if (ratio >= MIN_CLEAN_RATIO_BLOCK && ratio < MIN_CLEAN_RATIO_WARN) {
    warnings.push({
      code: "CLEAN_RATIO_LOW",
      message: `Tỷ lệ dữ liệu sạch còn thấp (${ratioPct}% = ${metrics.clean}/${metrics.rawTotal}, dưới 80.00%).`,
    });
  }

  if (
    metrics.cleanByQuarter.Q3 < MIN_QUARTER_ROWS ||
    metrics.cleanByQuarter.Q4 < MIN_QUARTER_ROWS
  ) {
    warnings.push({
      code: "INSUFFICIENT_Q3_Q4",
      message: `Dữ liệu quý Q3 (${metrics.cleanByQuarter.Q3} dòng) hoặc Q4 (${metrics.cleanByQuarter.Q4} dòng) ít hơn ${MIN_QUARTER_ROWS} dòng: không đủ dữ liệu để so sánh Q3 và Q4.`,
    });
  }

  return {
    ok: blockers.length === 0,
    blockers,
    warnings,
    metrics,
  };
}
