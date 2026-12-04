import path from "node:path";
import {
  mapRowToStandard,
  STANDARD_COLUMNS,
  type StandardColumn,
  type StandardRow,
} from "./columns";
import { parseCsv } from "./csv";
import { loadDimensions, type Dimensions } from "./dimensions";

export interface SourceFileInput {
  fileName: string;
  text: string;
}

export interface QuarantineRow {
  sourceFile: string;
  sourceRow: number;
  record_id: string;
  reasons: string[];
}

export interface DuplicateRow {
  sourceFile: string;
  sourceRow: number;
  record_id: string;
  reason: string;
}

export interface Reconciliation {
  rawRows: number;
  clean: number;
  quarantine: number;
  duplicates: number;
  balanced: boolean;
}

export interface PrepareResult {
  clean: StandardRow[];
  quarantine: QuarantineRow[];
  duplicates: DuplicateRow[];
  reconciliation: Reconciliation;
  cleanRatio: number;
  reasonCounts: Record<string, number>;
}

const UPPERCASE_COLUMNS = new Set<StandardColumn>([
  "record_id",
  "branch_id",
  "product_id",
  "dealer_id",
  "channel",
  "status",
]);

const NUMERIC_COLUMNS = [
  "quantity",
  "unit_price",
  "unit_cost",
  "discount_rate",
  "lead_days",
] as const;

type NumericColumn = (typeof NUMERIC_COLUMNS)[number];

const VALID_CHANNELS = new Set([
  "GENERAL_TRADE",
  "MODERN_TRADE",
  "DIRECT",
]);

const VALID_STATUSES = new Set(["COMPLETED", "CANCELLED", "RETURNED"]);

function sortSourceFiles(sourceFiles: SourceFileInput[]): SourceFileInput[] {
  return [...sourceFiles]
    .map((file, idx) => ({ file, idx }))
    .sort((a, b) => {
      const nameA = path.basename(a.file.fileName).toLowerCase();
      const nameB = path.basename(b.file.fileName).toLowerCase();
      const rankA =
        nameA === "source_a.csv" ? 0 : nameA === "source_b.csv" ? 1 : 2;
      const rankB =
        nameB === "source_a.csv" ? 0 : nameB === "source_b.csv" ? 1 : 2;
      if (rankA !== rankB) {
        return rankA - rankB;
      }
      return a.idx - b.idx;
    })
    .map((entry) => entry.file);
}

function normalizeRow(row: StandardRow): StandardRow {
  const normalized: StandardRow = {
    ...row,
  };

  for (const col of STANDARD_COLUMNS) {
    const trimmed = row[col].trim();
    normalized[col] = UPPERCASE_COLUMNS.has(col)
      ? trimmed.toUpperCase()
      : trimmed;
  }

  return normalized;
}

function parseCalendarDate(value: string): string | null {
  let year: number;
  let month: number;
  let day: number;

  const isoMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (isoMatch) {
    year = Number(isoMatch[1]);
    month = Number(isoMatch[2]);
    day = Number(isoMatch[3]);
  } else {
    const dmyMatch = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(value);
    if (!dmyMatch) {
      return null;
    }
    day = Number(dmyMatch[1]);
    month = Number(dmyMatch[2]);
    year = Number(dmyMatch[3]);
  }

  if (month < 1 || month > 12 || day < 1 || day > 31) {
    return null;
  }

  const dt = new Date(Date.UTC(year, month - 1, day));
  if (
    dt.getUTCFullYear() !== year ||
    dt.getUTCMonth() !== month - 1 ||
    dt.getUTCDate() !== day
  ) {
    return null;
  }

  const yyyy = String(year).padStart(4, "0");
  const mm = String(month).padStart(2, "0");
  const dd = String(day).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

function parseNumericString(
  value: string
): { num: number; cleanStr: string } | null {
  if (value === "") {
    return null;
  }

  let cleanStr: string;
  if (/^[+-]?\d{1,3}(,\d{3})+(\.\d+)?$/.test(value)) {
    cleanStr = value.replace(/,/g, "");
  } else if (/^[+-]?(\d+(\.\d+)?|\.\d+)$/.test(value)) {
    cleanStr = value;
  } else {
    return null;
  }

  const num = Number(cleanStr);
  if (!Number.isFinite(num)) {
    return null;
  }

  return { num, cleanStr };
}

function canonicalizeNumberForComparison(value: string): string {
  if (value === "") {
    return "";
  }
  const parsed = parseNumericString(value);
  if (!parsed) {
    return value;
  }
  return Object.is(parsed.num, -0) ? "0" : String(parsed.num);
}

function canonicalizeRowSignature(row: StandardRow): string {
  const tuple: string[] = [
    row.record_id,
    parseCalendarDate(row.record_date) ?? row.record_date,
    row.branch_id,
    row.product_id,
    row.dealer_id,
    row.channel,
    canonicalizeNumberForComparison(row.quantity),
    canonicalizeNumberForComparison(row.unit_price),
    canonicalizeNumberForComparison(row.unit_cost),
    canonicalizeNumberForComparison(row.discount_rate),
    row.status,
    canonicalizeNumberForComparison(row.lead_days),
  ];

  return JSON.stringify(tuple);
}

function validateNumericField(
  col: NumericColumn,
  rawValue: string,
  reasons: string[]
): string | null {
  if (rawValue === "") {
    return null;
  }

  const parsed = parseNumericString(rawValue);
  if (!parsed) {
    reasons.push(`NOT_NUMERIC_${col}`);
    return null;
  }

  const { num, cleanStr } = parsed;

  switch (col) {
    case "quantity":
      if (!Number.isInteger(num) || num <= 0) {
        reasons.push("BAD_quantity");
      }
      break;
    case "unit_price":
      if (num < 0) {
        reasons.push("NEGATIVE_unit_price");
      }
      break;
    case "unit_cost":
      if (num < 0) {
        reasons.push("NEGATIVE_unit_cost");
      }
      break;
    case "discount_rate":
      if (num < 0 || num > 1) {
        reasons.push("BAD_discount_rate");
      }
      break;
    case "lead_days":
      if (!Number.isInteger(num) || num < 0) {
        reasons.push("BAD_lead_days");
      }
      break;
  }

  return cleanStr;
}

function validateAndFormatRow(
  row: StandardRow,
  dimensions: Dimensions
): { cleanRow: StandardRow | null; reasons: string[] } {
  const reasons: string[] = [];

  for (const col of STANDARD_COLUMNS) {
    if (row[col] === "") {
      reasons.push(`MISSING_${col}`);
    }
  }

  let normalizedDate: string | null = null;
  if (row.record_date !== "") {
    normalizedDate = parseCalendarDate(row.record_date);
    if (!normalizedDate) {
      reasons.push("BAD_DATE");
    }
  }

  if (row.branch_id !== "" && !dimensions.branch_id.has(row.branch_id)) {
    reasons.push("FK_branch_id");
  }
  if (row.product_id !== "" && !dimensions.product_id.has(row.product_id)) {
    reasons.push("FK_product_id");
  }
  if (row.dealer_id !== "" && !dimensions.dealer_id.has(row.dealer_id)) {
    reasons.push("FK_dealer_id");
  }

  if (row.channel !== "" && !VALID_CHANNELS.has(row.channel)) {
    reasons.push("BAD_CHANNEL");
  }
  if (row.status !== "" && !VALID_STATUSES.has(row.status)) {
    reasons.push("BAD_STATUS");
  }

  const cleanNumbers: Partial<Record<NumericColumn, string>> = {};
  for (const col of NUMERIC_COLUMNS) {
    const cleanStr = validateNumericField(col, row[col], reasons);
    if (cleanStr !== null) {
      cleanNumbers[col] = cleanStr;
    }
  }

  if (reasons.length > 0) {
    return { cleanRow: null, reasons };
  }

  const cleanRow: StandardRow = {
    ...row,
    record_date: normalizedDate ?? row.record_date,
    quantity: cleanNumbers.quantity ?? row.quantity,
    unit_price: cleanNumbers.unit_price ?? row.unit_price,
    unit_cost: cleanNumbers.unit_cost ?? row.unit_cost,
    discount_rate: cleanNumbers.discount_rate ?? row.discount_rate,
    lead_days: cleanNumbers.lead_days ?? row.lead_days,
  };

  return { cleanRow, reasons: [] };
}

/**
 * Normalize, deduplicate, validate, and reconcile raw CSV inputs into
 * clean, quarantine, and duplicates collections without altering valid outliers.
 */
export function prepare(
  sourceFiles: SourceFileInput[],
  dimensions = loadDimensions()
): PrepareResult {
  const orderedFiles = sortSourceFiles(sourceFiles);
  const quarantine: QuarantineRow[] = [];
  const duplicates: DuplicateRow[] = [];
  const clean: StandardRow[] = [];

  let rawRows = 0;
  const groupsById = new Map<string, StandardRow[]>();

  for (const source of orderedFiles) {
    const { headers, rows } = parseCsv(source.text);
    rawRows += rows.length;

    for (let i = 0; i < rows.length; i++) {
      const mapped = mapRowToStandard(rows[i], headers, source.fileName, i + 1);
      const normalized = normalizeRow(mapped);

      if (normalized.record_id === "") {
        quarantine.push({
          sourceFile: normalized.sourceFile,
          sourceRow: normalized.sourceRow,
          record_id: "",
          reasons: ["MISSING_record_id"],
        });
        continue;
      }

      const group = groupsById.get(normalized.record_id);
      if (group) {
        group.push(normalized);
      } else {
        groupsById.set(normalized.record_id, [normalized]);
      }
    }
  }

  const keptRows: StandardRow[] = [];

  for (const group of groupsById.values()) {
    if (group.length === 1) {
      keptRows.push(group[0]);
      continue;
    }

    const firstSig = canonicalizeRowSignature(group[0]);
    const hasConflict = group
      .slice(1)
      .some((candidate) => canonicalizeRowSignature(candidate) !== firstSig);

    if (hasConflict) {
      for (const member of group) {
        quarantine.push({
          sourceFile: member.sourceFile,
          sourceRow: member.sourceRow,
          record_id: member.record_id,
          reasons: ["CONFLICTING_DUPLICATE_GROUP"],
        });
      }
      continue;
    }

    const primary = group[0];
    keptRows.push(primary);
    for (let i = 1; i < group.length; i++) {
      const dup = group[i];
      duplicates.push({
        sourceFile: dup.sourceFile,
        sourceRow: dup.sourceRow,
        record_id: dup.record_id,
        reason: `DUPLICATE_OF_${primary.sourceFile}:${primary.sourceRow}`,
      });
    }
  }

  for (const row of keptRows) {
    const { cleanRow, reasons } = validateAndFormatRow(row, dimensions);
    if (cleanRow) {
      clean.push(cleanRow);
    } else {
      quarantine.push({
        sourceFile: row.sourceFile,
        sourceRow: row.sourceRow,
        record_id: row.record_id,
        reasons,
      });
    }
  }

  const reasonCounts: Record<string, number> = {};
  for (const item of quarantine) {
    for (const reason of item.reasons) {
      reasonCounts[reason] = (reasonCounts[reason] ?? 0) + 1;
    }
  }

  const reconciliation: Reconciliation = {
    rawRows,
    clean: clean.length,
    quarantine: quarantine.length,
    duplicates: duplicates.length,
    balanced:
      rawRows === clean.length + quarantine.length + duplicates.length,
  };

  const cleanRatio = rawRows > 0 ? clean.length / rawRows : 0;

  return {
    clean,
    quarantine,
    duplicates,
    reconciliation,
    cleanRatio,
    reasonCounts,
  };
}
