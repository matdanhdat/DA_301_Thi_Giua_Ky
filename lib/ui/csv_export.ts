import { mergeCsvParts } from "./csv_merge";
import { safeFetchGetJson, safeFetchText } from "./fetch_text";
import {
  buildRequestBody,
  type DataSourceMode,
  type ExportFileType,
  type UploadFileInput,
} from "./request";

export interface ExportManifestItem {
  file: ExportFileType;
  rows: number;
  parts: number;
  filenames: string[];
  bytesPerPart: number[];
}

export interface ExportManifestResponse {
  files: ExportManifestItem[];
  durationMs: number;
}

export interface CsvExportSuccess {
  ok: true;
  file: ExportFileType;
  filename: string;
  csvText: string;
  dataRows: number;
  expectedRows: number;
  partsFetched: number;
}

export interface CsvExportFailure {
  ok: false;
  aborted: boolean;
  message: string;
}

export type CsvExportOutcome = CsvExportSuccess | CsvExportFailure;

/**
 * Count logical CSV data rows (excluding the header row and completely blank lines)
 * while respecting double-quoted cells containing embedded newlines or escaped quotes.
 */
export function countCsvDataRows(csvText: string): number {
  const cleanText = csvText.startsWith("\uFEFF") ? csvText.slice(1) : csvText;
  if (cleanText.length === 0) {
    return 0;
  }

  let recordCount = 0;
  let inQuotes = false;
  let fieldStarted = false;
  let currentFieldEmpty = true;
  let colIndex = 0;
  let firstCellQuoted = false;
  let firstCellNonSpace = false;

  const commitRow = () => {
    const isBlankLine =
      colIndex === 0 && !firstCellQuoted && !firstCellNonSpace;
    if (!isBlankLine) {
      recordCount++;
    }
    colIndex = 0;
    fieldStarted = false;
    currentFieldEmpty = true;
    firstCellQuoted = false;
    firstCellNonSpace = false;
  };

  for (let i = 0; i < cleanText.length; i++) {
    const ch = cleanText[i];

    if (inQuotes) {
      if (ch === '"') {
        if (i + 1 < cleanText.length && cleanText[i + 1] === '"') {
          i++;
        } else {
          inQuotes = false;
        }
      }
      continue;
    }

    if (!fieldStarted && currentFieldEmpty && ch === '"') {
      inQuotes = true;
      fieldStarted = true;
      if (colIndex === 0) {
        firstCellQuoted = true;
      }
      continue;
    }

    if (ch === ",") {
      colIndex++;
      fieldStarted = false;
      currentFieldEmpty = true;
      continue;
    }

    if (ch === "\r" || ch === "\n") {
      if (ch === "\r" && i + 1 < cleanText.length && cleanText[i + 1] === "\n") {
        i++;
      }
      commitRow();
      continue;
    }

    fieldStarted = true;
    currentFieldEmpty = false;
    if (colIndex === 0 && ch !== " " && ch !== "\t") {
      firstCellNonSpace = true;
    }
  }

  if (colIndex > 0 || firstCellQuoted || !currentFieldEmpty) {
    commitRow();
  }

  return Math.max(0, recordCount - 1);
}

export interface ExportCsvSequentialParams {
  source: DataSourceMode;
  files: readonly UploadFileInput[];
  targetFile: ExportFileType;
  signal: AbortSignal;
  estimatedTotalRows?: number | null;
  onProgress: (message: string) => void;
}

const ROWS_PER_PART = 15_000;

/**
 * Sequentially fetch every CSV part for `targetFile` without parallel bursts:
 * - Builtin: GET /api/export (manifest) -> GET /api/export?file=...&part=1..N
 * - Upload: POST /api/agent/export with part=1,2,3... until INVALID_PART_RANGE
 * Stops immediately on any error or abort without emitting an incomplete CSV,
 * merges via mergeCsvParts, and verifies merged data row count before returning.
 */
export async function exportCsvSequential({
  source,
  files,
  targetFile,
  signal,
  estimatedTotalRows,
  onProgress,
}: ExportCsvSequentialParams): Promise<CsvExportOutcome> {
  if (source === "builtin") {
    onProgress(`Đang kiểm tra danh sách phân phần cho ${targetFile}.csv…`);
    const manifestRes = await safeFetchGetJson<ExportManifestResponse>(
      "/api/export",
      { signal }
    );

    if (!manifestRes.ok) {
      return {
        ok: false,
        aborted: manifestRes.error.code === "ABORTED",
        message:
          manifestRes.error.code === "ABORTED"
            ? `Đã hủy xuất tệp ${targetFile}.csv.`
            : `Lỗi lấy manifest xuất ${targetFile}.csv: ${manifestRes.error.message}`,
      };
    }

    const meta = manifestRes.data.files.find((f) => f.file === targetFile);
    if (!meta || meta.parts < 1) {
      return {
        ok: false,
        aborted: false,
        message: `Không tìm thấy thông tin phân phần cho tệp ${targetFile}.csv từ máy chủ.`,
      };
    }

    const parts: string[] = [];
    for (let part = 1; part <= meta.parts; part++) {
      if (signal.aborted) {
        return {
          ok: false,
          aborted: true,
          message: `Đã hủy xuất ${targetFile} tại part ${part}/${meta.parts}.`,
        };
      }

      onProgress(`Đang xuất ${targetFile} part ${part}/${meta.parts}…`);
      const partRes = await safeFetchText(
        `/api/export?file=${encodeURIComponent(targetFile)}&part=${part}`,
        undefined,
        { method: "GET", signal }
      );

      if (!partRes.ok) {
        return {
          ok: false,
          aborted: partRes.error.code === "ABORTED",
          message:
            partRes.error.code === "ABORTED"
              ? `Đã hủy xuất ${targetFile} tại part ${part}/${meta.parts}.`
              : `Lỗi khi xuất ${targetFile} part ${part}/${meta.parts}: ${partRes.error.message}`,
        };
      }

      parts.push(partRes.data);
    }

    const merged = mergeCsvParts(parts);
    const dataRows = countCsvDataRows(merged);
    if (dataRows !== meta.rows) {
      return {
        ok: false,
        aborted: false,
        message: `Số dòng sau khi ghép ${targetFile}.csv (${dataRows}) không khớp manifest (${meta.rows}). Đã hủy tạo tệp tải xuống.`,
      };
    }

    return {
      ok: true,
      file: targetFile,
      filename: `${targetFile}.csv`,
      csvText: merged,
      dataRows,
      expectedRows: meta.rows,
      partsFetched: parts.length,
    };
  }

  // Upload mode: sequential POST /api/agent/export with part=1,2,3... until INVALID_PART_RANGE
  const estimatedParts =
    typeof estimatedTotalRows === "number" &&
    Number.isFinite(estimatedTotalRows) &&
    estimatedTotalRows >= 0
      ? Math.max(1, Math.ceil(estimatedTotalRows / ROWS_PER_PART))
      : null;

  const parts: string[] = [];
  let sumPartRows = 0;
  let part = 1;

  while (true) {
    if (signal.aborted) {
      return {
        ok: false,
        aborted: true,
        message: `Đã hủy xuất ${targetFile} tại part ${part}.`,
      };
    }

    const totalHint = estimatedParts ? `/${estimatedParts}` : "";
    onProgress(`Đang xuất ${targetFile} part ${part}${totalHint}…`);

    const partRes = await safeFetchText(
      "/api/agent/export",
      buildRequestBody("upload", files, { file: targetFile, part }),
      { method: "POST", signal }
    );

    if (!partRes.ok) {
      if (partRes.error.code === "ABORTED") {
        return {
          ok: false,
          aborted: true,
          message: `Đã hủy xuất ${targetFile} tại part ${part}.`,
        };
      }
      if (partRes.error.code === "INVALID_PART_RANGE" && part > 1) {
        break;
      }
      return {
        ok: false,
        aborted: false,
        message: `Lỗi khi xuất ${targetFile} part ${part}: ${partRes.error.message}`,
      };
    }

    sumPartRows += countCsvDataRows(partRes.data);
    parts.push(partRes.data);
    part += 1;
  }

  const merged = mergeCsvParts(parts);
  const dataRows = countCsvDataRows(merged);
  if (dataRows !== sumPartRows) {
    return {
      ok: false,
      aborted: false,
      message: `Số dòng sau khi ghép ${targetFile}.csv (${dataRows}) không khớp tổng dòng các part (${sumPartRows}). Đã hủy tạo tệp tải xuống.`,
    };
  }

  return {
    ok: true,
    file: targetFile,
    filename: `${targetFile}.csv`,
    csvText: merged,
    dataRows,
    expectedRows: sumPartRows,
    partsFetched: parts.length,
  };
}

/**
 * Trigger a browser file download via Blob + temporary <a download>.
 */
export function triggerBrowserDownload(
  content: string,
  filename: string,
  mimeType: string
): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
