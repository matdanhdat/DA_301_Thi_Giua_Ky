import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { GET } from "../app/api/agent/skills/route";
import {
  KPI_DEFINITIONS,
  SKILLS,
  STOP_RULES,
} from "../lib/skills/definitions";

test("(1) SKILLS has exactly 4 skills in exact order with required metadata and valid dependencies", () => {
  assert.equal(SKILLS.length, 4);
  assert.deepEqual(
    SKILLS.map((s) => s.id),
    [
      "skill_data_preparation",
      "skill_eda",
      "skill_kpi",
      "skill_diagnosis",
    ]
  );

  const validIds = new Set<string>(SKILLS.map((s) => s.id));
  for (const skill of SKILLS) {
    assert.ok(skill.name.trim().length > 0);
    assert.ok(skill.goal.trim().length > 0);
    assert.ok(skill.inputs.length > 0);
    assert.ok(skill.outputs.length > 0);
    assert.ok(skill.howToCall.trim().length > 0);
    assert.ok(skill.modules.length > 0);
    assert.ok(skill.checks.length >= 2);
    for (const dep of skill.dependsOn) {
      assert.ok(validIds.has(dep), `Invalid dependsOn reference: ${dep}`);
    }
  }
});

test("(2) KPI_DEFINITIONS has exact 6 IDs with all non-empty required dictionary fields", () => {
  assert.equal(KPI_DEFINITIONS.length, 6);
  assert.deepEqual(
    KPI_DEFINITIONS.map((k) => k.id),
    [
      "revenue",
      "grossProfit",
      "grossMargin",
      "aov",
      "targetAttainment",
      "returnRate",
    ]
  );

  for (const kpi of KPI_DEFINITIONS) {
    assert.ok(kpi.name.trim().length > 0);
    assert.ok(kpi.formula.trim().length > 0);
    assert.ok(kpi.unit.trim().length > 0);
    assert.ok(kpi.dataLevel.trim().length > 0);
    assert.ok(kpi.numerator.trim().length > 0);
    assert.ok(kpi.denominator.trim().length > 0);
    assert.ok(kpi.zeroDenominator.trim().length > 0);
    assert.ok(kpi.meaning.trim().length > 0);
  }
});

test("(3) at least 3 blocker checks have stopsAgent = true and match STOP_RULES", () => {
  const blockerStops = SKILLS.flatMap((s) => s.checks).filter(
    (c) => c.severity === "blocker" && c.stopsAgent
  );
  assert.ok(blockerStops.length >= 3);
  assert.equal(
    STOP_RULES.filter((r) => r.action === "STOP").length,
    blockerStops.length
  );
  assert.equal(
    STOP_RULES.length,
    SKILLS.reduce((acc, s) => acc + s.checks.length, 0)
  );
});

test("(4) scripts/gen_skill_docs.ts generates all skills/*.md and docs/AGENT_ARCHITECTURE.md with required sections", () => {
  const tsxBin =
    process.platform === "win32"
      ? path.join(process.cwd(), "node_modules", ".bin", "tsx.cmd")
      : path.join(process.cwd(), "node_modules", ".bin", "tsx");

  execFileSync(
    tsxBin,
    [path.join(process.cwd(), "scripts", "gen_skill_docs.ts")],
    {
      cwd: process.cwd(),
      shell: process.platform === "win32",
      stdio: "pipe",
    }
  );

  const requiredHeadings = [
    "## Mục tiêu",
    "## Đầu vào",
    "## Đầu ra",
    "## Cách gọi",
    "## Điều kiện kiểm tra",
    "## Phụ thuộc",
    "## Module sử dụng",
  ];

  for (const skill of SKILLS) {
    const skillPath = path.join(process.cwd(), "skills", `${skill.id}.md`);
    assert.ok(fs.existsSync(skillPath), `Missing ${skillPath}`);
    const content = fs.readFileSync(skillPath, "utf8");
    assert.ok(content.includes(`# ${skill.name}`));
    for (const h of requiredHeadings) {
      assert.ok(content.includes(h), `Missing heading ${h} in ${skill.id}.md`);
    }
  }

  const archPath = path.join(process.cwd(), "docs", "AGENT_ARCHITECTURE.md");
  assert.ok(fs.existsSync(archPath));
  const arch = fs.readFileSync(archPath, "utf8");
  assert.ok(arch.includes("mermaid"));
  for (const skill of SKILLS) {
    assert.ok(arch.includes(skill.id), `Architecture missing ${skill.id}`);
    for (const chk of skill.checks) {
      assert.ok(arch.includes(chk.id), `Architecture missing check ${chk.id}`);
    }
  }
  assert.ok(arch.includes("Phân công thành viên"));
  assert.ok(arch.includes("(điền tên)"));
});

test("(5) GET /api/agent/skills returns 200 with exact SKILLS, KPI_DEFINITIONS, and STOP_RULES", async () => {
  const res = await GET();
  assert.equal(res.status, 200);
  const json = await res.json();
  assert.deepEqual(json.skills, SKILLS);
  assert.deepEqual(json.kpiDefinitions, KPI_DEFINITIONS);
  assert.deepEqual(json.stopRules, STOP_RULES);
});
