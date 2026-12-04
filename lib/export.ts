import type { EnrichedRow, EnrichResult } from "./enrich";
import type { Gate2Result } from "./gate2";
import type { DuplicateRow, PrepareResult, QuarantineRow } from "./prepare";

export const EXPORT_ROWS_PER_PART = 15000;
export const UTF8_BOM = "\uFEFF";

export type ExportFileName = "clean" | "quarantine" | "duplicates";

export interface ExportManifestItem {
  file: ExportFileName;
  rows: number;
  parts: number;
  filenames: string[];
  bytesPerPart: number[];
}

export interface ExportFileEntry extends ExportManifestItem {
  partContents: string[];
}

export interface ExportSuccess {
  ok: true;
  files: ExportFileEntry[];
  manifest: ExportManifestItem[];
}

export interface ExportBlocked {
  ok: false;
  gate2: Gate2Result;
}

export type ExportBundleResult = ExportSuccess | ExportBlocked;

export const CLEAN_EXPORT_HEADERS = [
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
  "revenue",
  "gross_profit",
  "region",
  "category",
  "segment",
  "event_count",
  "event_score_mean",
  "source_file",
  "source_row",
] as const;

export const QUARANTINE_EXPORT_HEADERS = [
  "source_file",
  "source_row",
  "record_id",
  "reason",
] as const;

export const DUPLICATES_EXPORT_HEADERS = [
  "source_file",
  "source_row",
  "record_id",
  "reason",
] as const;

function escapeCsvCell(value: string): string {
  if (/[",\r\n]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

function formatEventScoreMean(mean: number | null): string {
  if (mean === null) {
    return "";
  }
  return String(Number(mean.toFixed(6)));
}

/**
 * Lưu ý cho giao diện về sau: mỗi phần xuất đều có BOM UTF-8 (\uFEFF) và dòng tiêu đề ở đầu
 * để từng phần đứng độc lập. Khi gộp nhiều phần thành một tệp duy nhất trên UI/client,
 * bắt buộc phải bỏ BOM UTF-8 và dòng tiêu đề của các phần từ phần thứ 2 trở đi trước khi nối.
 */
function buildSplitCsvFile<T>(
  file: ExportFileName,
  headers: readonly string[],
  rows: T[],
  mapRowToCells: (row: T) => string[]
): ExportFileEntry {
  const totalParts = Math.max(1, Math.ceil(rows.length / EXPORT_ROWS_PER_PART));
  const headerLine = headers.map(escapeCsvCell).join(",");

  const filenames: string[] = [];
  const bytesPerPart: number[] = [];
  const partContents: string[] = [];

  for (let partIndex = 0; partIndex < totalParts; partIndex++) {
    const start = partIndex * EXPORT_ROWS_PER_PART;
    const end = start + EXPORT_ROWS_PER_PART;
    const slice = rows.slice(start, end);

    const lines = [
      headerLine,
      ...slice.map((row) => mapRowToCells(row).map(escapeCsvCell).join(",")),
    ];
    const content = `${UTF8_BOM}${lines.join("\r\n")}\r\n`;

    const filename =
      totalParts === 1
        ? `${file}.csv`
        : `${file}_part${partIndex + 1}of${totalParts}.csv`;

    filenames.push(filename);
    bytesPerPart.push(Buffer.byteLength(content, "utf8"));
    partContents.push(content);
  }

  return {
    file,
    rows: rows.length,
    parts: totalParts,
    filenames,
    bytesPerPart,
    partContents,
  };
}

/**
 * Build split CSV exports for clean, quarantine, and duplicates only if Gate 2 passes.
 * Row ordering strictly follows prepare()/enrich() output order.
 */
export function buildCsvExports(
  prep: PrepareResult,
  enriched: EnrichResult,
  gate2Result: Gate2Result
): ExportBundleResult {
  if (!gate2Result.ok) {
    return {
      ok: false,
      gate2: gate2Result,
    };
  }

  const cleanEntry = buildSplitCsvFile<EnrichedRow>(
    "clean",
    CLEAN_EXPORT_HEADERS,
    enriched.rows,
    (row) => [
      row.record_id,
      row.record_date,
      row.branch_id,
      row.product_id,
      row.dealer_id,
      row.channel,
      String(row.quantity),
      row.unit_price,
      row.unit_cost,
      row.discount_rate,
      row.status,
      String(row.leadDays),
      String(row.revenue),
      String(row.grossProfit),
      row.region,
      row.category,
      row.segment,
      String(row.event_count),
      formatEventScoreMean(row.event_score_mean),
      row.sourceFile,
      String(row.sourceRow),
    ]
  );

  const quarantineEntry = buildSplitCsvFile<QuarantineRow>(
    "quarantine",
    QUARANTINE_EXPORT_HEADERS,
    prep.quarantine,
    (row) => [
      row.sourceFile,
      String(row.sourceRow),
      row.record_id,
      row.reasons.join("|"),
    ]
  );

  const duplicatesEntry = buildSplitCsvFile<DuplicateRow>(
    "duplicates",
    DUPLICATES_EXPORT_HEADERS,
    prep.duplicates,
    (row) => [row.sourceFile, String(row.sourceRow), row.record_id, row.reason]
  );

  const files: ExportFileEntry[] = [
    cleanEntry,
    quarantineEntry,
    duplicatesEntry,
  ];
  const manifest: ExportManifestItem[] = files.map(
    ({ file, rows, parts, filenames, bytesPerPart }) => ({
      file,
      rows,
      parts,
      filenames,
      bytesPerPart,
    })
  );

  return {
    ok: true,
    files,
    manifest,
  };
}
