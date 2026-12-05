import fs from "node:fs";
import path from "node:path";
import { runReportBundle } from "../lib/report/bundle";
import { buildReportChecks } from "../lib/report/checks";
import { renderReportHtml } from "../lib/report/html";

async function main() {
  const bundle = await runReportBundle({ source: "builtin" }, { useAi: false });
  if (!bundle.ok) {
    throw new Error(
      `SAMPLE_REPORT_STOPPED: Agent dừng tại ${bundle.agent.stoppedAt?.code ?? "UNKNOWN"}`
    );
  }

  const html = renderReportHtml(bundle);
  const checks = buildReportChecks(bundle, html);

  const outPath = path.join(process.cwd(), "docs", "BAO_CAO_MAU.html");
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, html, "utf8");

  const byteSize = Buffer.byteLength(html, "utf8");
  console.log(`[report:sample] Đã ghi ${outPath} (${byteSize} byte)`);
  for (const c of checks) {
    console.log(
      `[${c.passed ? "PASS" : "FAIL"}] ${c.id} - ${c.name}: ${c.detail}`
    );
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
