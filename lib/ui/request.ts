export type DataSourceMode = "builtin" | "upload";

export type ExportFileType = "clean" | "quarantine" | "duplicates";

export interface UploadFileInput {
  name: string;
  size?: number;
  text: string;
}

export interface ApiSourceFile {
  fileName: string;
  text: string;
}

export type SourceRequestBody =
  | { source: "builtin" }
  | { source: "upload"; files: ApiSourceFile[] };

export type ReportRequestOptions = {
  useAi?: boolean;
  download?: boolean;
};

export type AgentExportRequestOptions = {
  file: ExportFileType;
  part?: number;
};

/**
 * Build a POST request body matching the verified backend API contract:
 * - builtin: { source: "builtin", ...definedExtra }
 * - upload: { source: "upload", files: [{ fileName, text }], ...definedExtra }
 */
export function buildRequestBody(
  source: "builtin",
  files?: readonly UploadFileInput[]
): { source: "builtin" };
export function buildRequestBody(
  source: "upload",
  files: readonly UploadFileInput[]
): { source: "upload"; files: ApiSourceFile[] };
export function buildRequestBody<TExtra extends Record<string, unknown>>(
  source: DataSourceMode,
  files: readonly UploadFileInput[] | undefined,
  extra: TExtra
): SourceRequestBody & TExtra;
export function buildRequestBody(
  source: DataSourceMode,
  files?: readonly UploadFileInput[],
  extra?: Record<string, unknown>
): SourceRequestBody & Record<string, unknown>;
export function buildRequestBody(
  source: DataSourceMode,
  files?: readonly UploadFileInput[],
  extra?: Record<string, unknown>
): SourceRequestBody & Record<string, unknown> {
  if (source !== "builtin" && source !== "upload") {
    throw new Error(
      `INVALID_SOURCE: Nguồn dữ liệu "${String(source)}" không hợp lệ (chỉ nhận "builtin" hoặc "upload").`
    );
  }

  const base: SourceRequestBody =
    source === "builtin"
      ? { source: "builtin" }
      : {
          source: "upload",
          files: (files ?? []).map((file) => ({
            fileName: file.name,
            text: file.text,
          })),
        };

  if (!extra) {
    return base;
  }

  const merged: Record<string, unknown> = { ...base };
  for (const [key, value] of Object.entries(extra)) {
    if (key === "source" || key === "files" || value === undefined) {
      continue;
    }
    merged[key] = value;
  }
  return merged as SourceRequestBody & Record<string, unknown>;
}
