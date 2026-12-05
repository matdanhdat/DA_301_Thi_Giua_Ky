import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { GET as exportGet } from "../app/api/export/route";
import { POST as agentExportPost } from "../app/api/agent/export/route";
import { POST as reportPost } from "../app/api/report/route";
import { parseCsv } from "../lib/csv";
import {
  countCsvDataRows,
  exportCsvSequential,
  safeFetchGetJson,
  safeFetchText,
} from "../lib/ui";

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

test("1. safeFetchText returns raw HTML / CSV on 200 (tested against real POST /api/report)", async () => {
  await withMockFetch(
    async (input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      const req = new Request(`http://localhost${url}`, {
        method: init?.method ?? "POST",
        headers: init?.headers,
        body: init?.body as string,
      });
      return reportPost(req);
    },
    async () => {
      const res = await safeFetchText("/api/report", { source: "builtin" });
      assert.equal(res.ok, true);
      if (res.ok) {
        assert.ok(res.data.includes("<!DOCTYPE html>"));
        const svgMatches = res.data.match(/<svg[\s>]/g) ?? [];
        assert.equal(svgMatches.length, 12);
      }
    }
  );
});

test("2. safeFetchText maps 413 HTML, 504 HTML, client timeout, network error, AI_*, and AbortSignal", async () => {
  // HTTP 413 HTML
  await withMockFetch(
    async () =>
      new Response("<html><body>Request Entity Too Large</body></html>", {
        status: 413,
        headers: { "Content-Type": "text/html" },
      }),
    async () => {
      const res = await safeFetchText("/api/report", { source: "builtin" });
      assert.equal(res.ok, false);
      if (!res.ok) {
        assert.equal(res.error.code, "PAYLOAD_TOO_LARGE");
        assert.ok(res.error.message.includes("File quá lớn"));
      }
    }
  );

  // HTTP 504 HTML
  await withMockFetch(
    async () =>
      new Response("<html><body>504 Gateway Timeout</body></html>", {
        status: 504,
        headers: { "Content-Type": "text/html" },
      }),
    async () => {
      const res = await safeFetchText("/api/report", { source: "builtin" });
      assert.equal(res.ok, false);
      if (!res.ok) {
        assert.equal(res.error.code, "GATEWAY_TIMEOUT");
        assert.ok(res.error.message.includes("Máy chủ xử lý quá lâu"));
      }
    }
  );

  // Client timeout
  await withMockFetch(
    async (_input, init) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener(
          "abort",
          () => {
            const err = new Error("Aborted");
            err.name = "AbortError";
            reject(err);
          },
          { once: true }
        );
      }),
    async () => {
      const res = await safeFetchText("/api/report", { source: "builtin" }, 30);
      assert.equal(res.ok, false);
      if (!res.ok) {
        assert.equal(res.error.code, "TIMEOUT");
        assert.ok(res.error.message.includes("Máy chủ xử lý quá lâu"));
      }
    }
  );

  // Network rejection
  await withMockFetch(
    async () => {
      throw new TypeError("Failed to fetch");
    },
    async () => {
      const res = await safeFetchText("/api/report", { source: "builtin" });
      assert.equal(res.ok, false);
      if (!res.ok) {
        assert.equal(res.error.code, "NETWORK_ERROR");
      }
    }
  );

  // AI_* JSON error
  await withMockFetch(
    async () =>
      new Response(
        JSON.stringify({ code: "AI_RATE_LIMITED", message: "Quota exceeded" }),
        { status: 429, headers: { "Content-Type": "application/json" } }
      ),
    async () => {
      const res = await safeFetchText("/api/insights/ai", { source: "builtin" });
      assert.equal(res.ok, false);
      if (!res.ok) {
        assert.equal(res.error.code, "AI_RATE_LIMITED");
        assert.ok(res.error.message.includes("rule-based"));
      }
    }
  );

  // External AbortSignal cancellation
  const controller = new AbortController();
  await withMockFetch(
    async (_input, init) =>
      new Promise<Response>((_resolve, reject) => {
        setTimeout(() => controller.abort(), 15);
        init?.signal?.addEventListener(
          "abort",
          () => {
            const err = new Error("User aborted");
            err.name = "AbortError";
            reject(err);
          },
          { once: true }
        );
      }),
    async () => {
      const res = await safeFetchText(
        "/api/export?file=clean&part=1",
        undefined,
        { method: "GET", signal: controller.signal, timeoutMs: 5_000 }
      );
      assert.equal(res.ok, false);
      if (!res.ok) {
        assert.equal(res.error.code, "ABORTED");
        assert.ok(res.error.message.includes("Đã hủy"));
      }
    }
  );
});

test("3. safeFetchGetJson parses 200 JSON and rejects non-JSON 200 body cleanly", async () => {
  await withMockFetch(
    async () =>
      new Response(JSON.stringify({ ok: true, count: 4 }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    async () => {
      const res = await safeFetchGetJson<{ ok: boolean; count: number }>(
        "/api/agent/skills"
      );
      assert.equal(res.ok, true);
      if (res.ok) {
        assert.equal(res.data.count, 4);
      }
    }
  );

  await withMockFetch(
    async () =>
      new Response("<html>not json</html>", {
        status: 200,
        headers: { "Content-Type": "text/html" },
      }),
    async () => {
      const res = await safeFetchGetJson("/api/agent/skills");
      assert.equal(res.ok, false);
      if (!res.ok) {
        assert.equal(res.error.code, "INVALID_JSON_RESPONSE");
      }
    }
  );
});

test("4. countCsvDataRows matches parseCsv across BOM, CRLF/LF, blank lines, and multi-column quoted newlines", () => {
  assert.equal(countCsvDataRows(""), 0);
  assert.equal(countCsvDataRows("\uFEFFa,b\r\n"), 0);

  const sample =
    '\uFEFFid,note,flag\r\n1,"line 1\nline 2",ok\r\n\r\n2,"a ""q"" b",ok\r\n3,plain';
  const parsed = parseCsv(sample);
  assert.equal(parsed.rows.length, 3);
  assert.equal(countCsvDataRows(sample), 3);

  const quotedFirst = '\uFEFF"c1",c2\n"multi\nrow",val\n"  ",ok\n';
  assert.equal(countCsvDataRows(quotedFirst), parseCsv(quotedFirst).rows.length);
});

test("5. exportCsvSequential (builtin) fetches manifest + parts sequentially against real GET /api/export", async () => {
  let inFlight = 0;
  let maxInFlight = 0;
  const urls: string[] = [];
  const progressLog: string[] = [];

  await withMockFetch(
    async (input, init) => {
      inFlight += 1;
      maxInFlight = Math.max(maxInFlight, inFlight);
      try {
        const url = typeof input === "string" ? input : input.toString();
        urls.push(url);
        const req = new Request(`http://localhost${url}`, {
          method: init?.method ?? "GET",
          headers: init?.headers,
        });
        return await exportGet(req);
      } finally {
        inFlight -= 1;
      }
    },
    async () => {
      const controller = new AbortController();
      const outcome = await exportCsvSequential({
        source: "builtin",
        files: [],
        targetFile: "clean",
        signal: controller.signal,
        onProgress: (msg) => progressLog.push(msg),
      });

      assert.equal(outcome.ok, true);
      if (outcome.ok) {
        assert.equal(maxInFlight, 1);
        assert.equal(outcome.partsFetched, 4);
        assert.equal(outcome.dataRows, 45120);
        assert.equal(outcome.expectedRows, 45120);
        assert.deepEqual(urls, [
          "/api/export",
          "/api/export?file=clean&part=1",
          "/api/export?file=clean&part=2",
          "/api/export?file=clean&part=3",
          "/api/export?file=clean&part=4",
        ]);
        assert.equal(progressLog.includes("Đang xuất clean part 1/4…"), true);
        assert.equal(progressLog.includes("Đang xuất clean part 4/4…"), true);
        assert.equal(outcome.csvText.startsWith("\uFEFF"), true);
        assert.equal(outcome.csvText.slice(1).includes("\uFEFF"), false);
      }
    }
  );
});

test("6. exportCsvSequential (upload) stops cleanly on INVALID_PART_RANGE (tested both multi-part mock and real POST /api/agent/export)", async () => {
  // Multi-part upload mock (parts 1 & 2 succeed, part 3 -> INVALID_PART_RANGE)
  const mockParts: number[] = [];
  await withMockFetch(
    async (_input, init) => {
      const parsed = JSON.parse(String(init?.body ?? "{}")) as {
        file: string;
        part: number;
      };
      mockParts.push(parsed.part);
      if (parsed.part === 1) {
        return new Response("\uFEFFcol1,col2\r\na,1\r\nb,2\r\n", {
          status: 200,
          headers: { "Content-Type": "text/csv" },
        });
      }
      if (parsed.part === 2) {
        return new Response("\uFEFFcol1,col2\r\nc,3\r\n", {
          status: 200,
          headers: { "Content-Type": "text/csv" },
        });
      }
      return new Response(
        JSON.stringify({
          error: "INVALID_PART_RANGE: Số part vượt quá giới hạn",
        }),
        { status: 400, headers: { "Content-Type": "application/json" } }
      );
    },
    async () => {
      const controller = new AbortController();
      const outcome = await exportCsvSequential({
        source: "upload",
        files: [{ name: "a.csv", size: 10, text: "col\n1" }],
        targetFile: "clean",
        signal: controller.signal,
        estimatedTotalRows: 16000,
        onProgress: () => {},
      });

      assert.equal(outcome.ok, true);
      if (outcome.ok) {
        assert.deepEqual(mockParts, [1, 2, 3]);
        assert.equal(outcome.partsFetched, 2);
        assert.equal(outcome.dataRows, 3);
        assert.equal(outcome.csvText, "\uFEFFcol1,col2\r\na,1\r\nb,2\r\nc,3\r\n");
      }
    }
  );

  // Real route test with actual data_de03 files for duplicates (480 rows -> 1 part, part 2 -> INVALID_PART_RANGE)
  const sourceA = fs.readFileSync(
    path.join(process.cwd(), "data_de03", "source_A.csv"),
    "utf8"
  );
  const sourceB = fs.readFileSync(
    path.join(process.cwd(), "data_de03", "source_B.csv"),
    "utf8"
  );

  await withMockFetch(
    async (input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      const req = new Request(`http://localhost${url}`, {
        method: init?.method ?? "POST",
        headers: init?.headers,
        body: init?.body as string,
      });
      return agentExportPost(req);
    },
    async () => {
      const controller = new AbortController();
      const outcome = await exportCsvSequential({
        source: "upload",
        files: [
          {
            name: "source_A.csv",
            size: Buffer.byteLength(sourceA, "utf8"),
            text: sourceA,
          },
          {
            name: "source_B.csv",
            size: Buffer.byteLength(sourceB, "utf8"),
            text: sourceB,
          },
        ],
        targetFile: "duplicates",
        signal: controller.signal,
        onProgress: () => {},
      });

      assert.equal(outcome.ok, true);
      if (outcome.ok) {
        assert.equal(outcome.partsFetched, 1);
        assert.equal(outcome.dataRows, 480);
      }
    }
  );
});

test("7. exportCsvSequential fails without incomplete CSV on part error, row mismatch, or AbortController cancel", async () => {
  // Case A: Part 2 HTTP 504 -> must stop at part 2, never fetch part 3
  const calledA: string[] = [];
  await withMockFetch(
    async (input) => {
      const url = typeof input === "string" ? input : input.toString();
      calledA.push(url);
      if (url === "/api/export") {
        return new Response(
          JSON.stringify({
            files: [{ file: "clean", rows: 45120, parts: 3, filenames: [], bytesPerPart: [] }],
            durationMs: 1,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      if (url.endsWith("part=1")) {
        return new Response("\uFEFFa\n1\n", { status: 200 });
      }
      return new Response("504", { status: 504 });
    },
    async () => {
      const controller = new AbortController();
      const res = await exportCsvSequential({
        source: "builtin",
        files: [],
        targetFile: "clean",
        signal: controller.signal,
        onProgress: () => {},
      });
      assert.equal(res.ok, false);
      if (!res.ok) {
        assert.equal(res.aborted, false);
        assert.ok(res.message.includes("part 2/3"));
      }
      assert.deepEqual(calledA, [
        "/api/export",
        "/api/export?file=clean&part=1",
        "/api/export?file=clean&part=2",
      ]);
    }
  );

  // Case B: User clicks Cancel during part 2
  const controllerB = new AbortController();
  const calledB: string[] = [];
  await withMockFetch(
    async (input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      calledB.push(url);
      if (url === "/api/export") {
        return new Response(
          JSON.stringify({
            files: [{ file: "clean", rows: 2, parts: 2, filenames: [], bytesPerPart: [] }],
            durationMs: 1,
          }),
          { status: 200 }
        );
      }
      if (url.endsWith("part=1")) {
        return new Response("\uFEFFa\n1\n", { status: 200 });
      }
      return new Promise<Response>((_resolve, reject) => {
        setTimeout(() => controllerB.abort(), 15);
        init?.signal?.addEventListener(
          "abort",
          () => {
            const err = new Error("Aborted");
            err.name = "AbortError";
            reject(err);
          },
          { once: true }
        );
      });
    },
    async () => {
      const res = await exportCsvSequential({
        source: "builtin",
        files: [],
        targetFile: "clean",
        signal: controllerB.signal,
        onProgress: () => {},
      });
      assert.equal(res.ok, false);
      if (!res.ok) {
        assert.equal(res.aborted, true);
        assert.ok(res.message.includes("Đã hủy"));
      }
      assert.equal(calledB.length, 3);
    }
  );

  // Case C: Manifest row count mismatch -> refuses to emit incomplete CSV
  await withMockFetch(
    async (input) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url === "/api/export") {
        return new Response(
          JSON.stringify({
            files: [{ file: "quarantine", rows: 100, parts: 1, filenames: [], bytesPerPart: [] }],
            durationMs: 1,
          }),
          { status: 200 }
        );
      }
      return new Response("\uFEFFa\n1\n2\n", { status: 200 });
    },
    async () => {
      const controller = new AbortController();
      const res = await exportCsvSequential({
        source: "builtin",
        files: [],
        targetFile: "quarantine",
        signal: controller.signal,
        onProgress: () => {},
      });
      assert.equal(res.ok, false);
      if (!res.ok) {
        assert.equal(res.aborted, false);
        assert.ok(res.message.includes("không khớp manifest"));
      }
    }
  );
});

test("8. Client bundle guard: lib/ui/* and components/* never import lib/agent, lib/export, lib/format_vi directly, or Node built-ins", () => {
  const dirs = ["lib/ui", "components"];
  const forbidden = ["../agent", "../export", "../format_vi", '"node:', "'node:", '"fs"', "'fs'"];
  for (const dir of dirs) {
    const absDir = path.join(process.cwd(), dir);
    for (const file of fs.readdirSync(absDir)) {
      if (!file.endsWith(".ts") && !file.endsWith(".tsx")) continue;
      if (dir === "lib/ui" && file === "format.ts") continue;
      const src = fs.readFileSync(path.join(absDir, file), "utf8");
      for (const token of forbidden) {
        if (dir === "lib/ui" && token === "../format_vi") continue;
        assert.equal(
          src.includes(token),
          false,
          `${dir}/${file} must not import forbidden module token ${token}`
        );
      }
    }
  }
});
