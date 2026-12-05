import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import {
  MAX_UPLOAD_BYTES as AGENT_MAX_UPLOAD_BYTES,
  UPLOAD_FILENAME_REGEX as AGENT_UPLOAD_FILENAME_REGEX,
} from "../lib/agent";
import { parseCsv } from "../lib/csv";
import { buildCsvExports } from "../lib/export";
import { runPipeline } from "../lib/pipeline";
import { buildQualityReport } from "../lib/quality";
import {
  buildRequestBody,
  MAX_UPLOAD_BYTES,
  mergeCsvParts,
  safeFetchJson,
  UTF8_BOM,
  validateUploadFiles,
} from "../lib/ui";
import {
  MAX_UPLOAD_BYTES as LIMITS_MAX_UPLOAD_BYTES,
  UPLOAD_FILENAME_REGEX as LIMITS_UPLOAD_FILENAME_REGEX,
} from "../lib/ui/limits";

async function withMockFetch(
  mockFn: typeof fetch,
  run: () => Promise<void>
): Promise<void> {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = mockFn;
  try {
    await run();
  } finally {
    globalThis.fetch = originalFetch;
  }
}

test("1. validateUploadFiles rejects empty selection (0 files)", () => {
  const res = validateUploadFiles([]);
  assert.equal(res.ok, false);
  if (res.ok) return;
  assert.ok(res.message.includes("1"));
  assert.ok(res.message.includes("3"));
});

test("2. validateUploadFiles rejects invalid file names (extension, spaces, Unicode, >80 chars)", () => {
  const badNames = [
    "data.xlsx",
    "source A.csv",
    "báo_cáo.csv",
    `${"a".repeat(81)}.csv`,
    ".csv",
  ];

  for (const name of badNames) {
    const res = validateUploadFiles([{ name, size: 20, text: "a,b\n1,2\n" }]);
    assert.equal(res.ok, false, `Expected failure for filename: ${name}`);
    if (res.ok) continue;
    assert.ok(
      res.message.includes(name),
      `Expected message to mention "${name}", got: ${res.message}`
    );
    assert.ok(res.message.includes(".csv"));
  }
});

test("3. validateUploadFiles rejects more than 3 files", () => {
  const fourFiles = [
    { name: "f1.csv", size: 10, text: "a,b\n1,2\n" },
    { name: "f2.csv", size: 10, text: "a,b\n3,4\n" },
    { name: "f3.csv", size: 10, text: "a,b\n5,6\n" },
    { name: "f4.csv", size: 10, text: "a,b\n7,8\n" },
  ];
  const res = validateUploadFiles(fourFiles);
  assert.equal(res.ok, false);
  if (res.ok) return;
  assert.ok(res.message.includes("4"));
  assert.ok(res.message.includes("3"));
  assert.ok(res.message.includes("f4.csv"));
});

test("4. validateUploadFiles rejects duplicate file names (case-insensitive)", () => {
  const res = validateUploadFiles([
    { name: "source_A.csv", size: 10, text: "a,b\n1,2\n" },
    { name: "SOURCE_a.csv", size: 10, text: "a,b\n3,4\n" },
  ]);
  assert.equal(res.ok, false);
  if (res.ok) return;
  assert.ok(res.message.includes("SOURCE_a.csv"));
  assert.ok(res.message.toLowerCase().includes("trùng"));
});

test("5. validateUploadFiles rejects empty files (empty string, whitespace only, BOM only)", () => {
  for (const text of ["", "   \r\n  ", "\uFEFF", "\uFEFF  \n"]) {
    const res = validateUploadFiles([
      { name: "empty_test.csv", size: text.length, text },
    ]);
    assert.equal(res.ok, false);
    if (res.ok) continue;
    assert.ok(res.message.includes("empty_test.csv"));
    assert.ok(res.message.toLowerCase().includes("rỗng"));
  }
});

test("6. validateUploadFiles rejects total text exceeding MAX_UPLOAD_BYTES and accepts exact boundary", () => {
  const overText = "x".repeat(MAX_UPLOAD_BYTES + 1);
  const overRes = validateUploadFiles([
    { name: "too_big.csv", size: overText.length, text: overText },
  ]);
  assert.equal(overRes.ok, false);
  if (!overRes.ok) {
    assert.ok(overRes.message.includes("too_big.csv"));
    assert.ok(overRes.message.includes(String(MAX_UPLOAD_BYTES)));
  }

  const exactText = "x".repeat(MAX_UPLOAD_BYTES);
  const exactRes = validateUploadFiles([
    { name: "exact_ok.csv", size: exactText.length, text: exactText },
  ]);
  assert.deepEqual(exactRes, { ok: true });
});

test("7. validateUploadFiles rejects payload when JSON.stringify(body) >= 4,500,000 bytes even if text <= MAX_UPLOAD_BYTES", () => {
  // Each '"' expands to '\"' inside JSON, doubling byte count while text stays under MAX_UPLOAD_BYTES.
  const quoteHeavyText = '"'.repeat(2_300_000);
  const textBytes = new TextEncoder().encode(quoteHeavyText).length;
  assert.ok(textBytes <= MAX_UPLOAD_BYTES);

  const body = buildRequestBody("upload", [
    { name: "quotes.csv", size: textBytes, text: quoteHeavyText },
  ]);
  const jsonBytes = new TextEncoder().encode(JSON.stringify(body)).length;
  assert.ok(jsonBytes >= 4_500_000);

  const res = validateUploadFiles([
    { name: "quotes.csv", size: textBytes, text: quoteHeavyText },
  ]);
  assert.equal(res.ok, false);
  if (res.ok) return;
  assert.ok(res.message.includes("quotes.csv"));
  assert.ok(res.message.includes("4500000"));
});

test("8. validateUploadFiles accepts real data_de03 source_A.csv + source_B.csv", () => {
  const dataDir = path.join(process.cwd(), "data_de03");
  const textA = fs.readFileSync(path.join(dataDir, "source_A.csv"), "utf8");
  const textB = fs.readFileSync(path.join(dataDir, "source_B.csv"), "utf8");
  const encoder = new TextEncoder();

  const res = validateUploadFiles([
    {
      name: "source_A.csv",
      size: encoder.encode(textA).length,
      text: textA,
    },
    {
      name: "source_B.csv",
      size: encoder.encode(textB).length,
      text: textB,
    },
  ]);
  assert.deepEqual(res, { ok: true });
});

test("9. buildRequestBody builds exact contracts for builtin and upload across routes", () => {
  assert.deepEqual(
    buildRequestBody("builtin", [
      { name: "ignored.csv", size: 5, text: "a,b\n1" },
    ]),
    { source: "builtin" }
  );

  assert.deepEqual(
    buildRequestBody("upload", [
      { name: "source_A.csv", size: 10, text: "a,b\n1,2\n" },
    ]),
    {
      source: "upload",
      files: [{ fileName: "source_A.csv", text: "a,b\n1,2\n" }],
    }
  );

  assert.deepEqual(
    buildRequestBody(
      "upload",
      [{ name: "source_A.csv", size: 10, text: "a,b\n1,2\n" }],
      { useAi: true, download: false }
    ),
    {
      source: "upload",
      files: [{ fileName: "source_A.csv", text: "a,b\n1,2\n" }],
      useAi: true,
      download: false,
    }
  );

  assert.deepEqual(
    buildRequestBody("builtin", undefined, { file: "clean", part: 2 }),
    { source: "builtin", file: "clean", part: 2 }
  );
});

test("10. mergeCsvParts strips BOM from every part and adds back exactly one BOM at start", () => {
  const merged = mergeCsvParts([
    `${UTF8_BOM}col1,col2\r\na,1\r\n`,
    `${UTF8_BOM}col1,col2\r\nb,2\r\n`,
    `${UTF8_BOM}${UTF8_BOM}col1,col2\r\nc,3\r\n`,
  ]);

  assert.equal(merged.startsWith(UTF8_BOM), true);
  assert.equal(merged.slice(1).includes(UTF8_BOM), false);
  assert.equal(merged, `${UTF8_BOM}col1,col2\r\na,1\r\nb,2\r\nc,3\r\n`);
});

test("11. mergeCsvParts keeps header once only when subsequent parts match first header", () => {
  const withRepeatedHeaders = mergeCsvParts([
    `${UTF8_BOM}id,val\n1,A\n`,
    `${UTF8_BOM}id,val\n2,B\n`,
    `${UTF8_BOM}id,val\n`,
    `${UTF8_BOM}id,val\n3,C\n`,
  ]);
  assert.equal(withRepeatedHeaders, `${UTF8_BOM}id,val\n1,A\n2,B\n3,C\n`);

  // If a subsequent part has no repeated header, its first line is a data row and must not be dropped.
  const withoutRepeatedHeader = mergeCsvParts([
    `${UTF8_BOM}id,val\n1,A\n`,
    `${UTF8_BOM}2,B\n`,
  ]);
  assert.equal(withoutRepeatedHeader, `${UTF8_BOM}id,val\n1,A\n2,B\n`);
});

test("12. mergeCsvParts preserves line endings and keeps exact data row count (no lost or duplicate rows)", async () => {
  // Case A: Parts missing trailing newline do not fuse adjacent rows
  const noTrailingEol = mergeCsvParts([
    `${UTF8_BOM}id,val\r\n1,A`,
    `${UTF8_BOM}id,val\r\n2,B`,
    `${UTF8_BOM}id,val\r\n3,C`,
  ]);
  assert.equal(noTrailingEol, `${UTF8_BOM}id,val\r\n1,A\r\n2,B\r\n3,C`);
  assert.equal(parseCsv(noTrailingEol).rows.length, 3);

  // Case B: Real De_03 multi-part exports match exact row counts from buildCsvExports
  const pipeline = await runPipeline();
  assert.equal(pipeline.ok, true);
  if (!pipeline.ok) return;

  const quality = buildQualityReport(
    pipeline.rawTexts.sources,
    pipeline.prep,
    pipeline.enriched,
    pipeline.durationMs
  );
  const exp = buildCsvExports(pipeline.prep, pipeline.enriched, quality.gate2);
  assert.equal(exp.ok, true);
  if (!exp.ok) return;

  for (const entry of exp.files) {
    const expectedDataRows = entry.partContents.reduce(
      (sum, part) => sum + parseCsv(part).rows.length,
      0
    );
    assert.equal(expectedDataRows, entry.rows);

    const merged = mergeCsvParts(entry.partContents);
    assert.equal(merged.startsWith(UTF8_BOM), true);
    assert.equal(merged.slice(1).includes(UTF8_BOM), false);

    const parsed = parseCsv(merged);
    assert.equal(parsed.rows.length, entry.rows);
  }
});

test("13. safeFetchJson returns { ok: true, data } on JSON 200 and sends POST JSON", async () => {
  let capturedMethod = "";
  let capturedContentType = "";
  let capturedBody = "";

  await withMockFetch(
    async (_input, init) => {
      capturedMethod = init?.method ?? "";
      const headers = new Headers(init?.headers);
      capturedContentType = headers.get("content-type") ?? "";
      capturedBody = String(init?.body ?? "");
      return new Response(JSON.stringify({ status: "completed", count: 42 }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    },
    async () => {
      const res = await safeFetchJson<{ status: string; count: number }>(
        "/api/agent/run",
        { source: "builtin" }
      );
      assert.deepEqual(res, {
        ok: true,
        data: { status: "completed", count: 42 },
      });
      assert.equal(capturedMethod, "POST");
      assert.equal(capturedContentType, "application/json");
      assert.equal(capturedBody, JSON.stringify({ source: "builtin" }));
    }
  );
});

test("14. safeFetchJson handles non-JSON HTML responses (413, 504, 500, 200)", async () => {
  // 413 HTML (Vercel request too large)
  await withMockFetch(
    async () =>
      new Response("<html><body>413 Request Entity Too Large</body></html>", {
        status: 413,
        headers: { "Content-Type": "text/html" },
      }),
    async () => {
      const res = await safeFetchJson("/api/agent/run", { source: "upload" });
      assert.equal(res.ok, false);
      if (res.ok) return;
      assert.ok(res.error.message.includes("File quá lớn"));
    }
  );

  // 504 HTML (Vercel gateway timeout)
  await withMockFetch(
    async () =>
      new Response("<html><body>504 Gateway Time-out</body></html>", {
        status: 504,
        headers: { "Content-Type": "text/html" },
      }),
    async () => {
      const res = await safeFetchJson("/api/insights/ai", { source: "builtin" });
      assert.equal(res.ok, false);
      if (res.ok) return;
      assert.ok(
        res.error.message.includes("Máy chủ xử lý quá lâu, thử lại hoặc tắt AI")
      );
    }
  );

  // 500 HTML
  await withMockFetch(
    async () =>
      new Response("<html><body>Internal Server Error</body></html>", {
        status: 500,
        headers: { "Content-Type": "text/html" },
      }),
    async () => {
      const res = await safeFetchJson("/api/insights", { source: "builtin" });
      assert.equal(res.ok, false);
      if (res.ok) return;
      assert.equal(res.error.code, "HTTP_500");
      assert.equal(res.error.message.includes("<html>"), false);
    }
  );

  // 200 HTML (unexpected non-JSON)
  await withMockFetch(
    async () =>
      new Response("<!doctype html><html><body>OK</body></html>", {
        status: 200,
        headers: { "Content-Type": "text/html" },
      }),
    async () => {
      const res = await safeFetchJson("/api/agent/run", { source: "builtin" });
      assert.equal(res.ok, false);
      if (res.ok) return;
      assert.equal(res.error.code, "INVALID_JSON_RESPONSE");
    }
  );
});

test("15. safeFetchJson handles timeout via AbortController", async () => {
  let aborted = false;

  await withMockFetch(
    (_input, init) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => {
          aborted = true;
          const err = new Error("Aborted");
          err.name = "AbortError";
          reject(err);
        });
      }),
    async () => {
      const res = await safeFetchJson(
        "/api/insights/ai",
        { source: "builtin" },
        25
      );
      assert.equal(aborted, true);
      assert.equal(res.ok, false);
      if (res.ok) return;
      assert.equal(res.error.code, "TIMEOUT");
      assert.ok(
        res.error.message.includes("Máy chủ xử lý quá lâu, thử lại hoặc tắt AI")
      );
    }
  );
});

test("16. safeFetchJson handles network errors cleanly", async () => {
  await withMockFetch(
    async () => {
      throw new TypeError("fetch failed");
    },
    async () => {
      const res = await safeFetchJson("/api/agent/run", { source: "builtin" });
      assert.equal(res.ok, false);
      if (res.ok) return;
      assert.equal(res.error.code, "NETWORK_ERROR");
      assert.ok(res.error.message.toLowerCase().includes("mạng"));
    }
  );
});

test("17. safeFetchJson maps AI_* codes to distinct Vietnamese messages suggesting rule-based fallback", async () => {
  const aiCodes = [
    "AI_AUTH_FAILED",
    "AI_MODEL_NOT_FOUND",
    "AI_RATE_LIMITED",
    "AI_TIMEOUT",
    "AI_VALIDATION_FAILED",
  ];
  const seenMessages = new Set<string>();

  for (const code of aiCodes) {
    await withMockFetch(
      async () =>
        new Response(JSON.stringify({ error: `${code}: chi tiết lỗi` }), {
          status: 422,
          headers: { "Content-Type": "application/json" },
        }),
      async () => {
        const res = await safeFetchJson("/api/insights/ai", { source: "builtin" });
        assert.equal(res.ok, false);
        if (res.ok) return;
        assert.equal(res.error.code, code);
        assert.ok(res.error.message.includes("rule-based"));
        seenMessages.add(res.error.message);
      }
    );
  }

  assert.equal(seenMessages.size, aiCodes.length);
});

test("18. safeFetchJson extracts AGENT_STOPPED / 422 domain error cleanly", async () => {
  await withMockFetch(
    async () =>
      new Response(
        JSON.stringify({
          error: "AGENT_STOPPED",
          agent: {
            stoppedAt: {
              step: "skill_data_preparation",
              code: "GATE1_FAILED",
              message: "Gate 1 không đạt cấu trúc tệp.",
            },
          },
        }),
        {
          status: 422,
          headers: { "Content-Type": "application/json" },
        }
      ),
    async () => {
      const res = await safeFetchJson("/api/insights", { source: "upload", files: [] });
      assert.equal(res.ok, false);
      if (res.ok) return;
      assert.equal(res.error.code, "GATE1_FAILED");
      assert.equal(res.error.message, "Gate 1 không đạt cấu trúc tệp.");
    }
  );
});

test("19. lib/ui/limits.ts matches lib/agent.ts MAX_UPLOAD_BYTES and UPLOAD_FILENAME_REGEX exactly", () => {
  assert.equal(LIMITS_MAX_UPLOAD_BYTES, AGENT_MAX_UPLOAD_BYTES);
  assert.equal(
    LIMITS_UPLOAD_FILENAME_REGEX.source,
    AGENT_UPLOAD_FILENAME_REGEX.source
  );
  assert.equal(
    LIMITS_UPLOAD_FILENAME_REGEX.flags,
    AGENT_UPLOAD_FILENAME_REGEX.flags
  );
});
