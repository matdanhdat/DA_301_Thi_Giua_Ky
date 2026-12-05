import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { chromium, type Download, type Page } from "playwright";
import { parseCsv } from "../lib/csv";
import { countCsvDataRows } from "../lib/ui/csv_export";

const ROOT_DIR = process.cwd();
const SCREENSHOT_DIR = path.join(ROOT_DIR, "docs", "e2e");

async function findFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address();
      if (!addr || typeof addr === "string") {
        srv.close(() => reject(new Error("Could not acquire free port")));
        return;
      }
      const port = addr.port;
      srv.close((err) => {
        if (err) reject(err);
        else resolve(port);
      });
    });
  });
}

async function waitForServerReady(baseUrl: string, timeoutMs = 30_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${baseUrl}/api/health`);
      if (res.ok) {
        return;
      }
    } catch {
      // Server still booting
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(`Timed out waiting for Next.js server at ${baseUrl}`);
}

async function stopProcess(proc: ChildProcess): Promise<void> {
  if (proc.exitCode !== null || proc.killed) {
    return;
  }
  await new Promise<void>((resolve) => {
    const timer = setTimeout(() => {
      try {
        proc.kill("SIGKILL");
      } catch {
        // Ignore already exited
      }
      resolve();
    }, 3000);
    proc.once("exit", () => {
      clearTimeout(timer);
      resolve();
    });
    try {
      proc.kill("SIGTERM");
    } catch {
      clearTimeout(timer);
      resolve();
    }
  });
}

async function assertNoBadTokens(page: Page, contextLabel: string): Promise<void> {
  const rawText = await page.evaluate(() => document.body.innerText ?? "");
  // lib/agent.ts & lib/skills/definitions.ts (locked Module 10) use Vietnamese domain phrasing
  // ("trả null", "khác null", "chỉ số null") inside checkpoint/stop-rule descriptions.
  const sanitized =
    contextLabel === "Agent & Report tab"
      ? rawText.replace(/(?:trả|khác|chỉ số) null/g, "")
      : rawText;
  const badMatch = sanitized.match(/\b(?:undefined|NaN|null)\b|\[object Object\]/);
  const idx = badMatch?.index ?? -1;
  const snippet =
    idx >= 0 ? sanitized.slice(Math.max(0, idx - 30), idx + 45).replace(/\s+/g, " ") : "";
  assert.equal(
    badMatch,
    null,
    `Found forbidden UI token "${badMatch?.[0]}" on ${contextLabel} near: "${snippet}"`
  );
}

async function readDownloadText(download: Download, tmpDir: string): Promise<string> {
  const savePath = path.join(tmpDir, `${Date.now()}-${download.suggestedFilename()}`);
  await download.saveAs(savePath);
  return fs.readFileSync(savePath, "utf8");
}

function assertCleanMergedCsv(
  text: string,
  expectedRows: number,
  label: string
): void {
  assert.equal(
    text.startsWith("\uFEFF"),
    true,
    `${label} should begin with UTF-8 BOM`
  );
  assert.equal(
    text.slice(1).includes("\uFEFF"),
    false,
    `${label} must not contain mid-file UTF-8 BOM`
  );
  const actualCount = countCsvDataRows(text);
  assert.equal(
    actualCount,
    expectedRows,
    `${label} data row count mismatch: expected ${expectedRows}, got ${actualCount}`
  );
  const parsed = parseCsv(text);
  assert.equal(
    parsed.rows.length,
    expectedRows,
    `${label} parseCsv row count mismatch: expected ${expectedRows}, got ${parsed.rows.length}`
  );
}

async function runE2e(): Promise<void> {
  const buildIdPath = path.join(ROOT_DIR, ".next", "BUILD_ID");
  if (!fs.existsSync(buildIdPath)) {
    throw new Error("Missing .next/BUILD_ID — run 'npm run build' before 'npm run e2e:ui'.");
  }

  fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "de03-e2e-"));

  const port = await findFreePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  const nextBin = path.join(ROOT_DIR, "node_modules", "next", "dist", "bin", "next");

  const cleanEnv: NodeJS.ProcessEnv = { ...process.env };
  // Guarantee deterministic no-Gemini-key behavior for Scenario (e)
  delete cleanEnv.GEMINI_API_KEY;
  delete cleanEnv.GEMINI_MODEL;

  const server = spawn(
    process.execPath,
    [nextBin, "start", "-H", "127.0.0.1", "-p", String(port)],
    {
      cwd: ROOT_DIR,
      env: cleanEnv,
      stdio: ["ignore", "pipe", "pipe"],
    }
  );

  let serverLogs = "";
  server.stdout?.on("data", (chunk) => {
    serverLogs += chunk.toString();
  });
  server.stderr?.on("data", (chunk) => {
    serverLogs += chunk.toString();
  });

  const hadDebugLog = fs.existsSync(path.join(ROOT_DIR, "debug.log"));
  const browser = await chromium.launch({
    headless: true,
    args: ["--disable-logging"],
  });

  try {
    await waitForServerReady(baseUrl, 30_000);

    const context = await browser.newContext({
      viewport: { width: 1280, height: 900 },
      acceptDownloads: true,
    });
    const page = await context.newPage();

    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    const apiRequests: Array<{ method: string; url: string }> = [];
    const unexpectedHttpErrors: Array<{ url: string; status: number }> = [];
    let expectedUploadPartProbes = 0;

    page.on("console", (msg) => {
      if (msg.type() === "error") {
        consoleErrors.push(msg.text());
      }
    });
    page.on("pageerror", (err) => {
      pageErrors.push(err.message);
    });
    page.on("request", (req) => {
      const reqUrl = new URL(req.url());
      if (reqUrl.pathname.startsWith("/api/")) {
        apiRequests.push({ method: req.method(), url: reqUrl.pathname + reqUrl.search });
      }
    });
    page.on("response", async (res) => {
      const resUrl = new URL(res.url());
      if (!resUrl.pathname.startsWith("/api/")) return;
      if (res.status() >= 400) {
        if (
          resUrl.pathname === "/api/agent/export" &&
          res.request().method() === "POST" &&
          res.status() === 400
        ) {
          try {
            const body = await res.text();
            if (body.includes("INVALID_PART_RANGE")) {
              expectedUploadPartProbes += 1;
              return;
            }
          } catch {
            // Fall through to unexpected
          }
        }
        unexpectedHttpErrors.push({
          url: `${res.request().method()} ${resUrl.pathname}${resUrl.search}`,
          status: res.status(),
        });
      }
    });

    // =========================================================================
    // Scenario (1) + (a): Builtin De_03 -> Run Agent -> Inspect all 4 result tabs
    // =========================================================================
    console.log("1. Opening app & running builtin De_03 pipeline...");
    await page.goto(baseUrl, { waitUntil: "networkidle" });
    await assertNoBadTokens(page, "Overview tab");

    await page.locator("#tab-data").click();
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, "01-data-initial.png"), fullPage: true });

    await page.getByRole("button", { name: "Chạy Agent" }).click();
    await page.locator(".status-chip--done").waitFor({ state: "visible", timeout: 60_000 });
    await assertNoBadTokens(page, "Data tab done");
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, "02-data-done.png"), fullPage: true });

    // Tab Quality
    console.log("2. Checking Quality tab numbers & tables...");
    await page.locator("#tab-quality").click();
    await page.locator("#panel-quality").waitFor({ state: "visible" });
    const qualityText = await page.locator("#panel-quality").innerText();
    for (const token of ["48.480", "45.120", "2.880", "480", "Bảng lý do cách ly", "Thống kê chuẩn hóa trước khi làm sạch"]) {
      assert.ok(qualityText.includes(token), `Quality tab missing expected text: ${token}`);
    }
    await assertNoBadTokens(page, "Quality tab");
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, "03-quality.png"), fullPage: true });

    // Tab EDA
    console.log("3. Checking EDA tab numbers, SVG histogram, correlation, hypotheses...");
    await page.locator("#tab-eda").click();
    await page.locator("#panel-eda").waitFor({ state: "visible" });
    const edaText = await page.locator("#panel-eda").innerText();
    for (const token of ["39.880", "617.500", "15,18%", "Histogram phân bố doanh thu theo khoảng", "Tương quan giữa thời gian giao", "3 giả thuyết mô tả"]) {
      assert.ok(edaText.includes(token), `EDA tab missing expected text: ${token}`);
    }
    const histBox = await page.locator("svg.histogram-svg").boundingBox();
    assert.ok(histBox && histBox.width > 200 && histBox.height > 100, "Histogram SVG not visibly rendered");
    const rectCount = await page.locator("svg.histogram-svg rect").count();
    assert.ok(rectCount >= 5, `Expected histogram SVG bars >= 5, got ${rectCount}`);
    await assertNoBadTokens(page, "EDA tab");
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, "04-eda.png"), fullPage: true });

    // Tab KPI & Chẩn đoán + Scenario (e) AI toggle
    console.log("4. Checking KPI & Diagnosis tab exact numbers & Scenario (e) AI toggle...");
    await page.locator("#tab-kpi").click();
    await page.locator("#panel-kpi").waitFor({ state: "visible" });
    const kpiText = await page.locator("#panel-kpi").innerText();
    for (const token of [
      "8.489.471.127",
      "7.287.347.118",
      "32.418.510.810",
      "-1.202.124.009",
      "-14,16%",
      "5,04%",
      "5,30%",
      "0,3859",
      "Ý nghĩa 5%",
    ]) {
      assert.ok(kpiText.includes(token), `KPI tab missing expected token: ${token}`);
    }
    await assertNoBadTokens(page, "KPI tab rule-based");
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, "05-kpi-rule-based.png"), fullPage: true });

    const aiCheckbox = page.locator("#panel-kpi label.toggle-switch input[type='checkbox']");
    assert.equal(await aiCheckbox.isChecked(), false, "AI toggle must default to OFF");
    await aiCheckbox.check();
    await page.locator("#panel-kpi code", { hasText: "not_configured" }).waitFor({ state: "visible", timeout: 15_000 });
    const kpiAfterAiText = await page.locator("#panel-kpi").innerText();
    assert.ok(
      kpiAfterAiText.includes("not_configured"),
      "AI toggle without key must display not_configured fallback banner"
    );
    assert.ok(
      kpiAfterAiText.includes("8.489.471.127"),
      "Rule-based numbers must remain visible after AI fallback"
    );
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, "06-kpi-ai-no-key.png"), fullPage: true });

    await page.getByRole("button", { name: "Dùng bản rule-based" }).click();
    assert.equal(await aiCheckbox.isChecked(), false, "Toggle must uncheck when switching back to rule-based");
    await assertNoBadTokens(page, "KPI tab after AI fallback switch");

    // Tab Agent & Báo cáo + Scenario (6) HTML Report + 3 CSVs
    console.log("5. Checking Agent & Report tab: skills, STOP_RULES, HTML report, and 3 sequential CSVs...");
    await page.locator("#tab-agent").click();
    await page.locator("#panel-agent").waitFor({ state: "visible" });
    await page
      .locator("#panel-agent table")
      .filter({ hasText: "Mức độ" })
      .filter({ hasText: "CP_GATE1" })
      .waitFor({ state: "visible", timeout: 15_000 });
    await page
      .locator("#panel-agent table")
      .filter({ hasText: "Hành động" })
      .filter({ hasText: "CP_GATE1" })
      .waitFor({ state: "visible", timeout: 15_000 });

    // HTML Report Preview
    await page.getByRole("button", { name: "Xem báo cáo HTML" }).click();
    const iframe = page.locator("iframe.report-iframe");
    await iframe.waitFor({ state: "visible", timeout: 30_000 });
    assert.equal(await iframe.getAttribute("sandbox"), "", "iframe must have sandbox='' attribute");
    const srcdoc = (await iframe.getAttribute("srcdoc")) ?? "";
    const iframeSvgs = srcdoc.match(/<svg[\s>]/g) ?? [];
    assert.equal(iframeSvgs.length, 12, `Expected 12 SVGs in HTML report iframe, got ${iframeSvgs.length}`);
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, "07-agent-report-preview.png"), fullPage: true });

    // HTML Report Download
    const [htmlDownload] = await Promise.all([
      page.waitForEvent("download", { timeout: 30_000 }),
      page.getByRole("button", { name: "Tải báo cáo HTML" }).click(),
    ]);
    const downloadedHtml = await readDownloadText(htmlDownload, tmpDir);
    assert.ok(downloadedHtml.includes("<!DOCTYPE html>"), "Downloaded HTML must have DOCTYPE");
    assert.equal((downloadedHtml.match(/<svg[\s>]/g) ?? []).length, 12, "Downloaded HTML must contain 12 SVGs");

    // Sequential CSV downloads (builtin)
    const csvExpectations: Array<{ label: string; rows: number }> = [
      { label: "Tải CSV 1: clean.csv", rows: 45120 },
      { label: "Tải CSV 2: quarantine.csv", rows: 2880 },
      { label: "Tải CSV 3: duplicates.csv", rows: 480 },
    ];
    for (const item of csvExpectations) {
      const [csvDownload] = await Promise.all([
        page.waitForEvent("download", { timeout: 60_000 }),
        page.getByRole("button", { name: item.label }).click(),
      ]);
      const csvText = await readDownloadText(csvDownload, tmpDir);
      assertCleanMergedCsv(csvText, item.rows, `Builtin ${csvDownload.suggestedFilename()}`);
    }
    await assertNoBadTokens(page, "Agent & Report tab");
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, "08-agent-downloads-done.png"), fullPage: true });

    // =========================================================================
    // Scenario (2): Upload real data_de03/source_A.csv + source_B.csv
    // =========================================================================
    console.log("6. Checking Upload real source_A.csv + source_B.csv flow...");
    await page.locator("#tab-data").click();
    await page.locator('input[name="data-source"][value="upload"]').check();
    await page.locator('input[aria-label="Chọn tệp CSV tải lên"]').setInputFiles([
      path.join(ROOT_DIR, "data_de03", "source_A.csv"),
      path.join(ROOT_DIR, "data_de03", "source_B.csv"),
    ]);

    await page.getByRole("button", { name: "Chạy Agent" }).click();
    await page.locator(".status-chip--done").waitFor({ state: "visible", timeout: 60_000 });
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, "09-upload-done.png"), fullPage: true });

    await page.locator("#tab-kpi").click();
    const uploadKpiText = await page.locator("#panel-kpi").innerText();
    for (const token of ["8.489.471.127", "7.287.347.118", "32.418.510.810", "-1.202.124.009", "0,3859"]) {
      assert.ok(uploadKpiText.includes(token), `Upload KPI mismatch missing ${token}`);
    }

    // Verify upload sequential CSV export works too (duplicates.csv)
    await page.locator("#tab-agent").click();
    const [uploadDupDownload] = await Promise.all([
      page.waitForEvent("download", { timeout: 30_000 }),
      page.getByRole("button", { name: "Tải CSV 3: duplicates.csv" }).click(),
    ]);
    const uploadDupText = await readDownloadText(uploadDupDownload, tmpDir);
    assertCleanMergedCsv(uploadDupText, 480, "Upload duplicates.csv");

    // =========================================================================
    // Scenario (3): Invalid uploads (.txt, 4 files, empty file, space in name) -> 0 API calls
    // =========================================================================
    console.log("7. Checking invalid upload guard (0 /api calls)...");
    await page.locator("#tab-data").click();

    const badTxt = path.join(tmpDir, "invalid.txt");
    const emptyCsv = path.join(tmpDir, "empty.csv");
    const spaceCsv = path.join(tmpDir, "bad name.csv");
    const okCsvs = [1, 2, 3, 4].map((n) => path.join(tmpDir, `ok_${n}.csv`));
    fs.writeFileSync(badTxt, "col\n1\n", "utf8");
    fs.writeFileSync(emptyCsv, "", "utf8");
    fs.writeFileSync(spaceCsv, "col\n1\n", "utf8");
    for (const p of okCsvs) {
      fs.writeFileSync(p, "col\n1\n", "utf8");
    }

    const fileInput = page.locator('input[aria-label="Chọn tệp CSV tải lên"]');
    const invalidBatches: Array<{ label: string; files: string[] }> = [
      { label: ".txt extension", files: [badTxt] },
      { label: "empty csv", files: [emptyCsv] },
      { label: "filename with space", files: [spaceCsv] },
      { label: "4 files (>3)", files: okCsvs },
    ];

    for (const batch of invalidBatches) {
      apiRequests.length = 0;
      await fileInput.setInputFiles(batch.files);
      const alertBox = page.locator("#panel-data [role='alert']");
      await alertBox.waitFor({ state: "visible", timeout: 5_000 });
      await page.getByRole("button", { name: "Chạy Agent" }).click();
      await page.waitForTimeout(200);
      assert.equal(
        apiRequests.length,
        0,
        `Invalid upload (${batch.label}) must trigger 0 /api requests, got ${JSON.stringify(apiRequests)}`
      );
    }
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, "10-upload-validation-error.png"), fullPage: true });

    // =========================================================================
    // Scenario (4): Double-click "Chạy Agent" triggers ONLY 1 POST /api/agent/run
    // =========================================================================
    console.log("8. Checking double-click guard (single POST /api/agent/run)...");
    await page.locator('input[name="data-source"][value="builtin"]').check();
    apiRequests.length = 0;
    const runBtn = page.getByRole("button", { name: "Chạy Agent" });
    await runBtn.evaluate((el) => {
      (el as HTMLButtonElement).click();
      (el as HTMLButtonElement).click();
    });
    await page.locator(".status-chip--done").waitFor({ state: "visible", timeout: 60_000 });
    const agentRunCalls = apiRequests.filter(
      (r) => r.method === "POST" && r.url === "/api/agent/run"
    );
    assert.equal(
      agentRunCalls.length,
      1,
      `Expected exactly 1 POST /api/agent/run on rapid double-click, got ${agentRunCalls.length}`
    );

    // =========================================================================
    // Scenario (5): Mobile 390px viewport overflow check across all tabs
    // =========================================================================
    console.log("9. Checking mobile 390x844 horizontal overflow across all 6 tabs...");
    await page.setViewportSize({ width: 390, height: 844 });
    const tabIds = ["overview", "data", "quality", "eda", "kpi", "agent"] as const;
    for (const tid of tabIds) {
      await page.locator(`#tab-${tid}`).click();
      await page.waitForTimeout(150);
      const overflow = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
      }));
      assert.equal(
        overflow.scrollWidth <= overflow.innerWidth,
        true,
        `Horizontal overflow on mobile 390px at tab "${tid}": scrollWidth=${overflow.scrollWidth} > innerWidth=${overflow.innerWidth}`
      );
      if (tid === "kpi") {
        await page.screenshot({ path: path.join(SCREENSHOT_DIR, "11-mobile-390-kpi.png"), fullPage: true });
      }
      if (tid === "agent") {
        await page.screenshot({ path: path.join(SCREENSHOT_DIR, "12-mobile-390-agent.png"), fullPage: true });
      }
    }

    assert.deepEqual(
      unexpectedHttpErrors,
      [],
      `Unexpected HTTP >= 400 API responses: ${JSON.stringify(unexpectedHttpErrors)}`
    );
    const nonProbeConsoleErrors = consoleErrors.filter(
      (msg) =>
        !(
          expectedUploadPartProbes > 0 &&
          msg.includes("the server responded with a status of 400 (Bad Request)")
        )
    );
    assert.deepEqual(
      nonProbeConsoleErrors,
      [],
      `Unexpected console errors: ${nonProbeConsoleErrors.join("; ")}`
    );
    assert.equal(
      consoleErrors.length <= expectedUploadPartProbes,
      true,
      `Console 400 count (${consoleErrors.length}) exceeded upload part termination probes (${expectedUploadPartProbes})`
    );
    assert.deepEqual(pageErrors, [], `Unexpected uncaught page errors: ${pageErrors.join("; ")}`);
    console.log("ALL E2E CHECKS PASSED (Scenarios 1-6, Checks a-f verified in Chromium)!");
  } catch (err) {
    console.error("E2E FAILED. Server logs:\n", serverLogs);
    throw err;
  } finally {
    await browser.close();
    await stopProcess(server);
    fs.rmSync(tmpDir, { recursive: true, force: true });
    if (!hadDebugLog) {
      fs.rmSync(path.join(ROOT_DIR, "debug.log"), { force: true });
    }
  }
}

runE2e().catch((err) => {
  console.error(err);
  process.exit(1);
});
