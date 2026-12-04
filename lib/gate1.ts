import fs from "node:fs";
import path from "node:path";
import { parseCsv } from "./csv";

export const REQUIRED_COLUMNS = [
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

const REQUIRED_COLUMN_SET = new Set<string>(REQUIRED_COLUMNS);

const NUMERIC_COLUMNS = [
  "quantity",
  "unit_price",
  "unit_cost",
  "discount_rate",
  "lead_days",
] as const;

const THOUSAND_SEPARATOR_COLUMNS = new Set<string>([
  "unit_price",
  "unit_cost",
]);

const MIN_RECOMMENDED_ROWS = 100;

export interface Gate1Result {
  ok: boolean;
  errors: string[];
  warnings: string[];
  rowCount: number;
  mappedHeaders: string[];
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

function mapHeader(
  rawHeader: string,
  sourceBMap: Record<string, string>
): string {
  const trimmed = rawHeader.trim();
  const lower = trimmed.toLowerCase();

  if (lower.startsWith("src_")) {
    return sourceBMap[lower] ?? trimmed;
  }

  if (REQUIRED_COLUMN_SET.has(lower)) {
    return lower;
  }

  return trimmed;
}

function isNumericCell(value: string, allowThousandComma: boolean): boolean {
  const trimmed = value.trim();
  if (trimmed === "") {
    return false;
  }

  if (allowThousandComma && /^[+-]?\d{1,3}(,\d{3})+(\.\d+)?$/.test(trimmed)) {
    return Number.isFinite(Number(trimmed.replace(/,/g, "")));
  }

  if (/^[+-]?(\d+(\.\d+)?|\.\d+)$/.test(trimmed)) {
    return Number.isFinite(Number(trimmed));
  }

  return false;
}

/**
 * Validate structural integrity of a raw CSV payload without modifying or dropping rows.
 */
export function gate1(fileName: string, text: string): Gate1Result {
  void fileName;

  const withoutBom = text.startsWith("\uFEFF") ? text.slice(1) : text;
  if (withoutBom.trim() === "") {
    return {
      ok: false,
      errors: ["EMPTY_FILE: File rỗng hoặc chỉ toàn khoảng trắng."],
      warnings: [],
      rowCount: 0,
      mappedHeaders: [],
    };
  }

  const { headers, rows } = parseCsv(text);
  if (headers.length === 0) {
    return {
      ok: false,
      errors: ["EMPTY_FILE: File rỗng hoặc chỉ toàn khoảng trắng."],
      warnings: [],
      rowCount: 0,
      mappedHeaders: [],
    };
  }

  const sourceBMap = getSourceBMapping();
  const mappedHeaders = headers.map((header) => mapHeader(header, sourceBMap));

  const errors: string[] = [];
  const warnings: string[] = [];

  if (rows.length === 0) {
    errors.push(
      "HEADER_ONLY: File chỉ có dòng tiêu đề (header), không có dòng dữ liệu."
    );
  }

  const mappedSet = new Set(mappedHeaders);
  const missingColumns = REQUIRED_COLUMNS.filter((col) => !mappedSet.has(col));
  if (missingColumns.length > 0) {
    errors.push(
      `MISSING_COLUMNS: Thiếu các cột bắt buộc sau ánh xạ: ${missingColumns.join(", ")}.`
    );
  }

  const unknownColumns = mappedHeaders.filter(
    (col) => !REQUIRED_COLUMN_SET.has(col)
  );
  if (unknownColumns.length > 0) {
    warnings.push(
      `Phát hiện cột lạ ngoài danh sách chuẩn: ${unknownColumns.join(", ")}.`
    );
  }

  if (rows.length > 0) {
    const indicesByMapped = new Map<string, number[]>();
    mappedHeaders.forEach((mapped, idx) => {
      const indices = indicesByMapped.get(mapped) ?? [];
      indices.push(idx);
      indicesByMapped.set(mapped, indices);
    });

    for (const numericCol of NUMERIC_COLUMNS) {
      const indices = indicesByMapped.get(numericCol);
      if (!indices || indices.length === 0) {
        continue;
      }

      const allowThousandComma = THOUSAND_SEPARATOR_COLUMNS.has(numericCol);
      let hasValidNumber = false;

      for (const row of rows) {
        for (const idx of indices) {
          const origHeader = headers[idx];
          const cellValue = row[origHeader] ?? "";
          if (cellValue.trim() === "") {
            continue;
          }
          if (isNumericCell(cellValue, allowThousandComma)) {
            hasValidNumber = true;
            break;
          }
        }
        if (hasValidNumber) {
          break;
        }
      }

      if (!hasValidNumber) {
        errors.push(
          `NUMERIC_ALL_TEXT: Cột "${numericCol}" không có giá trị nào đọc được thành số (toàn chữ hoặc toàn ô rỗng).`
        );
      }
    }

    if (rows.length < MIN_RECOMMENDED_ROWS) {
      warnings.push(
        `Chỉ có ${rows.length} dòng dữ liệu (< ${MIN_RECOMMENDED_ROWS} dòng): dữ liệu quá ít, kết quả có thể kém tin cậy.`
      );
    }
  }

  return {
    ok: errors.length === 0,
    errors,
    warnings,
    rowCount: rows.length,
    mappedHeaders,
  };
}
