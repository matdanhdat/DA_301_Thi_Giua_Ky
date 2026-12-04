import fs from "node:fs";
import path from "node:path";

export const STANDARD_COLUMNS = [
  "record_id",
  "record_date",
  "branch_id",
  "product_id",
  "dealer_id",
  "channel",
  "quantity",
  "unit_price",
  "unit_cost",
  "discount_rate",
  "status",
  "lead_days",
] as const;

export type StandardColumn = (typeof STANDARD_COLUMNS)[number];

const STANDARD_COLUMN_SET = new Set<string>(STANDARD_COLUMNS);

export interface StandardRow {
  record_id: string;
  record_date: string;
  branch_id: string;
  product_id: string;
  dealer_id: string;
  channel: string;
  quantity: string;
  unit_price: string;
  unit_cost: string;
  discount_rate: string;
  status: string;
  lead_days: string;
  sourceFile: string;
  sourceRow: number;
}

let cachedSourceBMap: Record<string, string> | null = null;

function getSourceBMapping(): Record<string, string> {
  if (cachedSourceBMap) {
    return cachedSourceBMap;
  }

  const mappingPath = path.join(
    process.cwd(),
    "data_de03",
    "schema_mapping.json"
  );
  const raw = fs.readFileSync(mappingPath, "utf8");
  const parsed = JSON.parse(raw) as Record<string, Record<string, string>>;
  const sourceBSection = parsed["source_B.csv"] ?? {};

  const normalized: Record<string, string> = {};
  for (const [sourceCol, targetCol] of Object.entries(sourceBSection)) {
    normalized[sourceCol.trim().toLowerCase()] = targetCol.trim().toLowerCase();
  }

  cachedSourceBMap = normalized;
  return cachedSourceBMap;
}

function mapHeaderToStandard(
  rawHeader: string,
  sourceBMap: Record<string, string>
): string {
  const trimmed = rawHeader.trim();
  const lower = trimmed.toLowerCase();

  if (lower.startsWith("src_")) {
    return sourceBMap[lower] ?? lower;
  }

  return lower;
}

/**
 * Map a raw parsed CSV row to the 12 canonical standard columns while retaining
 * sourceFile and 1-based sourceRow metadata.
 */
export function mapRowToStandard(
  rawRow: Record<string, string>,
  headers: string[],
  sourceFile = "",
  sourceRow = 0
): StandardRow {
  const sourceBMap = getSourceBMapping();

  const mapped: StandardRow = {
    record_id: "",
    record_date: "",
    branch_id: "",
    product_id: "",
    dealer_id: "",
    channel: "",
    quantity: "",
    unit_price: "",
    unit_cost: "",
    discount_rate: "",
    status: "",
    lead_days: "",
    sourceFile: sourceFile || String(rawRow.sourceFile ?? ""),
    sourceRow:
      sourceRow > 0
        ? sourceRow
        : Number.isFinite(Number(rawRow.sourceRow))
          ? Number(rawRow.sourceRow)
          : 0,
  };

  for (const header of headers) {
    const standardKey = mapHeaderToStandard(header, sourceBMap);
    if (STANDARD_COLUMN_SET.has(standardKey)) {
      mapped[standardKey as StandardColumn] = rawRow[header] ?? "";
    }
  }

  return mapped;
}
