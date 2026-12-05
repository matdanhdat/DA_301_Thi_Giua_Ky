import { MAX_UPLOAD_BYTES, UPLOAD_FILENAME_REGEX } from "../agent";
import { buildRequestBody, type UploadFileInput } from "./request";

export const MAX_UPLOAD_FILES = 3;
export const MAX_JSON_BODY_BYTES = 4_500_000;

export type UiUploadValidationResult =
  | { ok: true }
  | { ok: false; message: string };

function describeFilenameFailure(name: string): string {
  if (!/\.csv$/i.test(name)) {
    return "không có phần mở rộng .csv";
  }
  const stem = name.slice(0, -4);
  if (stem.length === 0) {
    return "thiếu tên tệp trước .csv";
  }
  if (stem.length > 80) {
    return "tên tệp dài quá 80 ký tự trước .csv";
  }
  return "tên tệp chứa khoảng trắng, dấu tiếng Việt hoặc ký tự đặc biệt ngoài A-Z, 0-9, ., _, -";
}

/**
 * Validate client-selected upload files against Module 10/10B limits before
 * sending a request: 1-3 non-empty .csv files, unique valid names, total UTF-8
 * text <= MAX_UPLOAD_BYTES, and JSON.stringify(body) < 4,500,000 UTF-8 bytes.
 */
export function validateUploadFiles(
  files: readonly UploadFileInput[]
): UiUploadValidationResult {
  if (!Array.isArray(files) || files.length === 0) {
    return {
      ok: false,
      message:
        "Chưa có tệp CSV nào được chọn. Vui lòng chọn từ 1 đến 3 tệp .csv hợp lệ rồi thử lại.",
    };
  }

  if (files.length > MAX_UPLOAD_FILES) {
    const names = files
      .map((file, idx) =>
        file && typeof file.name === "string" && file.name.trim().length > 0
          ? file.name
          : `tệp #${idx + 1}`
      )
      .join(", ");
    return {
      ok: false,
      message: `Đã chọn ${files.length} tệp (${names}), vượt quá giới hạn tối đa ${MAX_UPLOAD_FILES} tệp. Vui lòng bỏ bớt để chỉ tải lên từ 1 đến ${MAX_UPLOAD_FILES} tệp .csv.`,
    };
  }

  const encoder = new TextEncoder();
  const seenNames = new Set<string>();
  let totalTextBytes = 0;

  for (let i = 0; i < files.length; i++) {
    const file = files[i];
    if (
      !file ||
      typeof file !== "object" ||
      typeof file.name !== "string" ||
      typeof file.text !== "string"
    ) {
      return {
        ok: false,
        message: `Tệp thứ ${i + 1} không đọc được tên hoặc nội dung văn bản. Vui lòng chọn lại tệp .csv hợp lệ.`,
      };
    }

    if (!UPLOAD_FILENAME_REGEX.test(file.name)) {
      const displayName = file.name.length > 0 ? file.name : `(tệp thứ ${i + 1})`;
      const reason = describeFilenameFailure(file.name);
      return {
        ok: false,
        message: `Tệp "${displayName}" có tên không hợp lệ vì ${reason}. Vui lòng đổi tên tệp chỉ gồm chữ không dấu, số, dấu chấm, gạch ngang, gạch dưới (tối đa 80 ký tự) và kết thúc bằng .csv.`,
      };
    }

    const normalizedName = file.name.toLowerCase();
    if (seenNames.has(normalizedName)) {
      return {
        ok: false,
        message: `Tệp "${file.name}" bị trùng tên trong danh sách tải lên. Mỗi tệp chỉ được tải lên một lần — vui lòng bỏ bản trùng hoặc đổi tên tệp khác.`,
      };
    }
    seenNames.add(normalizedName);

    const textWithoutBom = file.text.replace(/^\uFEFF/, "");
    if (textWithoutBom.trim().length === 0) {
      return {
        ok: false,
        message: `Tệp "${file.name}" đang rỗng (không có nội dung dữ liệu). Vui lòng chọn tệp .csv có đầy đủ dòng tiêu đề và dữ liệu.`,
      };
    }

    totalTextBytes += encoder.encode(file.text).length;
  }

  const fileList = files.map((file) => file.name).join(", ");

  if (totalTextBytes > MAX_UPLOAD_BYTES) {
    return {
      ok: false,
      message: `Tổng dung lượng nội dung các tệp (${fileList}) là ${totalTextBytes} byte, vượt quá giới hạn tối đa ${MAX_UPLOAD_BYTES} byte. Vui lòng giảm số dòng hoặc tách nhỏ tệp trước khi tải lên.`,
    };
  }

  const requestBody = buildRequestBody("upload", files);
  const jsonBodyBytes = encoder.encode(JSON.stringify(requestBody)).length;
  if (jsonBodyBytes >= MAX_JSON_BODY_BYTES) {
    return {
      ok: false,
      message: `Gói dữ liệu JSON của các tệp (${fileList}) có kích thước ${jsonBodyBytes} byte, vượt ngưỡng cho phép < ${MAX_JSON_BODY_BYTES} byte của máy chủ (do ký tự xuống dòng hoặc ngoặc kép khi mã hóa JSON). Vui lòng giảm bớt dữ liệu hoặc dùng xuống dòng LF trước khi gửi.`,
    };
  }

  return { ok: true };
}
