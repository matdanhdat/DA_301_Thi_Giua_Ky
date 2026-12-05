import { DEFAULT_FETCH_TIMEOUT_MS, type SafeFetchError, type SafeFetchResult } from "./fetch_json";

export interface SafeFetchTextOptions {
  method?: "POST" | "GET";
  signal?: AbortSignal;
  timeoutMs?: number;
}

function extractErrorCodeAndDetail(raw: unknown): {
  code: string | null;
  detail: string | null;
} {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { code: null, detail: null };
  }

  const rec = raw as Record<string, unknown>;

  if (typeof rec.errorCode === "string" && rec.errorCode.trim().length > 0) {
    const detail =
      typeof rec.error === "string"
        ? rec.error
        : typeof rec.message === "string"
          ? rec.message
          : null;
    return { code: rec.errorCode.trim(), detail };
  }

  if (typeof rec.code === "string" && rec.code.trim().length > 0) {
    const detail =
      typeof rec.message === "string"
        ? rec.message
        : typeof rec.error === "string"
          ? rec.error
          : null;
    return { code: rec.code.trim(), detail };
  }

  if (typeof rec.error === "string" && rec.error.trim().length > 0) {
    const errText = rec.error.trim();
    if (errText === "AGENT_STOPPED") {
      const agent = rec.agent as
        | { stoppedAt?: { code?: unknown; message?: unknown } }
        | undefined;
      if (
        agent &&
        agent.stoppedAt &&
        typeof agent.stoppedAt.code === "string"
      ) {
        return {
          code: agent.stoppedAt.code,
          detail:
            typeof agent.stoppedAt.message === "string"
              ? agent.stoppedAt.message
              : null,
        };
      }
      return { code: "AGENT_STOPPED", detail: null };
    }

    const colonIdx = errText.indexOf(":");
    if (colonIdx > 0) {
      const prefix = errText.slice(0, colonIdx).trim();
      if (/^[A-Z0-9_]+$/.test(prefix)) {
        return {
          code: prefix,
          detail: errText.slice(colonIdx + 1).trim() || null,
        };
      }
    }

    if (/^[A-Z0-9_]+$/.test(errText)) {
      return {
        code: errText,
        detail: typeof rec.message === "string" ? rec.message : null,
      };
    }

    return { code: null, detail: errText };
  }

  if (
    rec.status === "stopped" &&
    rec.stoppedAt &&
    typeof rec.stoppedAt === "object"
  ) {
    const stoppedAt = rec.stoppedAt as { code?: unknown; message?: unknown };
    return {
      code:
        typeof stoppedAt.code === "string" && stoppedAt.code.trim().length > 0
          ? stoppedAt.code.trim()
          : "AGENT_STOPPED",
      detail:
        typeof stoppedAt.message === "string" ? stoppedAt.message : null,
    };
  }

  return { code: null, detail: null };
}

function mapAiErrorMessage(code: string, detail: string | null): string {
  const hint =
    "Bạn có thể tắt AI để dùng bản phân tích theo luật (rule-based) với đầy đủ số liệu.";

  switch (code) {
    case "AI_AUTH_FAILED":
      return `Xác thực khóa Gemini API thất bại (${code}). ${hint}`;
    case "AI_MODEL_NOT_FOUND":
      return `Không tìm thấy mô hình Gemini đã cấu hình (${code}). ${hint}`;
    case "AI_RATE_LIMITED":
      return `Gemini API đang quá tải hoặc vượt hạn mức (${code}). Hãy thử lại sau hoặc dùng bản phân tích theo luật (rule-based).`;
    case "AI_TIMEOUT":
    case "AI_TIME_BUDGET_LOW":
    case "AI_TIME_BUDGET_EXCEEDED":
      return `AI phản hồi quá lâu hoặc vượt ngân sách thời gian (${code}). ${hint}`;
    case "AI_NETWORK":
    case "AI_SERVER_ERROR":
      return `Kết nối tới dịch vụ AI tạm thời gián đoạn (${code}). ${hint}`;
    case "AI_NOT_CONFIGURED":
      return `Máy chủ chưa cấu hình khóa hoặc mô hình Gemini (${code}). ${hint}`;
    case "AI_VALIDATION_FAILED":
    case "AI_BAD_JSON":
    case "AI_EMPTY_OR_BLOCKED":
    case "AI_BAD_RESPONSE":
    case "AI_BAD_REQUEST":
      return `Phản hồi từ AI không đạt kiểm tra hoặc không hợp lệ (${code}). ${hint}`;
    default:
      return detail
        ? `Lỗi AI (${code}): ${detail}. ${hint}`
        : `Dịch vụ AI gặp sự cố (${code}). ${hint}`;
  }
}

function mapHttpError(
  status: number,
  parsed: unknown,
  isJson: boolean
): SafeFetchError {
  const { code, detail } = isJson
    ? extractErrorCodeAndDetail(parsed)
    : { code: null, detail: null };

  if (status === 413) {
    return {
      code: code ?? "PAYLOAD_TOO_LARGE",
      message: detail
        ? `File quá lớn: ${detail}`
        : "File quá lớn vượt quá giới hạn cho phép của máy chủ. Vui lòng giảm dung lượng hoặc tách nhỏ tệp CSV rồi thử lại.",
    };
  }

  if (status === 504) {
    return {
      code: code ?? "GATEWAY_TIMEOUT",
      message: "Máy chủ xử lý quá lâu, thử lại hoặc tắt AI.",
    };
  }

  if (code && code.startsWith("AI_")) {
    return {
      code,
      message: mapAiErrorMessage(code, detail),
    };
  }

  if (isJson && (code || detail)) {
    return {
      code: code ?? `HTTP_${status}`,
      message:
        detail ?? `Yêu cầu thất bại với mã lỗi ${code} (HTTP ${status}).`,
    };
  }

  if (status === 502 || status === 503) {
    return {
      code: `HTTP_${status}`,
      message: `Máy chủ tạm thời quá tải hoặc không khả dụng (HTTP ${status}). Vui lòng thử lại sau ít phút.`,
    };
  }

  return {
    code: `HTTP_${status}`,
    message: `Máy chủ trả về lỗi HTTP ${status} (phản hồi không phải văn bản hợp lệ). Vui lòng thử lại.`,
  };
}

/**
 * Fetch raw text (HTML report, CSV part, etc.) over POST or GET with
 * AbortController timeout, optional external cancellation signal, and the same
 * Vietnamese error mapping as safeFetchJson.
 */
export async function safeFetchText(
  url: string,
  body?: unknown,
  timeoutOrOptions: number | SafeFetchTextOptions = DEFAULT_FETCH_TIMEOUT_MS
): Promise<SafeFetchResult<string>> {
  const opts: SafeFetchTextOptions =
    typeof timeoutOrOptions === "number"
      ? { timeoutMs: timeoutOrOptions }
      : (timeoutOrOptions ?? {});

  const method = opts.method ?? "POST";
  const effectiveTimeout =
    typeof opts.timeoutMs === "number" &&
    Number.isFinite(opts.timeoutMs) &&
    opts.timeoutMs > 0
      ? opts.timeoutMs
      : DEFAULT_FETCH_TIMEOUT_MS;

  let serializedBody: string | undefined;
  if (method === "POST") {
    try {
      serializedBody =
        typeof body === "string" ? body : JSON.stringify(body ?? {});
    } catch {
      return {
        ok: false,
        error: {
          code: "INVALID_REQUEST_BODY",
          message: "Dữ liệu gửi lên không thể chuyển sang JSON hợp lệ.",
        },
      };
    }
  }

  if (opts.signal?.aborted) {
    return {
      ok: false,
      error: {
        code: "ABORTED",
        message: "Đã hủy yêu cầu theo thao tác của người dùng.",
      },
    };
  }

  const controller = new AbortController();
  let timedOut = false;
  let userCancelled = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const timeoutSentinel = Symbol("safe_fetch_text_timeout");
  const cancelSentinel = Symbol("safe_fetch_text_cancel");

  let cancelCleanup: (() => void) | undefined;
  const cancelPromise = new Promise<typeof cancelSentinel>((resolve) => {
    if (!opts.signal) return;
    const onAbort = () => {
      userCancelled = true;
      controller.abort();
      resolve(cancelSentinel);
    };
    opts.signal.addEventListener("abort", onAbort, { once: true });
    cancelCleanup = () => opts.signal?.removeEventListener("abort", onAbort);
  });

  const timeoutPromise = new Promise<typeof timeoutSentinel>((resolve) => {
    timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
      resolve(timeoutSentinel);
    }, effectiveTimeout);
  });

  const racers = opts.signal
    ? [timeoutPromise, cancelPromise]
    : [timeoutPromise];

  try {
    const init: RequestInit =
      method === "POST"
        ? {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: serializedBody,
            signal: controller.signal,
          }
        : {
            method: "GET",
            cache: "no-store",
            signal: controller.signal,
          };

    const fetchOrSignal = await Promise.race([
      globalThis.fetch(url, init),
      ...racers,
    ]);

    if (fetchOrSignal === cancelSentinel || userCancelled) {
      return {
        ok: false,
        error: {
          code: "ABORTED",
          message: "Đã hủy yêu cầu theo thao tác của người dùng.",
        },
      };
    }

    if (fetchOrSignal === timeoutSentinel) {
      return {
        ok: false,
        error: {
          code: "TIMEOUT",
          message: "Máy chủ xử lý quá lâu, thử lại hoặc tắt AI.",
        },
      };
    }

    const response = fetchOrSignal;
    const textOrSignal = await Promise.race([response.text(), ...racers]);

    if (textOrSignal === cancelSentinel || userCancelled) {
      return {
        ok: false,
        error: {
          code: "ABORTED",
          message: "Đã hủy yêu cầu theo thao tác của người dùng.",
        },
      };
    }

    if (textOrSignal === timeoutSentinel) {
      return {
        ok: false,
        error: {
          code: "TIMEOUT",
          message: "Máy chủ xử lý quá lâu, thử lại hoặc tắt AI.",
        },
      };
    }

    const rawText = textOrSignal;
    if (!response.ok) {
      let parsed: unknown = null;
      let isJson = false;
      if (rawText.trim().length > 0) {
        try {
          parsed = JSON.parse(rawText);
          isJson = true;
        } catch {
          isJson = false;
        }
      }
      return {
        ok: false,
        error: mapHttpError(response.status, parsed, isJson),
      };
    }

    return {
      ok: true,
      data: rawText,
    };
  } catch (err) {
    if (userCancelled) {
      return {
        ok: false,
        error: {
          code: "ABORTED",
          message: "Đã hủy yêu cầu theo thao tác của người dùng.",
        },
      };
    }
    const isTimeout =
      timedOut || (err instanceof Error && err.name === "AbortError");
    if (isTimeout) {
      return {
        ok: false,
        error: {
          code: "TIMEOUT",
          message: "Máy chủ xử lý quá lâu, thử lại hoặc tắt AI.",
        },
      };
    }
    return {
      ok: false,
      error: {
        code: "NETWORK_ERROR",
        message:
          "Không thể kết nối tới máy chủ do lỗi mạng. Vui lòng kiểm tra kết nối và thử lại.",
      },
    };
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
    cancelCleanup?.();
  }
}

/**
 * Fetch JSON via HTTP GET (used for GET /api/export manifest and GET /api/agent/skills).
 */
export async function safeFetchGetJson<T = unknown>(
  url: string,
  options?: { signal?: AbortSignal; timeoutMs?: number }
): Promise<SafeFetchResult<T>> {
  const res = await safeFetchText(url, undefined, {
    method: "GET",
    signal: options?.signal,
    timeoutMs: options?.timeoutMs,
  });

  if (!res.ok) {
    return res;
  }

  try {
    const parsed = JSON.parse(res.data) as T;
    return { ok: true, data: parsed };
  } catch {
    return {
      ok: false,
      error: {
        code: "INVALID_JSON_RESPONSE",
        message:
          "Máy chủ phản hồi thành công nhưng nội dung không phải JSON hợp lệ.",
      },
    };
  }
}
