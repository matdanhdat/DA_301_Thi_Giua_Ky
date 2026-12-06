import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { chromium, type Page } from "playwright";

const ROOT_DIR = process.cwd();
const SCREENSHOT_DIR = path.join(ROOT_DIR, "docs", "e2e");
const STEP_TIMEOUT_MS = 90_000;
const OVERALL_TIMEOUT_MS = 9 * 60 * 1000;

const ALL_TABS = ["overview", "data", "quality", "eda", "kpi", "agent"] as const;

function resolveExternalBaseUrl(): string | null {
  const raw = process.env.BASE_URL?.trim();
  if (!raw) return null;
  const normalized = raw.replace(/\/+$/, "");
  const parsed = new URL(normalized);
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error(`BASE_URL must use http or https protocol, got "${raw}"`);
  }
  return normalized;
}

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
      srv.close((err) => (err ? reject(err) : resolve(port)));
    });
  });
}

async function waitForServerReady(baseUrl: string, timeoutMs = STEP_TIMEOUT_MS): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${baseUrl}/api/health`, {
        signal: AbortSignal.timeout(15_000),
      });
      if (res.ok) return;
    } catch {
      // Server booting
    }
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new Error(`Timed out waiting for server at ${baseUrl}`);
}

async function stopProcess(proc: ChildProcess): Promise<void> {
  if (proc.exitCode !== null || proc.killed) return;
  await new Promise<void>((resolve) => {
    const timer = setTimeout(() => {
      try {
        proc.kill("SIGKILL");
      } catch {
        // Ignore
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

async function assertCleanView(page: Page, widthLabel: string, tabId: string): Promise<void> {
  const audit = await page.evaluate((currentTab) => {
    const scrollW = document.documentElement.scrollWidth;
    const innerW = window.innerWidth;

    const rawText = document.body.innerText ?? "";
    const sanitized =
      currentTab === "agent"
        ? rawText.replace(/(?:trả|khác|chỉ số) null/g, "")
        : rawText;
    const badMatch = sanitized.match(/\b(?:undefined|NaN|null)\b|\[object Object\]/);

    const semanticSvgs = Array.from(
      document.querySelectorAll('svg[role="img"], svg:not([aria-hidden="true"])')
    );
    const untitledSvgs = semanticSvgs.filter((svg) => {
      const titleEl = svg.querySelector("title");
      return !titleEl || !titleEl.textContent?.trim();
    }).length;

    const buttons = Array.from(document.querySelectorAll("button")).filter(
      (btn) => btn.offsetParent !== null
    );
    const smallButtons = buttons
      .map((b) => ({
        text: (b.innerText || b.getAttribute("aria-label") || "").trim().slice(0, 30),
        h: Math.round(b.getBoundingClientRect().height),
      }))
      .filter((x) => x.h > 0 && x.h < 42);

    const h1 = document.querySelector(".brand-title") as HTMLElement | null;
    const sb = document.querySelector(".app-sidebar") as HTMLElement | null;
    const headerUncovered =
      window.innerWidth > 768 ||
      !h1 ||
      !sb ||
      h1.getBoundingClientRect().top >= sb.getBoundingClientRect().bottom - 2;

    return {
      scrollW,
      innerW,
      badToken: badMatch ? badMatch[0] : null,
      untitledSvgs,
      smallButtons,
      headerUncovered,
    };
  }, tabId);

  assert.equal(
    audit.scrollW <= audit.innerW,
    true,
    `Horizontal overflow at ${widthLabel} on tab "${tabId}": scrollW=${audit.scrollW} > innerW=${audit.innerW}`
  );
  assert.equal(
    audit.headerUncovered,
    true,
    `Mobile header h1 covered by sidebar at ${widthLabel} on tab "${tabId}"`
  );
  assert.equal(
    audit.badToken,
    null,
    `Forbidden token "${audit.badToken}" at ${widthLabel} on tab "${tabId}"`
  );
  assert.equal(
    audit.untitledSvgs,
    0,
    `Found ${audit.untitledSvgs} untitled semantic SVGs at ${widthLabel} on tab "${tabId}"`
  );
  assert.deepEqual(
    audit.smallButtons,
    [],
    `Buttons < 44px touch target at ${widthLabel} on tab "${tabId}": ${JSON.stringify(audit.smallButtons)}`
  );
}

async function run(): Promise<void> {
  const externalBaseUrl = resolveExternalBaseUrl();
  if (!externalBaseUrl) {
    const buildIdPath = path.join(ROOT_DIR, ".next", "BUILD_ID");
    if (!fs.existsSync(buildIdPath)) {
      throw new Error("Missing .next/BUILD_ID — run 'npm run build' before 'npm run e2e:visual'.");
    }
  }

  fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
  const hadDebugLog = fs.existsSync(path.join(ROOT_DIR, "debug.log"));

  let baseUrl: string;
  let server: ChildProcess | null = null;
  let serverLogs = "";

  if (externalBaseUrl) {
    baseUrl = externalBaseUrl;
    console.log(`Using external BASE_URL=${baseUrl}`);
  } else {
    const port = await findFreePort();
    baseUrl = `http://127.0.0.1:${port}`;
    const nextBin = path.join(ROOT_DIR, "node_modules", "next", "dist", "bin", "next");
    server = spawn(process.execPath, [nextBin, "start", "-H", "127.0.0.1", "-p", String(port)], {
      cwd: ROOT_DIR,
      env: process.env,
      stdio: ["ignore", "pipe", "pipe"],
    });
    server.stdout?.on("data", (c) => {
      serverLogs += c.toString();
    });
    server.stderr?.on("data", (c) => {
      serverLogs += c.toString();
    });
  }

  const browser = await chromium.launch({
    headless: true,
    args: ["--disable-logging"],
  });

  let overallTimer: ReturnType<typeof setTimeout> | undefined;
  const overallPromise = new Promise<never>((_, reject) => {
    overallTimer = setTimeout(
      () => reject(new Error(`TIMEOUT: e2e:visual exceeded ${OVERALL_TIMEOUT_MS}ms`)),
      OVERALL_TIMEOUT_MS
    );
  });

  try {
    await Promise.race([
      (async () => {
        await waitForServerReady(baseUrl, STEP_TIMEOUT_MS);
        const context = await browser.newContext({
          viewport: { width: 1280, height: 900 },
          acceptDownloads: true,
        });
        const page = await context.newPage();
        page.setDefaultTimeout(STEP_TIMEOUT_MS);

        const consoleErrors: string[] = [];
        const pageErrors: string[] = [];
        const httpErrors: string[] = [];

        page.on("console", (msg) => {
          if (msg.type() === "error") consoleErrors.push(msg.text());
        });
        page.on("pageerror", (err) => {
          pageErrors.push(err.message);
        });
        page.on("response", (res) => {
          if (res.status() >= 400) {
            httpErrors.push(`${res.status()} ${res.url()}`);
          }
        });

        // Step 1: Overview checks + run built-in De_03
        let t = performance.now();
        await page.goto(baseUrl, { waitUntil: "networkidle", timeout: STEP_TIMEOUT_MS });
        await page.locator("#panel-overview").waitFor({ state: "visible", timeout: STEP_TIMEOUT_MS });
        await page.waitForTimeout(180);

        const overviewText = await page.locator("#panel-overview").innerText({ timeout: STEP_TIMEOUT_MS });
        for (const token of [
          "Khám phá dữ liệu. Kiến tạo quyết định.",
          "Bắt đầu",
          "Xem hướng dẫn nhanh",
          "Câu hỏi trung tâm của đề",
          "Khu vực/kênh/ngành hàng nào giải thích thay đổi doanh thu ghi nhận và tỷ lệ hàng trả lại từ Q3 sang Q4 năm 2025?",
        ]) {
          assert.ok(overviewText.includes(token), `Overview missing "${token}"`);
        }

        await page.getByRole("button", { name: "Xem hướng dẫn nhanh" }).click({ timeout: STEP_TIMEOUT_MS });
        await page.waitForTimeout(250);
        await page.getByRole("button", { name: "Bắt đầu" }).click({ timeout: STEP_TIMEOUT_MS });
        await page.locator("#panel-data").waitFor({ state: "visible", timeout: STEP_TIMEOUT_MS });
        await page.getByRole("button", { name: "Chạy Agent" }).click({ timeout: STEP_TIMEOUT_MS });
        await page.locator(".status-chip--done").waitFor({ state: "visible", timeout: STEP_TIMEOUT_MS });
        console.log(`  [PASS] Overview & De_03 execution (${((performance.now() - t) / 1000).toFixed(2)}s)`);

        // Step 2: 1280px captures across all 6 tabs + KPI / header / toast checks
        t = performance.now();
        for (const tabId of ALL_TABS) {
          await page.locator(`#tab-${tabId}`).click({ timeout: STEP_TIMEOUT_MS });
          await page.locator(`#panel-${tabId}`).waitFor({ state: "visible", timeout: STEP_TIMEOUT_MS });
          await page.waitForTimeout(180);
          await assertCleanView(page, "1280px", tabId);

          if (tabId === "kpi") {
            const chartCardCount = await page.locator("#panel-kpi .chart-card").count();
            assert.ok(chartCardCount >= 4, `Expected >= 4 chart cards in KPI tab, got ${chartCardCount}`);
            const kpiText = await page.locator("#panel-kpi").innerText({ timeout: STEP_TIMEOUT_MS });
            assert.ok(kpiText.includes("Kết luận điều hành"), "Missing executive summary card");
            assert.ok(
              kpiText.includes("Bản phân tích theo luật") || kpiText.includes("AI viết lại"),
              "Missing executive summary provenance chip"
            );
            assert.ok(kpiText.includes("Nguồn: bảng phân rã theo kênh"), "Missing Donut caption");
            const donutText = await page.locator('#panel-kpi svg[role="img"]').nth(3).textContent();
            assert.ok(donutText?.includes("7,29 tỷ"), `Donut center mismatch: ${donutText}`);
          }

          if (tabId === "agent") {
            const [dl] = await Promise.all([
              page.waitForEvent("download", { timeout: STEP_TIMEOUT_MS }),
              page.getByRole("button", { name: "Tải báo cáo HTML" }).click({ timeout: STEP_TIMEOUT_MS }),
            ]);
            assert.ok(dl.suggestedFilename().endsWith(".html"));
            await page.locator(".toast-banner").waitFor({ state: "visible", timeout: 10_000 });
            const toastTxt = await page.locator(".toast-banner").innerText();
            assert.ok(toastTxt.includes("Đã tải báo cáo HTML"), `Unexpected toast text: ${toastTxt}`);
            await page.locator(".toast-close-btn").click({ timeout: 5_000 });
          }

          await page.evaluate(() => window.scrollTo(0, 0));
          await page.waitForTimeout(100);
          await page.screenshot({
            path: path.join(SCREENSHOT_DIR, `m17-1280-${tabId}.png`),
            fullPage: true,
            timeout: STEP_TIMEOUT_MS,
          });
        }
        console.log(`  [PASS] 1280px 6 tabs visual audit + captures (${((performance.now() - t) / 1000).toFixed(2)}s)`);

        // Step 3: 1920px captures across all 6 tabs
        t = performance.now();
        await page.setViewportSize({ width: 1920, height: 1080 });
        for (const tabId of ALL_TABS) {
          await page.locator(`#tab-${tabId}`).click({ timeout: STEP_TIMEOUT_MS });
          await page.locator(`#panel-${tabId}`).waitFor({ state: "visible", timeout: STEP_TIMEOUT_MS });
          await page.waitForTimeout(180);
          await assertCleanView(page, "1920px", tabId);
          await page.evaluate(() => window.scrollTo(0, 0));
          await page.waitForTimeout(100);
          await page.screenshot({
            path: path.join(SCREENSHOT_DIR, `m17-1920-${tabId}.png`),
            fullPage: true,
            timeout: STEP_TIMEOUT_MS,
          });
        }
        console.log(`  [PASS] 1920px 6 tabs visual audit + captures (${((performance.now() - t) / 1000).toFixed(2)}s)`);

        // Step 4: 768px responsive layout checks (1-col KPI cards, mobile tab scroll indicator, no overflow)
        t = performance.now();
        await page.setViewportSize({ width: 768, height: 1024 });
        for (const tabId of ALL_TABS) {
          await page.locator(`#tab-${tabId}`).click({ timeout: STEP_TIMEOUT_MS });
          await page.locator(`#panel-${tabId}`).waitFor({ state: "visible", timeout: STEP_TIMEOUT_MS });
          await page.waitForTimeout(180);
          await assertCleanView(page, "768px", tabId);
          if (tabId === "kpi") {
            const firstTwoLefts = await page.evaluate(() => {
              const cards = Array.from(document.querySelectorAll("#panel-kpi .kpi-highlight-card"));
              return cards.slice(0, 2).map((c) => Math.round(c.getBoundingClientRect().left));
            });
            assert.equal(
              firstTwoLefts.length === 2 && firstTwoLefts[0] === firstTwoLefts[1],
              true,
              `KPI highlight cards must stack in 1 column at 768px: lefts=${JSON.stringify(firstTwoLefts)}`
            );
          }
        }
        console.log(`  [PASS] 768px responsive & 1-col KPI check (${((performance.now() - t) / 1000).toFixed(2)}s)`);

        // Step 5: 390px mobile overflow checks (all 6 tabs) & captures for KPI, Overview, Data
        t = performance.now();
        await page.setViewportSize({ width: 390, height: 844 });
        const mobileCaptures = new Set<string>(["overview", "data", "kpi"]);
        for (const tabId of ALL_TABS) {
          await page.locator(`#tab-${tabId}`).click({ timeout: STEP_TIMEOUT_MS });
          await page.locator(`#panel-${tabId}`).waitFor({ state: "visible", timeout: STEP_TIMEOUT_MS });
          await page.evaluate(() => window.scrollTo(0, 0));
          await page.waitForTimeout(220);
          await assertCleanView(page, "390px", tabId);
          if (mobileCaptures.has(tabId)) {
            await page.screenshot({
              path: path.join(SCREENSHOT_DIR, `m17-390-${tabId}.png`),
              fullPage: true,
              timeout: STEP_TIMEOUT_MS,
            });
          }
        }
        console.log(`  [PASS] 390px mobile overflow & captures (${((performance.now() - t) / 1000).toFixed(2)}s)`);

        assert.deepEqual(consoleErrors, [], `Console errors: ${consoleErrors.join("; ")}`);
        assert.deepEqual(pageErrors, [], `Page errors: ${pageErrors.join("; ")}`);
        assert.deepEqual(httpErrors, [], `HTTP >= 400 errors: ${httpErrors.join("; ")}`);
        console.log("  [PASS] Zero console, page, or HTTP errors");
      })(),
      overallPromise,
    ]);
  } catch (err) {
    if (serverLogs) {
      console.error("Server logs tail:\n", serverLogs.slice(-1500));
    }
    throw err;
  } finally {
    if (overallTimer !== undefined) clearTimeout(overallTimer);
    await browser.close();
    if (server) {
      await stopProcess(server);
    }
    if (!hadDebugLog && fs.existsSync(path.join(ROOT_DIR, "debug.log"))) {
      fs.unlinkSync(path.join(ROOT_DIR, "debug.log"));
    }
  }
}

run().catch((err) => {
  console.error("E2E_VISUAL_FAILED:", err);
  process.exit(1);
});
