import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { POST as reportPost } from "../app/api/report/route";
import { MAX_UPLOAD_BYTES } from "../lib/agent";
import type { AiRewritePayload } from "../lib/ai/validate";
import { type InsightReport, runInsights } from "../lib/insights_run";
import { runReportBundle } from "../lib/report/bundle";
import { buildReportChecks } from "../lib/report/checks";
import { displayText, renderReportHtml } from "../lib/report/html";
import { escapeHtml } from "../lib/report/svg";

const FAKE_KEY = "TESTKEY-REPORT-SECRET-98765";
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

function normalizeVolatileLines(html: string): string {
  return html
    .split(/\r?\n/)
    .filter(
      (line) =>
        !line.includes("Thời điểm tạo (UTC):") && !line.includes("Mã chạy:")
    )
    .join("\n");
}

function stripTagsAndStyle(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ");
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

let cachedBuiltinHtml: string | null = null;
let cachedBuiltinDurationMs = 0;

async function fetchBuiltinHtml(): Promise<{ html: string; durationMs: number; res: Response }> {
  const started = performance.now();
  const res = await reportPost(
    new Request("http://localhost/api/report", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ source: "builtin" }),
    })
  );
  const html = await res.text();
  const durationMs = Math.round(performance.now() - started);
  cachedBuiltinHtml = html;
  cachedBuiltinDurationMs = durationMs;
  return { html, durationMs, res };
}

test("(0) displayText replaces standalone word 'null' while keeping substrings/casing untouched", () => {
  assert.equal(
    displayText("tổng doanh thu bằng 0 thì trả null (NA) kèm lý do"),
    "tổng doanh thu bằng 0 thì trả NA (không có giá trị) (NA) kèm lý do"
  );
  assert.equal(displayText("nullable value NULL"), "nullable value NULL");
});

test("(1)-(7) builtin POST /api/report returns valid standalone HTML with 12 SVGs, 8 sections, all Section H strings, zero forbidden tokens, verbatim insights/actions, and 6 KPI formulas", async () => {
  const { html, durationMs, res } = await fetchBuiltinHtml();
  const bytes = Buffer.byteLength(html, "utf8");

  console.log("[report test (1) builtin]", {
    durationMs,
    bytes,
    svgCount: (html.match(/<svg\b/g) ?? []).length,
  });

  // (1) Status, headers, document shell, size, duration
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("content-type"), "text/html; charset=utf-8");
  assert.equal(res.headers.get("cache-control"), "no-store");
  assert.ok(html.includes('<html lang="vi">'));
  assert.ok(html.includes('<meta charset="utf-8">'));
  assert.ok(html.includes('<meta name="viewport"'));
  assert.ok(bytes < 1_500_000, `Expected bytes < 1.5MB, got ${bytes}`);
  assert.ok(durationMs < 20_000, `Expected durationMs < 20000, got ${durationMs}`);

  // (2) Exactly 12 SVG elements, each with role="img" and without xmlns
  const svgTags = html.match(/<svg\b[^>]*>/g) ?? [];
  assert.equal(svgTags.length, 12);
  for (const tag of svgTags) {
    assert.ok(tag.includes('role="img"'), `Missing role="img" on ${tag}`);
    assert.ok(!tag.includes("xmlns"), `Unexpected xmlns on ${tag}`);
  }

  // (3) All 8 section IDs exist
  for (const id of [
    "tong-quan",
    "doanh-thu",
    "hieu-qua",
    "tra-lai",
    "thong-ke",
    "insight",
    "du-lieu",
    "phuong-phap",
  ]) {
    assert.ok(html.includes(`id="${id}"`), `Missing section id="${id}"`);
  }

  // (4) Section H required strings
  const requiredH = [
    "SỮA ĐỒNG XANH",
    "Dữ liệu giả lập phục vụ thi",
    "8.489.471.127",
    "7.287.347.118",
    "-14,16%",
    "32.418.510.810",
    "29,22%",
    "24,72%",
    "828.080",
    "754.462",
    "96,72%",
    "95,88%",
    "95,95%",
    "5,04%",
    "5,30%",
    "8,49",
    "7,29",
    "-862.628.393",
    "-1.202.124.009",
    "-827.906.139",
    "FRESH_MILK",
    "DIRECT",
    "2.788.466.373",
    "2.382.826.921",
    "6,10%",
    "15,02%",
    "6,93%",
    "18,93%",
    "22,95",
    "15,70",
    "4,42%",
    "5,49%",
    "5,46%",
    "5,12%",
    "5,41%",
    "4,90%",
    "4,81%",
    "5,70%",
    "5,16%",
    "5,23%",
    "5,20%",
    "5,38%",
    "5,10%",
    "0,3859",
    "+0,32 điểm phần trăm",
    "CHEESE",
    "39.880",
    "812.901",
    "617.500",
    "1.455.730",
    "1.322",
    "6.053",
    "10.008",
    "7.443",
    "5.508",
    "6.361",
    "2.845",
    "1.538",
    "33.440",
    "340.860",
    "1.044.767,5",
    "2.100.628,75",
    "79.744.500",
    "D03-003647",
    "48.480",
    "45.120",
    "2.880",
    "480",
    "FK_product_id",
    "BAD_DATE",
    "CP_GATE1",
    "CP_DECOMPOSITION",
  ];
  for (const s of requiredH) {
    assert.ok(html.includes(s), `Missing Section H string: ${s}`);
  }

  // (5) No external links, no <script, no {{ or }}, no forbidden technical words anywhere in visible text
  assert.ok(!/https?:\/\/|\/\/[A-Za-z0-9.-]+\.[A-Za-z]{2,}/i.test(html));
  assert.ok(!/<script/i.test(html));
  assert.ok(!html.includes("{{") && !html.includes("}}"));
  const visible = stripTagsAndStyle(html);
  for (const bad of ["undefined", "NaN", "Infinity", "null"]) {
    assert.ok(!visible.includes(bad), `Visible HTML text must not contain ${bad}`);
  }
  const allTextNoTags = html.replace(/<[^>]+>/g, " ");
  for (const bad of ["undefined", "NaN", "Infinity", "null"]) {
    assert.ok(!allTextNoTags.includes(bad), `HTML text must not contain ${bad}`);
  }
  const c1Match = /<span class="chart-code">C1<\/span>[\s\S]*?<\/article>/.exec(
    html
  );
  assert.ok(c1Match, "Missing C1 chart section in builtin HTML");
  assert.ok(!c1Match[0].includes("n/a"), "C1 section must not contain 'n/a'");

  // (6) Verbatim 3 insights & 2 actions from InsightReport
  const insightRes = await runInsights({ source: "builtin" });
  assert.equal(insightRes.ok, true);
  if (insightRes.ok) {
    for (const ins of insightRes.insights) {
      assert.ok(html.includes(escapeHtml(ins.headline)));
      assert.ok(html.includes(escapeHtml(ins.finding)));
      assert.ok(html.includes(escapeHtml(ins.businessMeaning)));
      assert.ok(html.includes(escapeHtml(ins.limitation)));
      for (const ev of ins.evidence) {
        assert.ok(html.includes(escapeHtml(ev)));
      }
      for (const nc of ins.nextChecks) {
        assert.ok(html.includes(escapeHtml(nc)));
      }
    }
    for (const act of insightRes.actions) {
      assert.ok(html.includes(escapeHtml(act.title)));
      assert.ok(html.includes(escapeHtml(act.owner)));
      assert.ok(html.includes(escapeHtml(act.audience)));
      assert.ok(html.includes(escapeHtml(act.limitation)));
      for (const h of act.how) {
        assert.ok(html.includes(escapeHtml(h)));
      }
      for (const k of act.kpi) {
        assert.ok(html.includes(escapeHtml(k)));
      }
    }
  }

  // (7) Method table includes all 6 KPIs with formulas
  for (const id of [
    "revenue",
    "grossProfit",
    "grossMargin",
    "aov",
    "targetAttainment",
    "returnRate",
  ]) {
    assert.ok(html.includes(`<code>${id}</code>`));
  }
  assert.ok(html.includes("SUM(r) / COUNT(COMPLETED)"));
  assert.ok(html.includes("RETURNED / (COMPLETED + RETURNED)"));
});

test("(8) two consecutive builtin calls produce identical HTML when stripping generatedAt & runId lines", async () => {
  const html1 = cachedBuiltinHtml ?? (await fetchBuiltinHtml()).html;
  const { html: html2 } = await fetchBuiltinHtml();
  assert.equal(normalizeVolatileLines(html1), normalizeVolatileLines(html2));
});

test("(9) download=true adds matching Content-Disposition filename header", async () => {
  const res = await reportPost(
    new Request("http://localhost/api/report", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ source: "builtin", download: true }),
    })
  );
  assert.equal(res.status, 200);
  const cd = res.headers.get("content-disposition") ?? "";
  const match = /^attachment;\s*filename="(bao_cao_dong_xanh_\d{8}\.html)"$/.exec(
    cd
  );
  assert.ok(match, `Unexpected Content-Disposition: ${cd}`);
});

test("(10) upload q1_subset.csv yields 200, non-comparable banner, exactly 3 SVGs, and no NaN/null", async () => {
  const res = await reportPost(
    new Request("http://localhost/api/report", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        source: "upload",
        files: [{ fileName: "q1_subset.csv", text: buildQ1SubsetOfA() }],
      }),
    })
  );
  assert.equal(res.status, 200);
  const html = await res.text();
  assert.ok(html.includes("Không đủ dữ liệu để so sánh Q3 và Q4"));
  const svgTags = html.match(/<svg\b[^>]*>/g) ?? [];
  assert.equal(svgTags.length, 3);
  const visible = stripTagsAndStyle(html);
  for (const bad of ["undefined", "NaN", "Infinity", "null"]) {
    assert.ok(!visible.includes(bad), `q1_subset visible text contains ${bad}`);
  }
});

test("(11) upload source_A.csv duration < 20000ms and validation / 400 / 413 / 422 error responses", async () => {
  const startedA = performance.now();
  const resA = await reportPost(
    new Request("http://localhost/api/report", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        source: "upload",
        files: [{ fileName: "source_A.csv", text: readRealSource("source_A.csv") }],
      }),
    })
  );
  const htmlA = await resA.text();
  const durationUploadA = Math.round(performance.now() - startedA);
  console.log("[report test (11) upload source_A.csv]", {
    status: resA.status,
    durationMs: durationUploadA,
    bytes: Buffer.byteLength(htmlA, "utf8"),
  });
  assert.equal(resA.status, 200);
  assert.ok(
    durationUploadA < 20_000,
    `Expected upload source_A durationMs < 20000, got ${durationUploadA}`
  );
  assert.ok(htmlA.includes("source_A.csv"));

  const first3Lines = readRealSource("source_A.csv")
    .split(/\r?\n/)
    .slice(0, 4)
    .join("\n");
  const stoppedRes = await reportPost(
    new Request("http://localhost/api/report", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        source: "upload",
        files: [{ fileName: "tiny.csv", text: `${first3Lines}\n` }],
      }),
    })
  );
  assert.equal(stoppedRes.status, 422);
  const stoppedJson = await stoppedRes.json();
  assert.equal(stoppedJson.error, "AGENT_STOPPED");

  const badJson = await reportPost(
    new Request("http://localhost/api/report", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{bad-json",
    })
  );
  assert.equal(badJson.status, 400);

  const badSource = await reportPost(
    new Request("http://localhost/api/report", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ source: "invalid" }),
    })
  );
  assert.equal(badSource.status, 400);

  const badFilename = await reportPost(
    new Request("http://localhost/api/report", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        source: "upload",
        files: [{ fileName: "bad name.xlsx", text: "a\n1\n" }],
      }),
    })
  );
  assert.equal(badFilename.status, 400);

  const tooBig = await reportPost(
    new Request("http://localhost/api/report", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        source: "upload",
        files: [{ fileName: "big.csv", text: "x".repeat(MAX_UPLOAD_BYTES + 1) }],
      }),
    })
  );
  assert.equal(tooBig.status, 413);

  const badUseAi = await reportPost(
    new Request("http://localhost/api/report", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ source: "builtin", useAi: "yes" }),
    })
  );
  assert.equal(badUseAi.status, 400);

  const badDownload = await reportPost(
    new Request("http://localhost/api/report", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ source: "builtin", download: "yes" }),
    })
  );
  assert.equal(badDownload.status, 400);
});

test("(12) useAi=true without env vars returns 200 with 'AI: không dùng' and no 'AI diễn đạt lại' badge", async () => {
  const res = await withMockedEnvAndFetch(
    { GEMINI_API_KEY: undefined, GEMINI_MODEL: undefined },
    globalThis.fetch,
    () =>
      reportPost(
        new Request("http://localhost/api/report", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ source: "builtin", useAi: true }),
        })
      )
  );
  assert.equal(res.status, 200);
  const html = await res.text();
  assert.ok(html.includes("AI: không dùng"));
  assert.ok(!html.includes("AI diễn đạt lại"));
});

test("(13) useAi=true with valid mocked Gemini response injects 'AI diễn đạt lại' and executive summary without leaking key", async () => {
  const ruleReport = await runInsights({ source: "builtin" });
  assert.equal(ruleReport.ok, true);
  if (!ruleReport.ok) return;

  const validRewrite = buildValidRewrittenPayload(ruleReport);
  const started = performance.now();

  const res = await withMockedEnvAndFetch(
    { GEMINI_API_KEY: FAKE_KEY, GEMINI_MODEL: FAKE_MODEL },
    (async () => wrapGeminiResponse(validRewrite)) as typeof fetch,
    () =>
      reportPost(
        new Request("http://localhost/api/report", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ source: "builtin", useAi: true }),
        })
      )
  );
  const html = await res.text();
  const durationMs = Math.round(performance.now() - started);

  console.log("[report test (13) useAi mocked]", {
    status: res.status,
    durationMs,
    bytes: Buffer.byteLength(html, "utf8"),
  });

  assert.equal(res.status, 200);
  assert.ok(durationMs < 20_000, `Expected durationMs < 20000, got ${durationMs}`);
  assert.ok(html.includes("AI diễn đạt lại"));
  assert.ok(html.includes(escapeHtml(validRewrite.executiveSummary)));
  assert.ok(!html.includes(FAKE_KEY));
});

test("(14) tampering bundle delta triggers REPORT_SELF_CHECK_FAILED and special filename characters are HTML-escaped", async () => {
  const bundle = await runReportBundle({ source: "builtin" }, { useAi: false });
  assert.equal(bundle.ok, true);
  if (!bundle.ok) return;

  // Verify special uploaded filename characters cannot render as raw HTML tags
  const xssName = "<b>source_A.csv</b>";
  const clonedForXss = {
    ...bundle,
    agent: {
      ...bundle.agent,
      source: "upload" as const,
      inputSummary: bundle.agent.inputSummary.map((item, idx) =>
        idx === 0 ? { ...item, fileName: xssName } : item
      ),
    },
  };
  const xssHtml = renderReportHtml(clonedForXss);
  assert.ok(!xssHtml.includes(xssName), "Unescaped <b> tag leaked into HTML");
  assert.ok(xssHtml.includes(escapeHtml(xssName)));

  // Verify tampering delta throws REPORT_SELF_CHECK_FAILED
  const tampered = structuredClone(bundle);
  tampered.diagnosisOutput.decomposition.category.groups[0].delta += 1;
  assert.throws(() => buildReportChecks(tampered), /REPORT_SELF_CHECK_FAILED/);
});

test("(15) sample HTML docs/BAO_CAO_MAU.html generated cleanly under 1.5MB with mock-data notice", async () => {
  const samplePath = path.join(process.cwd(), "docs", "BAO_CAO_MAU.html");
  if (!fs.existsSync(samplePath)) {
    const bundle = await runReportBundle({ source: "builtin" }, { useAi: false });
    assert.equal(bundle.ok, true);
    if (!bundle.ok) return;
    const html = renderReportHtml(bundle);
    fs.mkdirSync(path.dirname(samplePath), { recursive: true });
    fs.writeFileSync(samplePath, html, "utf8");
  }
  const stat = fs.statSync(samplePath);
  const content = fs.readFileSync(samplePath, "utf8");
  assert.ok(stat.size > 0 && stat.size < 1_500_000);
  assert.ok(content.includes("Dữ liệu giả lập phục vụ thi"));
  assert.equal((content.match(/<svg\b/g) ?? []).length, 12);
});
