import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { buildChannelQ4DonutChart } from "../components/chartBuilders";
import { runAgent, type SkillDiagnosisOutput } from "../lib/agent";
import { fmtPct } from "../lib/format_vi";
import type { DecomposeResult } from "../lib/ui/types";

test("1. buildChannelQ4DonutChart renders exact Q4 channel shares and center total from real De_03 agent output", async () => {
  const res = await runAgent({ source: "builtin" });
  assert.equal(res.status, "completed");
  const diag = res.steps[3].output as SkillDiagnosisOutput;
  const ch = diag.decomposition.channel as unknown as DecomposeResult;

  const svg = buildChannelQ4DonutChart(ch);
  assert.ok(svg && svg.startsWith("<svg "));
  assert.ok(svg.includes('role="img"'));
  assert.ok(/<title id="[^"]+">Cơ cấu doanh thu Q4 theo kênh<\/title>/.test(svg));
  assert.ok(/<desc id="[^"]+">[\s\S]+<\/desc>/.test(svg));
  assert.ok(svg.includes("7,29 tỷ"), "Donut center must show 7,29 tỷ");
  for (const g of ch.groups) {
    assert.ok(svg.includes(g.group), `Donut must include ${g.group}`);
    assert.ok(
      svg.includes(fmtPct(g.q4Revenue / ch.totalQ4)),
      `Donut missing exact Q4 share for ${g.group}`
    );
  }
  assert.equal(/\b(?:undefined|NaN|null)\b|\[object Object\]/.test(svg), false);
});

test("2. buildChannelQ4DonutChart degrades cleanly to null on missing/zero/non-comparable data", () => {
  assert.equal(buildChannelQ4DonutChart(null), null);
  assert.equal(buildChannelQ4DonutChart(undefined), null);
  assert.equal(
    buildChannelQ4DonutChart({
      dimension: "channel",
      comparable: false,
      message: null,
      totalQ3: 0,
      totalQ4: 0,
      totalDelta: 0,
      pctChangeTotal: null,
      groups: [],
    }),
    null
  );
  assert.equal(
    buildChannelQ4DonutChart({
      dimension: "channel",
      comparable: true,
      message: null,
      totalQ3: 100,
      totalQ4: 0,
      totalDelta: -100,
      pctChangeTotal: -1,
      groups: [
        {
          group: "DIRECT",
          q3Revenue: 100,
          q4Revenue: 0,
          delta: -100,
          pctChange: -1,
          shareOfTotalDelta: 1,
          rank: 1,
        },
      ],
    }),
    null
  );
});

test("3. Module 17 UI source markers (Overview, KPI Executive Summary, Agent toasts, Dynamic Header)", () => {
  const overviewSrc = fs.readFileSync(
    path.join(process.cwd(), "components", "OverviewTab.tsx"),
    "utf8"
  );
  assert.ok(overviewSrc.includes("Xem hướng dẫn nhanh"));
  assert.ok(overviewSrc.includes("Câu hỏi trung tâm của đề"));
  assert.ok(
    overviewSrc.includes(
      "Khu vực/kênh/ngành hàng nào giải thích thay đổi doanh thu ghi nhận và"
    )
  );

  const kpiSrc = fs.readFileSync(
    path.join(process.cwd(), "components", "KpiDiagnosisTab.tsx"),
    "utf8"
  );
  assert.ok(kpiSrc.includes("Kết luận điều hành"));
  assert.ok(kpiSrc.includes("Bản phân tích theo luật"));
  assert.ok(kpiSrc.includes("AI viết lại"));
  assert.ok(kpiSrc.includes("Nguồn: bảng phân rã theo kênh"));

  const agentSrc = fs.readFileSync(
    path.join(process.cwd(), "components", "AgentReportTab.tsx"),
    "utf8"
  );
  assert.ok(agentSrc.includes("Đã tải CSV xong"));
  assert.ok(agentSrc.includes("Đã tải báo cáo HTML"));

  const pageSrc = fs.readFileSync(
    path.join(process.cwd(), "app", "page.tsx"),
    "utf8"
  );
  assert.ok(pageSrc.includes("header-breadcrumb"));
  assert.ok(pageSrc.includes("toast-banner"));
});
