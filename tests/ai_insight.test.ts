import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { POST as aiPingPost } from "../app/api/ai/ping/route";
import { GET as aiStatusGet } from "../app/api/ai/status/route";
import { POST as aiInsightsPost } from "../app/api/insights/ai/route";
import {
  buildRuleExecutiveSummary,
  generateAiInsights,
} from "../lib/ai/ai_insight";
import type { AiRewritePayload } from "../lib/ai/validate";
import { type InsightReport, runInsights } from "../lib/insights_run";

const FAKE_KEY = "TESTKEY-ABC-123456";
const FAKE_MODEL = "test-model";

function readRealSource(fileName: "source_A.csv" | "source_B.csv"): string {
  return fs.readFileSync(
    path.join(process.cwd(), "data_de03", fileName),
    "utf8"
  );
}

function buildQ1SubsetOfA(): string {
  const textA = readRealSource("source_A.csv");
  const lines = textA.split(/\r?\n/);
  const out = [lines[0]];
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i];
    if (!line) continue;
    if (
      line.includes(",2025-01-") ||
      line.includes(",2025-02-") ||
      line.includes(",2025-03-")
    ) {
      out.push(line);
    }
  }
  return `${out.join("\n")}\n`;
}

let cachedBuiltin: InsightReport | null = null;
async function getBuiltinReport(): Promise<InsightReport> {
  if (cachedBuiltin) return cachedBuiltin;
  const res = await runInsights({ source: "builtin" });
  assert.equal(res.ok, true);
  if (!res.ok) throw new Error("Expected builtin runInsights to succeed");
  cachedBuiltin = res;
  return cachedBuiltin;
}

function buildValidRewrittenPayload(report: InsightReport): AiRewritePayload {
  return {
    insights: [
      {
        id: "I1",
        headline:
          "Doanh thu quý IV giảm 14,16% so với quý III, tập trung ở FRESH_MILK và DIRECT",
        finding: report.insights[0].finding.replace(
          "Doanh thu ghi nhận đổi từ",
          "Tổng doanh thu ghi nhận biến động từ"
        ),
        businessMeaning:
          "Biến động doanh thu chủ yếu dồn vào FRESH_MILK và DIRECT; cần tách rõ số giao dịch với giá trị bình quân mỗi giao dịch trước khi lựa chọn phương án phù hợp.",
      },
      {
        id: "I2",
        headline:
          "Tỷ lệ hủy đơn ở DIRECT tăng mạnh (6,10% → 15,02%) cùng lúc chiết khấu biến động",
        finding: report.insights[1].finding,
        businessMeaning:
          "Tại kênh DIRECT, chiết khấu bình quân, tỷ lệ hủy đơn và giá trị mỗi giao dịch cùng biến động trong kỳ, trong khi các kênh khác ổn định hơn.",
      },
      {
        id: "I3",
        headline:
          "Tỷ lệ trả lại ổn định quanh 5,04% → 5,30%, không có nhóm nổi bật",
        finding: report.insights[2].finding,
        businessMeaning:
          "Tỷ lệ trả lại biến động rất nhỏ và phân tán đều giữa các nhóm; ưu tiên hiện tại vẫn là theo dõi doanh thu và đơn hủy ở kênh DIRECT.",
      },
    ],
    actions: [
      {
        id: "A1",
        title: "Kiểm tra chiết khấu và đơn hủy tại kênh DIRECT",
      },
      {
        id: "A2",
        title: "Theo dõi quy mô đơn hàng ở ngành FRESH_MILK",
      },
    ],
    executiveSummary:
      "Trong quý IV năm 2025, doanh thu ghi nhận giảm 14,16% xuống 7.287.347.118 VNĐ (chênh lệch -1.202.124.009 VNĐ), tập trung ở FRESH_MILK (-862.628.393 VNĐ) và DIRECT (-827.906.139 VNĐ). Kênh DIRECT ghi nhận tỷ lệ hủy đơn đổi từ 6,10% lên 15,02% cùng chiết khấu bình quân 6,93% lên 18,93%. Ngược lại, tỷ lệ trả lại toàn công ty đổi từ 5,04% sang 5,30% (p = 0,3859, chưa đạt ý nghĩa thống kê ở mức 5%).",
  };
}

function wrapGeminiResponse(payload: unknown): Response {
  const text =
    typeof payload === "string" ? payload : JSON.stringify(payload);
  return new Response(
    JSON.stringify({
      candidates: [
        {
          finishReason: "STOP",
          content: {
            parts: [{ text }],
          },
        },
      ],
    }),
    { status: 200, headers: { "Content-Type": "application/json" } }
  );
}

async function withMockedEnvAndFetch<T>(
  envOverrides: Record<string, string | undefined>,
  mockFetch: typeof globalThis.fetch,
  fn: () => Promise<T>
): Promise<T> {
  const prevFetch = globalThis.fetch;
  const prevEnv: Record<string, string | undefined> = {
    GEMINI_API_KEY: process.env.GEMINI_API_KEY,
    GEMINI_MODEL: process.env.GEMINI_MODEL,
    GEMINI_TIMEOUT_MS: process.env.GEMINI_TIMEOUT_MS,
    GEMINI_API_BASE: process.env.GEMINI_API_BASE,
  };

  for (const [k, v] of Object.entries(envOverrides)) {
    if (v === undefined) {
      delete process.env[k];
    } else {
      process.env[k] = v;
    }
  }
  globalThis.fetch = mockFetch;

  try {
    return await fn();
  } finally {
    globalThis.fetch = prevFetch;
    for (const [k, v] of Object.entries(prevEnv)) {
      if (v === undefined) {
        delete process.env[k];
      } else {
        process.env[k] = v;
      }
    }
  }
}

test("(1) unconfigured env returns not_configured, uses rules, and never invokes fetch", async () => {
  const report = await getBuiltinReport();
  let fetchCalls = 0;

  const res = await withMockedEnvAndFetch(
    { GEMINI_API_KEY: undefined, GEMINI_MODEL: undefined },
    (async () => {
      fetchCalls++;
      return new Response("{}", { status: 500 });
    }) as typeof fetch,
    () =>
      generateAiInsights(report, {
        env: {},
      })
  );

  assert.equal(fetchCalls, 0);
  assert.equal(res.ai.status, "not_configured");
  assert.equal(res.generatedBy, "rules");
  assert.deepEqual(res.insights, report.insights);
  assert.deepEqual(res.actions, report.actions);
  assert.equal(res.executiveSummary, buildRuleExecutiveSummary(report));
});

test("(2) valid mock Gemini response rewrites only allowed fields, preserves evidence/how/kpi/limitation verbatim, and uses header auth", async () => {
  const report = await getBuiltinReport();
  const validRewrite = buildValidRewrittenPayload(report);
  let capturedUrl = "";
  let capturedApiKeyHeader = "";
  let fetchCalls = 0;

  const res = await withMockedEnvAndFetch(
    { GEMINI_API_KEY: FAKE_KEY, GEMINI_MODEL: FAKE_MODEL },
    (async (input, init) => {
      fetchCalls++;
      capturedUrl = String(input);
      const headers = new Headers(init?.headers);
      capturedApiKeyHeader = headers.get("x-goog-api-key") ?? "";
      return wrapGeminiResponse(validRewrite);
    }) as typeof fetch,
    () =>
      generateAiInsights(report, {
        env: { GEMINI_API_KEY: FAKE_KEY, GEMINI_MODEL: FAKE_MODEL },
      })
  );

  assert.equal(fetchCalls, 1);
  assert.equal(res.ai.status, "used");
  assert.equal(res.ai.attempts, 1);
  assert.equal(res.ai.errorCode, null);
  assert.equal(res.generatedBy, "gemini");

  // Header auth & URL sanity
  assert.ok(capturedUrl.includes(`/models/${FAKE_MODEL}:generateContent`));
  assert.equal(capturedUrl.includes(FAKE_KEY), false);
  assert.equal(capturedApiKeyHeader, FAKE_KEY);

  // Only 4 field categories replaced; remaining fields preserved verbatim
  for (let i = 0; i < 3; i++) {
    assert.equal(res.insights[i].headline, validRewrite.insights[i].headline);
    assert.equal(res.insights[i].finding, validRewrite.insights[i].finding);
    assert.equal(
      res.insights[i].businessMeaning,
      validRewrite.insights[i].businessMeaning
    );
    assert.deepEqual(res.insights[i].evidence, report.insights[i].evidence);
    assert.deepEqual(res.insights[i].nextChecks, report.insights[i].nextChecks);
    assert.equal(res.insights[i].limitation, report.insights[i].limitation);
    assert.equal(res.insights[i].category, report.insights[i].category);
  }
  for (let i = 0; i < 2; i++) {
    assert.equal(res.actions[i].title, validRewrite.actions[i].title);
    assert.deepEqual(res.actions[i].how, report.actions[i].how);
    assert.deepEqual(res.actions[i].kpi, report.actions[i].kpi);
    assert.equal(res.actions[i].owner, report.actions[i].owner);
    assert.equal(res.actions[i].audience, report.actions[i].audience);
    assert.equal(res.actions[i].limitation, report.actions[i].limitation);
    assert.deepEqual(res.actions[i].evidenceRefs, report.actions[i].evidenceRefs);
  }
  assert.equal(res.executiveSummary, validRewrite.executiveSummary);
  assert.equal(res.provenance.insights.I1.headline, "gemini");
  assert.equal(res.provenance.actions.A1.title, "gemini");
  assert.equal(res.provenance.executiveSummary, "gemini");

  console.log(
    "[ai_insight test (2) used]",
    JSON.stringify(
      {
        status: res.ai.status,
        generatedBy: res.generatedBy,
        attempts: res.ai.attempts,
        model: res.ai.model,
        i1Headline: res.insights[0].headline,
        a1Title: res.actions[0].title,
        provenance: res.provenance,
      },
      null,
      2
    )
  );
});

test("(3) fabricated numbers on both attempts retry once then fall back to rules with SO_BIA error listed", async () => {
  const report = await getBuiltinReport();
  const fabricated = buildValidRewrittenPayload(report);
  fabricated.insights[0].headline = fabricated.insights[0].headline.replace(
    "14,16%",
    "88,88%"
  );
  let fetchCalls = 0;
  let secondPrompt = "";

  const res = await withMockedEnvAndFetch(
    { GEMINI_API_KEY: FAKE_KEY, GEMINI_MODEL: FAKE_MODEL },
    (async (_input, init) => {
      fetchCalls++;
      if (fetchCalls === 2) {
        const body = JSON.parse(String(init?.body ?? "{}"));
        secondPrompt = body?.contents?.[0]?.parts?.[0]?.text ?? "";
      }
      return wrapGeminiResponse(fabricated);
    }) as typeof fetch,
    () =>
      generateAiInsights(report, {
        env: { GEMINI_API_KEY: FAKE_KEY, GEMINI_MODEL: FAKE_MODEL },
      })
  );

  assert.equal(fetchCalls, 2);
  assert.equal(res.ai.attempts, 2);
  assert.equal(res.ai.status, "failed_fallback");
  assert.equal(res.generatedBy, "rules");
  assert.equal(res.ai.errorCode, "AI_VALIDATION_FAILED");
  assert.equal(res.ai.validation.passed, false);
  assert.ok(res.ai.validation.errors.some((e) => e.includes("SO_BIA")));
  assert.ok(secondPrompt.includes("LẦN TRƯỚC BỊ TỪ CHỐI VÌ CÁC LỖI SAU"));
  assert.deepEqual(res.insights, report.insights);
  assert.deepEqual(res.actions, report.actions);

  console.log(
    "[ai_insight test (3) failed_fallback]",
    JSON.stringify(
      {
        status: res.ai.status,
        attempts: res.ai.attempts,
        errorCode: res.ai.errorCode,
        validationErrors: res.ai.validation.errors,
      },
      null,
      2
    )
  );
});

test("(4) causal violation on attempt 1 repairs cleanly on attempt 2 and returns status 'used'", async () => {
  const report = await getBuiltinReport();
  const bad1 = buildValidRewrittenPayload(report);
  bad1.insights[0].businessMeaning += " Điều này gây ra sụt giảm.";
  const good2 = buildValidRewrittenPayload(report);

  let fetchCalls = 0;
  const res = await withMockedEnvAndFetch(
    { GEMINI_API_KEY: FAKE_KEY, GEMINI_MODEL: FAKE_MODEL },
    (async () => {
      fetchCalls++;
      return wrapGeminiResponse(fetchCalls === 1 ? bad1 : good2);
    }) as typeof fetch,
    () =>
      generateAiInsights(report, {
        env: { GEMINI_API_KEY: FAKE_KEY, GEMINI_MODEL: FAKE_MODEL },
      })
  );

  assert.equal(fetchCalls, 2);
  assert.equal(res.ai.status, "used");
  assert.equal(res.ai.attempts, 2);
  assert.equal(res.generatedBy, "gemini");
});

test("(5) HTTP 401/404 stop after 1 attempt; 429/500/AbortError retry once (2 attempts); all fall back to rules", async () => {
  const report = await getBuiltinReport();

  const cases: {
    label: string;
    expectedCode: string;
    expectedAttempts: number;
    handler: () => Promise<Response>;
  }[] = [
    {
      label: "401",
      expectedCode: "AI_AUTH_FAILED",
      expectedAttempts: 1,
      handler: async () => new Response("unauthorized", { status: 401 }),
    },
    {
      label: "404",
      expectedCode: "AI_MODEL_NOT_FOUND",
      expectedAttempts: 1,
      handler: async () => new Response("not found", { status: 404 }),
    },
    {
      label: "429",
      expectedCode: "AI_RATE_LIMITED",
      expectedAttempts: 2,
      handler: async () => new Response("rate limit", { status: 429 }),
    },
    {
      label: "500",
      expectedCode: "AI_SERVER_ERROR",
      expectedAttempts: 2,
      handler: async () => new Response("server err", { status: 500 }),
    },
    {
      label: "timeout",
      expectedCode: "AI_TIMEOUT",
      expectedAttempts: 2,
      handler: async () => {
        const err = new Error("Aborted");
        err.name = "AbortError";
        throw err;
      },
    },
  ];

  for (const c of cases) {
    let calls = 0;
    const res = await withMockedEnvAndFetch(
      { GEMINI_API_KEY: FAKE_KEY, GEMINI_MODEL: FAKE_MODEL },
      (async () => {
        calls++;
        return c.handler();
      }) as typeof fetch,
      () =>
        generateAiInsights(report, {
          env: { GEMINI_API_KEY: FAKE_KEY, GEMINI_MODEL: FAKE_MODEL },
        })
    );
    assert.equal(calls, c.expectedAttempts, `case ${c.label} attempts`);
    assert.equal(res.ai.attempts, c.expectedAttempts, `case ${c.label} ai.attempts`);
    assert.equal(res.ai.errorCode, c.expectedCode, `case ${c.label} code`);
    assert.equal(res.ai.status, "failed_fallback");
    assert.equal(res.generatedBy, "rules");
    assert.deepEqual(res.insights, report.insights);
  }
});

test("(6) plain non-JSON response yields AI_BAD_JSON while valid ```json fenced response succeeds", async () => {
  const report = await getBuiltinReport();

  let callsBad = 0;
  const badRes = await withMockedEnvAndFetch(
    { GEMINI_API_KEY: FAKE_KEY, GEMINI_MODEL: FAKE_MODEL },
    (async () => {
      callsBad++;
      return wrapGeminiResponse("Xin chào, đây là văn bản thường không phải JSON");
    }) as typeof fetch,
    () =>
      generateAiInsights(report, {
        env: { GEMINI_API_KEY: FAKE_KEY, GEMINI_MODEL: FAKE_MODEL },
      })
  );
  assert.equal(callsBad, 2);
  assert.equal(badRes.ai.status, "failed_fallback");
  assert.equal(badRes.ai.errorCode, "AI_BAD_JSON");
  assert.equal(badRes.generatedBy, "rules");

  const validRewrite = buildValidRewrittenPayload(report);
  const fenced = `\`\`\`json\n${JSON.stringify(validRewrite)}\n\`\`\``;
  const fencedRes = await withMockedEnvAndFetch(
    { GEMINI_API_KEY: FAKE_KEY, GEMINI_MODEL: FAKE_MODEL },
    (async () => wrapGeminiResponse(fenced)) as typeof fetch,
    () =>
      generateAiInsights(report, {
        env: { GEMINI_API_KEY: FAKE_KEY, GEMINI_MODEL: FAKE_MODEL },
      })
  );
  assert.equal(fencedRes.ai.status, "used");
  assert.equal(fencedRes.generatedBy, "gemini");
});

test("(7) API key NEVER leaks in generateAiInsights or POST /api/insights/ai JSON even when error body contains key", async () => {
  const report = await getBuiltinReport();

  const directErrRes = await withMockedEnvAndFetch(
    { GEMINI_API_KEY: FAKE_KEY, GEMINI_MODEL: FAKE_MODEL },
    (async () =>
      new Response(`Invalid API key provided: ${FAKE_KEY}`, { status: 401 })) as typeof fetch,
    () =>
      generateAiInsights(report, {
        env: { GEMINI_API_KEY: FAKE_KEY, GEMINI_MODEL: FAKE_MODEL },
      })
  );
  const directJsonStr = JSON.stringify(directErrRes);
  assert.equal(directJsonStr.includes(FAKE_KEY), false);

  const apiErrRes = await withMockedEnvAndFetch(
    { GEMINI_API_KEY: FAKE_KEY, GEMINI_MODEL: FAKE_MODEL },
    (async () => {
      throw new Error(`Network failed while calling with key ${FAKE_KEY}`);
    }) as typeof fetch,
    () =>
      aiInsightsPost(
        new Request("http://localhost/api/insights/ai", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ source: "builtin" }),
        })
      )
  );
  assert.equal(apiErrRes.status, 200);
  const apiJsonStr = JSON.stringify(await apiErrRes.json());
  assert.equal(apiJsonStr.includes(FAKE_KEY), false);
});

test("(8) q1_subset.csv returns only I0, skips AI with fetch calls=0 and ai.status='skipped'", async () => {
  const q1Report = await runInsights({
    source: "upload",
    files: [{ fileName: "q1_subset.csv", text: buildQ1SubsetOfA() }],
  });
  assert.equal(q1Report.ok, true);
  if (!q1Report.ok) return;

  let fetchCalls = 0;
  const aiRes = await withMockedEnvAndFetch(
    { GEMINI_API_KEY: FAKE_KEY, GEMINI_MODEL: FAKE_MODEL },
    (async () => {
      fetchCalls++;
      return new Response("{}", { status: 200 });
    }) as typeof fetch,
    () =>
      generateAiInsights(q1Report, {
        env: { GEMINI_API_KEY: FAKE_KEY, GEMINI_MODEL: FAKE_MODEL },
      })
  );

  assert.equal(fetchCalls, 0);
  assert.equal(aiRes.insights.length, 1);
  assert.equal(aiRes.insights[0].id, "I0");
  assert.equal(aiRes.actions.length, 0);
  assert.equal(aiRes.ai.status, "skipped");
  assert.equal(aiRes.ai.errorCode, null);
  assert.equal(aiRes.generatedBy, "rules");
});

test("(9) POST /api/insights/ai handles builtin without env (200), bad inputs (400), >4.2MB (413), and Agent stop (422)", async () => {
  const builtinRes = await withMockedEnvAndFetch(
    { GEMINI_API_KEY: undefined, GEMINI_MODEL: undefined },
    globalThis.fetch,
    () =>
      aiInsightsPost(
        new Request("http://localhost/api/insights/ai", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ source: "builtin" }),
        })
      )
  );
  assert.equal(builtinRes.status, 200);
  const json = await builtinRes.json();
  assert.equal(json.insights.length, 3);
  assert.equal(json.actions.length, 2);
  assert.equal(json.ai.status, "not_configured");
  assert.ok(json.ruleBased && json.ruleBased.insights.length === 3);
  assert.ok(json.ruleBased.actions.length === 2);
  assert.ok(
    typeof json.executiveSummary === "string" &&
      json.executiveSummary.trim().length > 0
  );

  const badJson = await aiInsightsPost(
    new Request("http://localhost/api/insights/ai", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{bad",
    })
  );
  assert.equal(badJson.status, 400);

  const badFile = await aiInsightsPost(
    new Request("http://localhost/api/insights/ai", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        source: "upload",
        files: [{ fileName: "bad name.xlsx", text: "a\n1\n" }],
      }),
    })
  );
  assert.equal(badFile.status, 400);

  const tooBig = await aiInsightsPost(
    new Request("http://localhost/api/insights/ai", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        source: "upload",
        files: [{ fileName: "big.csv", text: "x".repeat(4_200_001) }],
      }),
    })
  );
  assert.equal(tooBig.status, 413);

  const first4Lines = readRealSource("source_A.csv")
    .split(/\r?\n/)
    .slice(0, 4)
    .join("\n");
  const stoppedRes = await aiInsightsPost(
    new Request("http://localhost/api/insights/ai", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        source: "upload",
        files: [{ fileName: "small.csv", text: `${first4Lines}\n` }],
      }),
    })
  );
  assert.equal(stoppedRes.status, 422);
  const stoppedJson = await stoppedRes.json();
  assert.equal(stoppedJson.error, "AGENT_STOPPED");
});

test("(10) GET /api/ai/status reports unconfigured vs configured safely without leaking key", async () => {
  const offRes = await withMockedEnvAndFetch(
    { GEMINI_API_KEY: undefined, GEMINI_MODEL: undefined },
    globalThis.fetch,
    () => aiStatusGet()
  );
  assert.equal(offRes.status, 200);
  const offJson = await offRes.json();
  assert.equal(offJson.configured, false);
  assert.equal(offJson.keyPresent, false);
  assert.equal(offJson.model, null);

  const onRes = await withMockedEnvAndFetch(
    { GEMINI_API_KEY: FAKE_KEY, GEMINI_MODEL: FAKE_MODEL },
    globalThis.fetch,
    () => aiStatusGet()
  );
  assert.equal(onRes.status, 200);
  const onJson = await onRes.json();
  assert.equal(onJson.configured, true);
  assert.equal(onJson.keyPresent, true);
  assert.equal(onJson.model, FAKE_MODEL);
  assert.equal(JSON.stringify(onJson).includes(FAKE_KEY), false);
});

test("(11) POST /api/ai/ping reports AI_NOT_CONFIGURED, ok:true on valid JSON, and AI_MODEL_NOT_FOUND on 404", async () => {
  const unconf = await withMockedEnvAndFetch(
    { GEMINI_API_KEY: undefined, GEMINI_MODEL: undefined },
    globalThis.fetch,
    () =>
      aiPingPost(
        new Request("http://localhost/api/ai/ping", {
          method: "POST",
          body: "{}",
        })
      )
  );
  assert.equal(unconf.status, 200);
  const unconfJson = await unconf.json();
  assert.equal(unconfJson.ok, false);
  assert.equal(unconfJson.errorCode, "AI_NOT_CONFIGURED");

  const okRes = await withMockedEnvAndFetch(
    { GEMINI_API_KEY: FAKE_KEY, GEMINI_MODEL: FAKE_MODEL },
    (async () => wrapGeminiResponse({ ok: true })) as typeof fetch,
    () =>
      aiPingPost(
        new Request("http://localhost/api/ai/ping", {
          method: "POST",
        })
      )
  );
  assert.equal(okRes.status, 200);
  const okJson = await okRes.json();
  assert.equal(okJson.ok, true);
  assert.equal(okJson.errorCode, null);
  assert.equal(okJson.httpStatus, 200);
  assert.equal(okJson.model, FAKE_MODEL);

  const err404Res = await withMockedEnvAndFetch(
    { GEMINI_API_KEY: FAKE_KEY, GEMINI_MODEL: FAKE_MODEL },
    (async () => new Response("missing model", { status: 404 })) as typeof fetch,
    () =>
      aiPingPost(
        new Request("http://localhost/api/ai/ping", {
          method: "POST",
          body: "{}",
        })
      )
  );
  assert.equal(err404Res.status, 200);
  const err404Json = await err404Res.json();
  assert.equal(err404Json.ok, false);
  assert.equal(err404Json.errorCode, "AI_MODEL_NOT_FOUND");
  assert.equal(err404Json.httpStatus, 404);
});

test("(12) two consecutive runs without env vars yield character-identical output (excluding durationMs)", async () => {
  const report = await getBuiltinReport();

  const [r1, r2] = await withMockedEnvAndFetch(
    { GEMINI_API_KEY: undefined, GEMINI_MODEL: undefined },
    globalThis.fetch,
    async () => {
      const a = await generateAiInsights(report, { env: {} });
      const b = await generateAiInsights(report, { env: {} });
      return [a, b];
    }
  );

  assert.deepEqual(
    { ...r1, ai: { ...r1.ai, durationMs: 0 } },
    { ...r2, ai: { ...r2.ai, durationMs: 0 } }
  );
});
