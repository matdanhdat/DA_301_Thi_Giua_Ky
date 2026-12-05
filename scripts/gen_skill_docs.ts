import fs from "node:fs";
import path from "node:path";
import {
  KPI_DEFINITIONS,
  type SkillDefinition,
  SKILLS,
  STOP_RULES,
} from "../lib/skills/definitions";

function sanitizeCell(value: string): string {
  return value.replace(/\|/g, "\\|").replace(/\r?\n/g, " ");
}

function renderSkillMarkdown(skill: SkillDefinition): string {
  const checkRows = skill.checks.map(
    (chk) =>
      `| ${sanitizeCell(chk.id)} | ${sanitizeCell(chk.name)} | ${chk.severity} | ${chk.stopsAgent ? "Có (DỪNG)" : "Không (TIẾP TỤC)"} | ${sanitizeCell(chk.condition)} |`
  );

  const dependsText =
    skill.dependsOn.length === 0
      ? "- Không có (Skill khởi đầu chuỗi)."
      : skill.dependsOn.map((d) => `- \`${d}\``).join("\n");

  const lines = [
    `# ${skill.name}`,
    "",
    `- **Mã Skill:** \`${skill.id}\``,
    "",
    "## Mục tiêu",
    "",
    skill.goal,
    "",
    "## Đầu vào",
    "",
    ...skill.inputs.map((i) => `- ${i}`),
    "",
    "## Đầu ra",
    "",
    ...skill.outputs.map((o) => `- ${o}`),
    "",
    "## Cách gọi",
    "",
    skill.howToCall,
    "",
    "## Điều kiện kiểm tra",
    "",
    "| Mã | Tên | Mức độ | Dừng Agent hay không | Điều kiện |",
    "| --- | --- | --- | --- | --- |",
    ...checkRows,
    "",
    "## Phụ thuộc",
    "",
    dependsText,
    "",
    "## Module sử dụng",
    "",
    ...skill.modules.map((m) => `- \`${m}\``),
    "",
  ];

  return lines.join("\n");
}

function renderArchitectureMarkdown(): string {
  const ioRows = SKILLS.map(
    (s) =>
      `| \`${s.id}\` | ${sanitizeCell(s.name)} | ${sanitizeCell(s.inputs.join("; "))} | ${sanitizeCell(s.outputs.join("; "))} |`
  );

  const toolRows = SKILLS.flatMap((s) =>
    s.modules.map(
      (mod) => `| \`${mod}\` | \`${s.id}\` | ${sanitizeCell(s.name)} |`
    )
  );

  const checkpointRows = SKILLS.flatMap((s) =>
    s.checks.map(
      (c) =>
        `| \`${c.id}\` | \`${s.id}\` | ${sanitizeCell(c.name)} | ${c.severity} | ${c.stopsAgent ? "Có (DỪNG)" : "Không (TIẾP TỤC)"} | ${sanitizeCell(c.condition)} |`
    )
  );

  const kpiRows = KPI_DEFINITIONS.map(
    (k) =>
      `| \`${k.id}\` | ${sanitizeCell(k.name)} | ${sanitizeCell(k.formula)} | ${sanitizeCell(k.unit)} | ${sanitizeCell(k.zeroDenominator)} |`
  );

  const stopRuleLines = STOP_RULES.map(
    (r) => `- **[${r.action}] \`${r.checkId}\` (${r.severity}):** ${r.description}`
  );

  const lines = [
    "# Kiến trúc Agent phân tích dữ liệu (DE_03)",
    "",
    "Tài liệu này được sinh tự động hoàn toàn từ nguồn duy nhất `lib/skills/definitions.ts` bằng lệnh `npm run docs:skills`.",
    "",
    "## Mục đích",
    "",
    "Hợp nhất các module xử lý dữ liệu, kiểm toán chất lượng, EDA, KPI và chẩn đoán biến động Q3 → Q4 thành một Agent duy nhất chạy tuần tự 4 Skill với các chốt kiểm tra dừng/tiếp tục minh bạch, hỗ trợ cả dữ liệu có sẵn (`builtin`) và dữ liệu tải lên (`upload`).",
    "",
    "## Sơ đồ kiến trúc từ nhận dữ liệu đến báo cáo",
    "",
    "```mermaid",
    "flowchart TD",
    '  A["Nguồn dữ liệu (builtin / upload CSV)"] --> B["Gate 1: Kiểm tra cấu trúc CSV (CP_GATE1)"]',
    '  B -- "Đạt" --> C["Chuẩn bị dữ liệu: prepare + enrich (skill_data_preparation)"]',
    '  B -- "Lỗi cấu trúc" --> H["DỪNG: Con người kiểm tra"]',
    '  C --> D["Đối soát & Toàn vẹn nối bảng (CP_RECONCILIATION, CP_JOIN_INTEGRITY)"]',
    '  D -- "Lệch / Lỗi" --> H',
    '  D -- "Khớp" --> E["Gate 2: Ngưỡng dữ liệu dùng được (CP_GATE2 / CP_GATE2_SOFT)"]',
    '  E -- "Chặn (blocker)" --> H',
    '  E -- "Đạt / Cảnh báo mềm" --> F["EDA: Thống kê mô tả & tương quan (skill_eda)"]',
    '  F -- "Lỗi chốt EDA" --> H',
    '  F -- "Đạt" --> G["KPI: 5 KPI chuẩn + tỷ lệ trả lại (skill_kpi)"]',
    '  G --> I["Chẩn đoán Q3 -> Q4: Phân rã & kiểm định (skill_diagnosis)"]',
    '  I -- "Lệch phân rã / attribution" --> H',
    '  I -- "Khớp" --> J["Kết quả AgentRunResult (JSON)"]',
    "```",
    "",
    "## Bảng đầu vào và đầu ra theo từng Skill",
    "",
    "| Mã Skill | Tên Skill | Đầu vào | Đầu ra |",
    "| --- | --- | --- | --- |",
    ...ioRows,
    "",
    "## Bảng công cụ (Module sử dụng)",
    "",
    "| Module (`lib/`) | Thuộc Skill | Vai trò |",
    "| --- | --- | --- |",
    ...toolRows,
    "",
    "## Bảng chốt kiểm tra",
    "",
    "| Mã chốt | Skill | Tên chốt | Mức độ | Dừng Agent | Điều kiện |",
    "| --- | --- | --- | --- | --- | --- |",
    ...checkpointRows,
    "",
    "## Từ điển KPI chuẩn (6 chỉ số cố định)",
    "",
    "| Mã KPI | Tên | Công thức | Đơn vị | Xử lý mẫu số bằng 0 |",
    "| --- | --- | --- | --- | --- |",
    ...kpiRows,
    "",
    "## Khi nào Agent tiếp tục, khi nào dừng",
    "",
    ...stopRuleLines,
    "",
    "## Cách tích hợp thành một Agent",
    "",
    "- Hàm `runAgent(input)` trong `lib/agent.ts` khởi tạo ngữ cảnh dùng chung `AgentContext` và gọi tuần tự 4 Skill qua `runSkill(skillId, ctx)` theo đúng thứ tự: `skill_data_preparation` → `skill_eda` → `skill_kpi` → `skill_diagnosis`.",
    "- Khi bất kỳ chốt `blocker` nào không đạt hoặc phát sinh ngoại lệ nghiệp vụ bên trong Skill, bước hiện tại chuyển trạng thái `stopped` (ghi `stoppedAt`), các bước phía sau chuyển thành `skipped`, và kết quả tổng trả `status: \"stopped\"`, `stateUnchanged: true`.",
    "- Các cảnh báo `warning` (như `CLEAN_RATIO_LOW`, `INSUFFICIENT_Q3_Q4`, `EDA_CORRELATION_UNAVAILABLE`) hoặc `info` không dừng Agent: Agent ghi nhận vào `warnings` và trả `status: \"completed_with_warnings\"` (hoặc `\"completed\"` nếu không có cảnh báo).",
    "- Điểm gọi HTTP thống nhất cho client/hệ thống ngoài là `POST /api/agent/run` (nhận `source: \"builtin\"` hoặc `source: \"upload\"`, trả `200` hoặc `422` với `AgentRunResult`, không trả `500` cho lỗi nghiệp vụ).",
    "",
    "## Giới hạn",
    "",
    "- **Chế độ tải lên (`upload`):** Các bảng danh mục (`units.csv`, `items.csv`, `parties.csv`), bảng chỉ tiêu (`targets.csv`) và nhật ký sự kiện (`events.csv`) luôn lấy cố định từ thư mục `data_de03` (`dimensionSource = \"data_de03\"`).",
    "- **Giới hạn kích thước:** Tổng dung lượng văn bản tải lên tối đa 4.200.000 byte; ngoài ra thân yêu cầu JSON không được vượt 4.500.000 byte do giới hạn nền tảng (tệp có xuống dòng CRLF làm thân JSON lớn hơn khoảng 2 byte mỗi dòng; giao diện sẽ kiểm tra dung lượng trước khi gửi).",
    "- **Tên tệp và tiêu đề cột tải lên:** Chỉ nhận 1–3 tệp `.csv` khớp `/^[A-Za-z0-9._-]{1,80}\\.csv$/i`, không trùng tên; tệp tải lên phải có tên và tiêu đề cột như `source_A.csv` hoặc `source_B.csv`, riêng tiêu đề tiền tố `src_` chỉ nhận khi tên tệp là `source_B.csv`.",
    "",
    "## Phân công thành viên",
    "",
    "| Thành viên | Phần việc | Sản phẩm bàn giao | Phép kiểm tra tự giải thích khi demo |",
    "| --- | --- | --- | --- |",
    '| (điền tên) | Skill chuẩn bị dữ liệu (gate1, prepare, quality, export) | `lib/gate1.ts`, `lib/prepare.ts`, `lib/quality.ts`, `lib/gate2.ts`, `lib/export.ts`, `app/api/agent/export/route.ts` | Chạy `npm run test:gate1`, `test:prepare`, `test:quality`, `test:export` chứng minh 48480 = 45120 + 2880 + 480 và xuất chia phần < 4MB |',
    '| (điền tên) | Skill EDA | `lib/eda.ts`, `app/api/eda/route.ts`, `tests/eda.test.ts` | Chạy `npm run test:eda` chứng minh summary 39880 đơn COMPLETED, histogram khớp tổng n và top 5 ngoại lai được giữ |',
    '| (điền tên) | Skill KPI và chỉ tiêu | `lib/kpi.ts`, `lib/targets.ts`, `verify/independent_kpi.ts`, `tests/independent.test.ts` | Chạy `npm run test:independent` chứng minh đối chiếu độc lập 5 KPI + `mismatchRows = 0` trên 45120 dòng |',
    '| (điền tên) | Skill chẩn đoán (phân rã, tỷ lệ trả lại, kiểm định) | `lib/decompose.ts`, `lib/returns.ts`, `lib/attribution.ts`, `lib/stats.ts`, `tests/attribution.test.ts` | Chạy `npm run test:analysis`, `test:stats`, `test:attribution` chứng minh phân rã cộng khớp tổng delta doanh thu và đóng góp điểm phần trăm |',
    '| (điền tên) | Agent điều phối, replay, kiểm thử và triển khai | `lib/pipeline_input.ts`, `lib/skills/definitions.ts`, `lib/agent.ts`, `lib/replay.ts`, `app/api/agent/*`, `scripts/*`, `tests/skills.test.ts`, `tests/agent.test.ts` | Chạy `npm run test:replay`, `test:skills`, `test:agent`, `npm run evidence` và `npm run build` chứng minh chuỗi 4 Skill, chế độ upload và tính bất biến khi replay |',
    "",
    "Thay '(điền tên)' bằng tên thành viên thực tế.",
    "",
  ];

  return lines.join("\n");
}

function main() {
  const skillsDir = path.join(process.cwd(), "skills");
  const docsDir = path.join(process.cwd(), "docs");
  fs.mkdirSync(skillsDir, { recursive: true });
  fs.mkdirSync(docsDir, { recursive: true });

  for (const skill of SKILLS) {
    const outPath = path.join(skillsDir, `${skill.id}.md`);
    fs.writeFileSync(outPath, renderSkillMarkdown(skill), "utf8");
    console.log(`Generated ${path.relative(process.cwd(), outPath)}`);
  }

  const archPath = path.join(docsDir, "AGENT_ARCHITECTURE.md");
  fs.writeFileSync(archPath, renderArchitectureMarkdown(), "utf8");
  console.log(`Generated ${path.relative(process.cwd(), archPath)}`);
}

main();
