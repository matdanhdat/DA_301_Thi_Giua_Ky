export type GeminiErrorCode =
  | "AI_AUTH_FAILED"
  | "AI_MODEL_NOT_FOUND"
  | "AI_BAD_REQUEST"
  | "AI_RATE_LIMITED"
  | "AI_SERVER_ERROR"
  | "AI_TIMEOUT"
  | "AI_NETWORK"
  | "AI_EMPTY_OR_BLOCKED"
  | "AI_BAD_RESPONSE";

export interface CallGeminiParams {
  prompt: string;
  systemInstruction: string;
  apiKey: string;
  model: string;
  timeoutMs?: number;
}

export type CallGeminiResult =
  | { ok: true; text: string }
  | {
      ok: false;
      errorCode: GeminiErrorCode;
      message: string;
      httpStatus?: number;
      retryable: boolean;
    };

const DEFAULT_GEMINI_BASE = "https://generativelanguage.googleapis.com/v1beta";
export const DEFAULT_GEMINI_TIMEOUT_MS = 20_000;
const MIN_TIMEOUT_MS = 3_000;
const MAX_TIMEOUT_MS = 25_000;

/**
 * Mask every occurrence of apiKey inside text so secrets never leak into logs,
 * error responses, or JSON payloads.
 */
export function sanitizeSecret(text: string, apiKey?: string | null): string {
  if (!apiKey) {
    return text;
  }
  return text.split(apiKey).join("***");
}

/**
 * Resolve Gemini timeout in ms from process.env.GEMINI_TIMEOUT_MS (accepted only
 * within 3000..25000, defaulting to 20000).
 */
export function resolveGeminiTimeoutMs(
  env: Record<string, string | undefined> = process.env
): number {
  const raw = env.GEMINI_TIMEOUT_MS?.trim();
  if (!raw) {
    return DEFAULT_GEMINI_TIMEOUT_MS;
  }
  const n = Number(raw);
  if (!Number.isFinite(n) || n < MIN_TIMEOUT_MS || n > MAX_TIMEOUT_MS) {
    return DEFAULT_GEMINI_TIMEOUT_MS;
  }
  return Math.trunc(n);
}

interface GeminiResponseShape {
  promptFeedback?: {
    blockReason?: string;
  };
  candidates?: {
    finishReason?: string;
    content?: {
      parts?: { text?: unknown }[];
    };
  }[];
}

/**
 * Call the Google Gemini generateContent REST API using globalThis.fetch with
 * header authentication (never query string key), AbortController timeout,
 * error classification, and automatic secret sanitization.
 */
export async function callGemini(
  params: CallGeminiParams
): Promise<CallGeminiResult> {
  const { prompt, systemInstruction, apiKey, model } = params;
  const timeoutMs =
    typeof params.timeoutMs === "number" &&
    Number.isFinite(params.timeoutMs) &&
    params.timeoutMs > 0
      ? params.timeoutMs
      : resolveGeminiTimeoutMs();

  const base = (
    process.env.GEMINI_API_BASE?.trim() || DEFAULT_GEMINI_BASE
  ).replace(/\/+$/, "");
  const url = `${base}/models/${encodeURIComponent(model)}:generateContent`;

  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  const fetchFn = globalThis.fetch;

  let res: Response;
  try {
    res = await fetchFn(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": apiKey,
      },
      body: JSON.stringify({
        systemInstruction: {
          parts: [{ text: systemInstruction }],
        },
        contents: [
          {
            role: "user",
            parts: [{ text: prompt }],
          },
        ],
        generationConfig: {
          temperature: 0.2,
          maxOutputTokens: 4096,
          responseMimeType: "application/json",
        },
      }),
      signal: controller.signal,
    });
  } catch (err) {
    clearTimeout(timer);
    const isTimeout =
      timedOut || (err instanceof Error && err.name === "AbortError");
    const rawMsg =
      err instanceof Error ? err.message : String(err ?? "fetch error");
    return {
      ok: false,
      errorCode: isTimeout ? "AI_TIMEOUT" : "AI_NETWORK",
      message: sanitizeSecret(rawMsg, apiKey),
      retryable: true,
    };
  } finally {
    clearTimeout(timer);
  }

  if (!res.ok) {
    let rawBody = "";
    try {
      rawBody = await res.text();
    } catch {
      rawBody = "";
    }
    const cleanMsg = sanitizeSecret(
      rawBody || `HTTP ${res.status}`,
      apiKey
    );

    if (res.status === 401 || res.status === 403) {
      return {
        ok: false,
        errorCode: "AI_AUTH_FAILED",
        httpStatus: res.status,
        retryable: false,
        message: cleanMsg,
      };
    }
    if (res.status === 404) {
      return {
        ok: false,
        errorCode: "AI_MODEL_NOT_FOUND",
        httpStatus: 404,
        retryable: false,
        message: cleanMsg,
      };
    }
    if (res.status === 400) {
      return {
        ok: false,
        errorCode: "AI_BAD_REQUEST",
        httpStatus: 400,
        retryable: false,
        message: cleanMsg,
      };
    }
    if (res.status === 429) {
      return {
        ok: false,
        errorCode: "AI_RATE_LIMITED",
        httpStatus: 429,
        retryable: true,
        message: cleanMsg,
      };
    }
    if (res.status >= 500) {
      return {
        ok: false,
        errorCode: "AI_SERVER_ERROR",
        httpStatus: res.status,
        retryable: true,
        message: cleanMsg,
      };
    }
    return {
      ok: false,
      errorCode: "AI_BAD_REQUEST",
      httpStatus: res.status,
      retryable: false,
      message: cleanMsg,
    };
  }

  let parsedBody: GeminiResponseShape;
  try {
    parsedBody = (await res.json()) as GeminiResponseShape;
  } catch (err) {
    const rawMsg =
      err instanceof Error ? err.message : "Invalid response JSON";
    return {
      ok: false,
      errorCode: "AI_BAD_RESPONSE",
      httpStatus: res.status,
      retryable: false,
      message: sanitizeSecret(rawMsg, apiKey),
    };
  }

  if (!parsedBody || typeof parsedBody !== "object") {
    return {
      ok: false,
      errorCode: "AI_BAD_RESPONSE",
      httpStatus: res.status,
      retryable: false,
      message: "Phản hồi Gemini không phải JSON object hợp lệ.",
    };
  }

  if (parsedBody.promptFeedback?.blockReason) {
    return {
      ok: false,
      errorCode: "AI_EMPTY_OR_BLOCKED",
      httpStatus: res.status,
      retryable: false,
      message: sanitizeSecret(
        `Phản hồi bị chặn bởi promptFeedback (${parsedBody.promptFeedback.blockReason}).`,
        apiKey
      ),
    };
  }

  const candidate = Array.isArray(parsedBody.candidates)
    ? parsedBody.candidates[0]
    : undefined;

  if (!candidate) {
    return {
      ok: false,
      errorCode: "AI_EMPTY_OR_BLOCKED",
      httpStatus: res.status,
      retryable: false,
      message: "Gemini không trả về candidate nào.",
    };
  }

  if (
    candidate.finishReason === "SAFETY" ||
    candidate.finishReason === "MAX_TOKENS"
  ) {
    return {
      ok: false,
      errorCode: "AI_EMPTY_OR_BLOCKED",
      httpStatus: res.status,
      retryable: false,
      message: `Gemini dừng phản hồi với lý do ${candidate.finishReason}.`,
    };
  }

  const parts = candidate.content?.parts;
  const texts = Array.isArray(parts)
    ? parts
        .map((p) => (typeof p?.text === "string" ? p.text : ""))
        .filter((t) => t.length > 0)
    : [];
  const joined = texts.join("");

  if (joined.trim().length === 0) {
    return {
      ok: false,
      errorCode: "AI_EMPTY_OR_BLOCKED",
      httpStatus: res.status,
      retryable: false,
      message: "Gemini không trả về phần văn bản nào.",
    };
  }

  return {
    ok: true,
    text: joined,
  };
}
