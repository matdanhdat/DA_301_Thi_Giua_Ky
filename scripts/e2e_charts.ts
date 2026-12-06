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

async function assertNoBadTokens(page: Page, scopeSelector: string, label: string): Promise<void> {
  const text = await page.locator(scopeSelector).innerText({ timeout: STEP_TIMEOUT_MS });
  const bad = text.match(/\b(?:undefined|NaN|null)\b|\[object Object\]/);
  assert.equal(
    bad,
    null,
    `Found forbidden text token "${bad?.[0]}" in ${label}`
  );
}

async function run(): Promise<void> {
  const externalBaseUrl = resolveExternalBaseUrl();
  if (!externalBaseUrl) {
    const buildIdPath = path.join(ROOT_DIR, ".next", "BUILD_ID");
    if (!fs.existsSync(buildIdPath)) {
      throw new Error("Missing .next/BUILD_ID — run 'npm run build' before 'npm run e2e:charts'.");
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
      () => reject(new Error(`TIMEOUT: e2e:charts exceeded ${OVERALL_TIMEOUT_MS}ms`)),
      OVERALL_TIMEOUT_MS
    );
  });

  try {
    await Promise.race([
      (async () => {
        await waitForServerReady(baseUrl, STEP_TIMEOUT_MS);
        const context = await browser.newContext({
          viewport: { width: 1280, height: 900 },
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

        // Step 1: Data tab idle guide & layout alignment checks (1280px & 1920px)
        const t0 = performance.now();
        await page.goto(baseUrl, { waitUntil: "networkidle", timeout: STEP_TIMEOUT_MS });
        await page.locator("#tab-data").click({ timeout: STEP_TIMEOUT_MS });
        await page.locator("#panel-data").waitFor({ state: "visible", timeout: STEP_TIMEOUT_MS });

        const idleText = await page.locator("#panel-data").innerText({ timeout: STEP_TIMEOUT_MS });
        for (const token of ["Chọn nguồn", "Chạy Agent", "Xem kết quả ở các tab"]) {
          assert.ok(idleText.includes(token), `Idle guide missing "${token}"`);
        }

        const layout1280 = await page.evaluate(() => {
          const sidebar = document.querySelector(".app-sidebar") as HTMLElement | null;
          const footer = document.querySelector(".app-footer") as HTMLElement | null;
          const title = document.querySelector(".brand-title") as HTMLElement | null;
          const card = document.querySelector("#panel-data .card") as HTMLElement | null;
          const headerStyle = title ? getComputedStyle(title) : null;
          const sidebarStyle = sidebar ? getComputedStyle(sidebar) : null;
          const footerStyle = footer ? getComputedStyle(footer) : null;
          return {
            sidebarPos: sidebarStyle?.position ?? "",
            sidebarHeight: sidebar?.getBoundingClientRect().height ?? 0,
            viewportH: window.innerHeight,
            footerBorderTop: footerStyle?.borderTopWidth ?? "",
            footerBottom: footer?.getBoundingClientRect().bottom ?? 0,
            titleLeft: title?.getBoundingClientRect().left ?? 0,
            cardLeft: card?.getBoundingClientRect().left ?? 0,
            headerTag: headerStyle?.fontWeight ?? "",
          };
        });
        assert.equal(layout1280.sidebarPos, "sticky", "Desktop sidebar must use sticky positioning");
        assert.ok(
          layout1280.sidebarHeight >= layout1280.viewportH - 2,
          `Sidebar height ${layout1280.sidebarHeight} must span viewport height ${layout1280.viewportH}`
        );
        assert.equal(layout1280.footerBorderTop, "0px", "Footer must not have border-top line");
        assert.ok(
          Math.abs(layout1280.titleLeft - layout1280.cardLeft) <= 2,
          `Header left (${layout1280.titleLeft}) and content card left (${layout1280.cardLeft}) must align at 1280px`
        );

        await page.screenshot({
          path: path.join(SCREENSHOT_DIR, "m16-1280-data.png"),
          fullPage: true,
          timeout: STEP_TIMEOUT_MS,
        });

        // Verify wide viewport (1920px) header-to-card alignment too
        await page.setViewportSize({ width: 1920, height: 1080 });
        await page.waitForTimeout(100);
        const align1920 = await page.evaluate(() => {
          const title = document.querySelector(".brand-title") as HTMLElement | null;
          const card = document.querySelector("#panel-data .card") as HTMLElement | null;
          return {
            titleLeft: title?.getBoundingClientRect().left ?? 0,
            cardLeft: card?.getBoundingClientRect().left ?? 0,
            cardRight: card?.getBoundingClientRect().right ?? 0,
            headerInnerRight:
              (document.querySelector(".header-inner") as HTMLElement | null)?.getBoundingClientRect().right ?? 0,
          };
        });
        assert.ok(
          Math.abs(align1920.titleLeft - align1920.cardLeft) <= 2,
          `Header left (${align1920.titleLeft}) and card left (${align1920.cardLeft}) must align at 1920px`
        );
        await page.setViewportSize({ width: 1280, height: 900 });
        console.log(`  [PASS] Data idle guide & layout alignment (${((performance.now() - t0) / 1000).toFixed(2)}s)`);

        // Step 2: Run Agent on De_03
        const t1 = performance.now();
        await page.getByRole("button", { name: "Chạy Agent" }).click({ timeout: STEP_TIMEOUT_MS });
        await page.locator(".status-chip--done").waitFor({ state: "visible", timeout: STEP_TIMEOUT_MS });
        await page.screenshot({
          path: path.join(SCREENSHOT_DIR, "m16-1280-data-done.png"),
          fullPage: true,
          timeout: STEP_TIMEOUT_MS,
        });
        console.log(`  [PASS] Agent run completed (${((performance.now() - t1) / 1000).toFixed(2)}s)`);

        // Step 3: KPI tab charts (>= 4 svg[role="img"], C1 shows 8,49 and 7,29, sticky sidebar while scrolling)
        const t2 = performance.now();
        await page.locator("#tab-kpi").click({ timeout: STEP_TIMEOUT_MS });
        await page.locator("#panel-kpi").waitFor({ state: "visible", timeout: STEP_TIMEOUT_MS });

        const kpiSvgs = page.locator('#panel-kpi svg[role="img"]');
        const kpiSvgCount = await kpiSvgs.count();
        assert.ok(kpiSvgCount >= 4, `Expected >= 4 SVG charts in KPI tab, got ${kpiSvgCount}`);
        for (let i = 0; i < kpiSvgCount; i++) {
          const box = await kpiSvgs.nth(i).boundingBox({ timeout: STEP_TIMEOUT_MS });
          assert.ok(box && box.width > 200 && box.height > 100, `KPI SVG #${i} collapsed`);
          const svgHtml = await kpiSvgs.nth(i).innerHTML();
          assert.equal(/\b(?:undefined|NaN|null)\b/.test(svgHtml), false, `KPI SVG #${i} has invalid token`);
        }

        const c1Text = (await kpiSvgs.first().textContent({ timeout: STEP_TIMEOUT_MS })) ?? "";
        assert.ok(c1Text.includes("8,49"), `C1 chart missing Q3 label "8,49": ${c1Text}`);
        assert.ok(c1Text.includes("7,29"), `C1 chart missing Q4 label "7,29": ${c1Text}`);
        assert.equal(c1Text.includes("n/a"), false, "C1 chart must not display n/a");

        await assertNoBadTokens(page, "#panel-kpi", "KPI tab");

        // Verify sticky sidebar remains pinned at top=0 after scrolling 1000px
        await page.evaluate(() => window.scrollTo(0, 1000));
        await page.waitForTimeout(100);
        const stickyCheck = await page.evaluate(() => {
          const sb = document.querySelector(".app-sidebar") as HTMLElement | null;
          return {
            scrollY: window.scrollY,
            top: sb?.getBoundingClientRect().top ?? -1,
            height: sb?.getBoundingClientRect().height ?? 0,
            viewportH: window.innerHeight,
          };
        });
        assert.ok(stickyCheck.scrollY > 500, "Page must scroll down");
        assert.ok(Math.abs(stickyCheck.top) <= 2, `Sticky sidebar top expected ~0, got ${stickyCheck.top}`);
        assert.ok(
          stickyCheck.height >= stickyCheck.viewportH - 2,
          `Sticky sidebar height ${stickyCheck.height} < viewport ${stickyCheck.viewportH}`
        );
        await page.evaluate(() => window.scrollTo(0, 0));

        await page.screenshot({
          path: path.join(SCREENSHOT_DIR, "m16-1280-kpi.png"),
          fullPage: true,
          timeout: STEP_TIMEOUT_MS,
        });
        console.log(`  [PASS] KPI charts (${kpiSvgCount} SVGs, C1=8,49/7,29, sticky verified) (${((performance.now() - t2) / 1000).toFixed(2)}s)`);

        // Step 4: EDA tab charts (>= 2 svg[role="img"]: Histogram + C2 12-month line chart)
        const t3 = performance.now();
        await page.locator("#tab-eda").click({ timeout: STEP_TIMEOUT_MS });
        await page.locator("#panel-eda").waitFor({ state: "visible", timeout: STEP_TIMEOUT_MS });

        const edaSvgs = page.locator('#panel-eda svg[role="img"]');
        const edaSvgCount = await edaSvgs.count();
        assert.ok(edaSvgCount >= 2, `Expected >= 2 SVG charts in EDA tab, got ${edaSvgCount}`);
        for (let i = 0; i < edaSvgCount; i++) {
          const box = await edaSvgs.nth(i).boundingBox({ timeout: STEP_TIMEOUT_MS });
          assert.ok(box && box.width > 200 && box.height > 100, `EDA SVG #${i} collapsed`);
        }

        const histText =
          (await page
            .locator("#panel-eda svg.histogram-svg")
            .textContent({ timeout: STEP_TIMEOUT_MS })) ?? "";
        assert.ok(histText.includes("[0, 250k)"), "Histogram missing x-axis bin range [0, 250k)");
        assert.ok(histText.includes("Khoảng giá trị"), "Histogram missing X axis title");
        const c2Text = (await edaSvgs.nth(1).textContent({ timeout: STEP_TIMEOUT_MS })) ?? "";
        assert.ok(c2Text.includes("2025-01") && c2Text.includes("2025-12"), "C2 line chart missing month labels");
        await assertNoBadTokens(page, "#panel-eda", "EDA tab");

        await page.screenshot({
          path: path.join(SCREENSHOT_DIR, "m16-1280-eda.png"),
          fullPage: true,
          timeout: STEP_TIMEOUT_MS,
        });
        console.log(`  [PASS] EDA charts (${edaSvgCount} SVGs: Histogram + C2) (${((performance.now() - t3) / 1000).toFixed(2)}s)`);

        // Step 5: Mobile 390px overflow + chart rendering + screenshots (Data, EDA, KPI)
        const t4 = performance.now();
        await page.setViewportSize({ width: 390, height: 844 });
        for (const tab of [
          { id: "data", panel: "#panel-data", file: "m16-390-data.png" },
          { id: "eda", panel: "#panel-eda", file: "m16-390-eda.png" },
          { id: "kpi", panel: "#panel-kpi", file: "m16-390-kpi.png" },
        ]) {
          await page.locator(`#tab-${tab.id}`).click({ timeout: STEP_TIMEOUT_MS });
          await page.locator(tab.panel).waitFor({ state: "visible", timeout: STEP_TIMEOUT_MS });
          await page.waitForTimeout(150);
          const ov = await page.evaluate(() => ({
            scrollWidth: document.documentElement.scrollWidth,
            innerWidth: window.innerWidth,
          }));
          assert.equal(
            ov.scrollWidth <= ov.innerWidth,
            true,
            `390px horizontal overflow on ${tab.id}: scrollWidth=${ov.scrollWidth} > innerWidth=${ov.innerWidth}`
          );
          await page.screenshot({
            path: path.join(SCREENSHOT_DIR, tab.file),
            fullPage: true,
            timeout: STEP_TIMEOUT_MS,
          });
        }
        console.log(`  [PASS] Mobile 390px zero overflow & screenshots (${((performance.now() - t4) / 1000).toFixed(2)}s)`);

        // Step 6: Console / HTTP / Page error invariants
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
  console.error("E2E_CHARTS_FAILED:", err);
  process.exit(1);
});
