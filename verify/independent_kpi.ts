const BIGINT_ZERO = BigInt(0);
const BIGINT_ONE = BigInt(1);
const BIGINT_TWO = BigInt(2);
const BIGINT_TEN = BigInt(10);

const MONTHS_2025_SET = new Set([
  "2025-01",
  "2025-02",
  "2025-03",
  "2025-04",
  "2025-05",
  "2025-06",
  "2025-07",
  "2025-08",
  "2025-09",
  "2025-10",
  "2025-11",
  "2025-12",
]);
const MONTHS_Q3_SET = new Set(["2025-07", "2025-08", "2025-09"]);
const MONTHS_Q4_SET = new Set(["2025-10", "2025-11", "2025-12"]);

interface Fraction {
  num: bigint;
  den: bigint;
}

export interface IndependentPeriodKpi {
  rows: number;
  completed: number;
  returned: number;
  cancelled: number;
  revenue: number;
  grossProfit: number;
  grossMargin: number | null;
  aov: number | null;
  returnRate: number | null;
  totalTargetUsed: number;
  matchedRevenue: number;
  unmatchedRevenue: number;
  targetAttainment: number | null;
  naReasons: string[];
}

export interface IndependentVerifyResult {
  totalExportRows: number;
  mismatchRows: number;
  mismatchSampleIds: string[];
  year2025: IndependentPeriodKpi;
  q3: IndependentPeriodKpi;
  q4: IndependentPeriodKpi;
  q3VsQ4: {
    q3Revenue: number;
    q4Revenue: number;
    deltaRevenue: number;
    pctChange: number | null;
    q3ReturnRate: number | null;
    q4ReturnRate: number | null;
    reason?: string;
  };
}

function tenPow(n: number): bigint {
  let acc = BIGINT_ONE;
  for (let i = 0; i < n; i++) {
    acc *= BIGINT_TEN;
  }
  return acc;
}

function parseFraction(raw: string): Fraction {
  const s = raw.trim();
  const norm = s.startsWith("+") ? s.slice(1) : s;
  const fixed = norm.startsWith(".")
    ? `0${norm}`
    : norm.startsWith("-.")
      ? `-0${norm.slice(1)}`
      : norm;
  const match = /^(-?)(\d+)(?:\.(\d+))?$/.exec(fixed);
  if (!match) {
    throw new Error(`INVALID_NUMERIC_TOKEN: "${raw}"`);
  }
  const sign = match[1];
  const intDigits = match[2];
  const fracDigits = match[3] ?? "";
  return {
    num: BigInt(`${sign}${intDigits}${fracDigits}`),
    den: tenPow(fracDigits.length),
  };
}

function mulFraction(a: Fraction, b: Fraction): Fraction {
  return {
    num: a.num * b.num,
    den: a.den * b.den,
  };
}

function subFraction(a: Fraction, b: Fraction): Fraction {
  return {
    num: a.num * b.den - b.num * a.den,
    den: a.den * b.den,
  };
}

/**
 * Independent BigInt ROUND_HALF_UP from rational fraction: (2*num + den) / (2*den).
 */
export function roundHalfUpFraction(f: Fraction): number {
  if (f.den <= BIGINT_ZERO || f.num < BIGINT_ZERO) {
    throw new Error(
      `INVALID_FRACTION_FOR_ROUNDING: num=${f.num.toString()}, den=${f.den.toString()}`
    );
  }
  const rounded = (BIGINT_TWO * f.num + f.den) / (BIGINT_TWO * f.den);
  const num = Number(rounded);
  if (!Number.isSafeInteger(num)) {
    throw new Error(`UNSAFE_INTEGER_RESULT: ${rounded.toString()}`);
  }
  return num;
}

export function calcRowFinancials(
  quantityRaw: string,
  unitPriceRaw: string,
  unitCostRaw: string,
  discountRateRaw: string,
  statusRaw: string
): { revenue: number; cost: number; grossProfit: number } {
  const status = statusRaw.trim().toUpperCase();
  if (status !== "COMPLETED") {
    return { revenue: 0, cost: 0, grossProfit: 0 };
  }
  const qty = parseFraction(quantityRaw);
  const price = parseFraction(unitPriceRaw);
  const cost = parseFraction(unitCostRaw);
  const disc = parseFraction(discountRateRaw);
  const oneMinusDisc = subFraction({ num: BIGINT_ONE, den: BIGINT_ONE }, disc);

  if (
    qty.num < BIGINT_ZERO ||
    price.num < BIGINT_ZERO ||
    cost.num < BIGINT_ZERO ||
    disc.num < BIGINT_ZERO ||
    oneMinusDisc.num < BIGINT_ZERO
  ) {
    throw new Error("INVALID_NEGATIVE_OR_DISCOUNT_OUT_OF_RANGE");
  }

  const revenueFrac = mulFraction(mulFraction(qty, price), oneMinusDisc);
  const costFrac = mulFraction(qty, cost);
  const revenue = roundHalfUpFraction(revenueFrac);
  const costVal = roundHalfUpFraction(costFrac);
  return {
    revenue,
    cost: costVal,
    grossProfit: revenue - costVal,
  };
}

function stripBom(text: string): string {
  return text.startsWith("\uFEFF") ? text.slice(1) : text;
}

/**
 * Independent CSV parser supporting UTF-8 BOM, CRLF/LF, quoted fields with commas,
 * newlines, and escaped double quotes (""), ignoring completely blank lines.
 */
export function parseIndependentCsv(rawText: string): {
  headers: string[];
  rows: Record<string, string>[];
} {
  const text = stripBom(rawText);
  const records: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;
  let hadQuotes = false;
  let idx = 0;

  while (idx < text.length) {
    const ch = text[idx];

    if (inQuotes) {
      if (ch === '"') {
        if (text[idx + 1] === '"') {
          cell += '"';
          idx += 2;
        } else {
          inQuotes = false;
          idx++;
        }
      } else {
        cell += ch;
        idx++;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
      hadQuotes = true;
      idx++;
    } else if (ch === ",") {
      row.push(cell);
      cell = "";
      hadQuotes = false;
      idx++;
    } else if (ch === "\r" || ch === "\n") {
      row.push(cell);
      const isBlankLine =
        !hadQuotes && row.length === 1 && row[0].trim() === "";
      if (!isBlankLine) {
        records.push(row);
      }
      row = [];
      cell = "";
      hadQuotes = false;
      if (ch === "\r" && text[idx + 1] === "\n") {
        idx += 2;
      } else {
        idx++;
      }
    } else {
      cell += ch;
      idx++;
    }
  }

  if (inQuotes) {
    throw new Error("UNCLOSED_QUOTE_IN_CSV");
  }

  if (cell.length > 0 || row.length > 0 || hadQuotes) {
    row.push(cell);
    const isBlankLine =
      !hadQuotes && row.length === 1 && row[0].trim() === "";
    if (!isBlankLine) {
      records.push(row);
    }
  }

  if (records.length === 0) {
    return { headers: [], rows: [] };
  }

  const headers = records[0].map((h) => h.trim());
  const rows: Record<string, string>[] = [];
  for (let r = 1; r < records.length; r++) {
    const rec = records[r];
    const obj: Record<string, string> = {};
    for (let c = 0; c < headers.length; c++) {
      obj[headers[c]] = rec[c] ?? "";
    }
    rows.push(obj);
  }

  return { headers, rows };
}

function mergeCleanCsvParts(parts: readonly string[]): string {
  if (parts.length === 0) {
    throw new Error("EMPTY_EXPORT_PARTS");
  }
  const chunks: string[] = [];
  let expectedHeaderLine: string | null = null;

  for (let i = 0; i < parts.length; i++) {
    const noBom = stripBom(parts[i]);
    if (noBom.trim() === "") continue;

    const nlIdx = noBom.indexOf("\n");
    const firstLineRaw = nlIdx === -1 ? noBom : noBom.slice(0, nlIdx);
    const firstLineNorm = firstLineRaw.replace(/\r$/, "").trim();
    const body = nlIdx === -1 ? "" : noBom.slice(nlIdx + 1);

    if (i === 0) {
      expectedHeaderLine = firstLineNorm;
      const chunk = noBom.endsWith("\n") ? noBom : `${noBom}\n`;
      chunks.push(chunk);
    } else {
      if (expectedHeaderLine !== null && firstLineNorm !== expectedHeaderLine) {
        throw new Error(
          `HEADER_MISMATCH_IN_PART_${i + 1}: "${firstLineNorm}" !== "${expectedHeaderLine}"`
        );
      }
      if (body.trim() !== "") {
        chunks.push(body.endsWith("\n") ? body : `${body}\n`);
      }
    }
  }

  return chunks.join("");
}

function buildTargetLookup(targetsText: string): Map<string, number> {
  const { rows } = parseIndependentCsv(targetsText);
  const map = new Map<string, number>();
  for (const r of rows) {
    const month = (r.month ?? "").trim();
    const branch = (r.branch_id ?? "").trim().toUpperCase();
    const rawVal = (r.revenue_target ?? "").trim();
    if (!month || !branch || !/^\d+$/.test(rawVal)) {
      throw new Error(`INVALID_TARGET_ROW: ${JSON.stringify(r)}`);
    }
    const key = `${month}|${branch}`;
    if (map.has(key)) {
      throw new Error(`DUPLICATE_TARGET_KEY: ${key}`);
    }
    map.set(key, Number(rawVal));
  }
  return map;
}

interface RowCalcRecord {
  month: string;
  branchId: string;
  status: string;
  revenue: number;
  grossProfit: number;
}

function summarizePeriod(
  records: readonly RowCalcRecord[],
  allowedMonths: Set<string>,
  targetMap: Map<string, number>
): IndependentPeriodKpi {
  let rows = 0;
  let completed = 0;
  let returned = 0;
  let cancelled = 0;
  let revenue = 0;
  let grossProfit = 0;
  const revByKey = new Map<string, number>();

  for (const r of records) {
    if (!allowedMonths.has(r.month)) continue;
    rows++;
    if (r.status === "COMPLETED") completed++;
    else if (r.status === "RETURNED") returned++;
    else if (r.status === "CANCELLED") cancelled++;

    revenue += r.revenue;
    grossProfit += r.grossProfit;
    const k = `${r.month}|${r.branchId}`;
    revByKey.set(k, (revByKey.get(k) ?? 0) + r.revenue);
  }

  let totalTargetUsed = 0;
  let matchedRevenue = 0;
  let unmatchedRevenue = 0;

  for (const [k, rev] of revByKey.entries()) {
    const t = targetMap.get(k);
    if (t !== undefined) {
      totalTargetUsed += t;
      matchedRevenue += rev;
    } else {
      unmatchedRevenue += rev;
    }
  }

  const naReasons: string[] = [];
  const grossMargin = revenue > 0 ? grossProfit / revenue : null;
  if (grossMargin === null) {
    naReasons.push("grossMargin=null vì revenue <= 0.");
  }

  const aov = completed > 0 ? revenue / completed : null;
  if (aov === null) {
    naReasons.push("aov=null vì không có đơn COMPLETED.");
  }

  const denomReturn = completed + returned;
  const returnRate = denomReturn > 0 ? returned / denomReturn : null;
  if (returnRate === null) {
    naReasons.push("returnRate=null vì COMPLETED + RETURNED = 0.");
  }

  const targetAttainment =
    totalTargetUsed > 0 ? matchedRevenue / totalTargetUsed : null;
  if (targetAttainment === null) {
    naReasons.push("targetAttainment=null vì tổng chỉ tiêu = 0.");
  }

  return {
    rows,
    completed,
    returned,
    cancelled,
    revenue,
    grossProfit,
    grossMargin,
    aov,
    returnRate,
    totalTargetUsed,
    matchedRevenue,
    unmatchedRevenue,
    targetAttainment,
    naReasons,
  };
}

/**
 * Independently verify KPIs and line-by-line revenue/gross_profit from exported clean CSV parts
 * without importing anything from production modules or trusting precomputed revenue/gross_profit columns.
 */
export function verifyFromExport(
  cleanParts: string[],
  targetsText: string
): IndependentVerifyResult {
  const mergedCsv = mergeCleanCsvParts(cleanParts);
  const { rows } = parseIndependentCsv(mergedCsv);
  const targetMap = buildTargetLookup(targetsText);

  const calcRecords: RowCalcRecord[] = [];
  let mismatchRows = 0;
  const mismatchSampleIds: string[] = [];

  for (const r of rows) {
    const recordId = (r.record_id ?? "").trim();
    const month = (r.record_date ?? "").trim().slice(0, 7);
    const branchId = (r.branch_id ?? "").trim().toUpperCase();
    const status = (r.status ?? "").trim().toUpperCase();

    const calc = calcRowFinancials(
      r.quantity ?? "",
      r.unit_price ?? "",
      r.unit_cost ?? "",
      r.discount_rate ?? "",
      status
    );

    const exportedRevenue = Number((r.revenue ?? "").trim());
    const exportedGrossProfit = Number((r.gross_profit ?? "").trim());
    if (
      !Number.isSafeInteger(exportedRevenue) ||
      !Number.isSafeInteger(exportedGrossProfit) ||
      calc.revenue !== exportedRevenue ||
      calc.grossProfit !== exportedGrossProfit
    ) {
      mismatchRows++;
      if (mismatchSampleIds.length < 5) {
        mismatchSampleIds.push(recordId);
      }
    }

    calcRecords.push({
      month,
      branchId,
      status,
      revenue: calc.revenue,
      grossProfit: calc.grossProfit,
    });
  }

  const year2025 = summarizePeriod(calcRecords, MONTHS_2025_SET, targetMap);
  const q3 = summarizePeriod(calcRecords, MONTHS_Q3_SET, targetMap);
  const q4 = summarizePeriod(calcRecords, MONTHS_Q4_SET, targetMap);

  const deltaRevenue = q4.revenue - q3.revenue;
  const pctChange = q3.revenue > 0 ? deltaRevenue / q3.revenue : null;
  const q3VsQ4: IndependentVerifyResult["q3VsQ4"] = {
    q3Revenue: q3.revenue,
    q4Revenue: q4.revenue,
    deltaRevenue,
    pctChange,
    q3ReturnRate: q3.returnRate,
    q4ReturnRate: q4.returnRate,
  };
  if (pctChange === null) {
    q3VsQ4.reason = "pctChange=null vì doanh thu Q3 = 0.";
  }

  return {
    totalExportRows: calcRecords.length,
    mismatchRows,
    mismatchSampleIds,
    year2025,
    q3,
    q4,
    q3VsQ4,
  };
}
