export type KpiId =
  | "revenue"
  | "grossProfit"
  | "grossMargin"
  | "aov"
  | "targetAttainment"
  | "returnRate";

export interface KpiDefinition {
  id: KpiId;
  name: string;
  formula: string;
  unit: string;
  dataLevel: string;
  numerator: string;
  denominator: string;
  zeroDenominator: string;
  meaning: string;
}

export type SkillId =
  | "skill_data_preparation"
  | "skill_eda"
  | "skill_kpi"
  | "skill_diagnosis";

export type CheckSeverity = "blocker" | "warning" | "info";

export interface SkillCheckDefinition {
  id: string;
  name: string;
  severity: CheckSeverity;
  stopsAgent: boolean;
  condition: string;
}

export interface SkillDefinition {
  id: SkillId;
  name: string;
  goal: string;
  inputs: string[];
  outputs: string[];
  howToCall: string;
  dependsOn: SkillId[];
  modules: string[];
  checks: SkillCheckDefinition[];
}

export interface StopRule {
  checkId: string;
  skillId: SkillId;
  skillName: string;
  checkName: string;
  severity: CheckSeverity;
  action: "STOP" | "CONTINUE";
  condition: string;
  description: string;
}

export const KPI_DEFINITIONS: readonly KpiDefinition[] = [
  {
    id: "revenue",
    name: "Tổng doanh thu ghi nhận",
    formula:
      "SUM(r), với r = ROUND_HALF_UP(quantity × unit_price × (1 − discount_rate)) trên giao dịch COMPLETED, ngược lại r = 0",
    unit: "VNĐ",
    dataLevel: "giao dịch, tổng hợp theo kỳ",
    numerator: "không áp dụng (tổng)",
    denominator: "không áp dụng",
    zeroDenominator: "không có mẫu số",
    meaning:
      "Quy mô bán hàng được ghi nhận trong kỳ; giao dịch CANCELLED và RETURNED có doanh thu ghi nhận bằng 0 theo quy ước bài thi.",
  },
  {
    id: "grossProfit",
    name: "Tổng lợi nhuận gộp",
    formula:
      "SUM(g), g = r − c, c = quantity × unit_cost trên giao dịch COMPLETED, ngược lại c = 0",
    unit: "VNĐ",
    dataLevel: "giao dịch, tổng hợp theo kỳ",
    numerator: "không áp dụng (tổng)",
    denominator: "không áp dụng (tổng)",
    zeroDenominator: "không có mẫu số",
    meaning:
      "Phần doanh thu còn lại sau giá vốn trực tiếp, chưa trừ chi phí cố định.",
  },
  {
    id: "grossMargin",
    name: "Biên lợi nhuận gộp",
    formula: "SUM(g) / SUM(r)",
    unit: "tỷ lệ (hiển thị %)",
    dataLevel: "tổng hợp theo kỳ",
    numerator: "tổng lợi nhuận gộp",
    denominator: "tổng doanh thu",
    zeroDenominator:
      "tổng doanh thu bằng 0 thì trả null (NA) kèm lý do; không lấy trung bình các biên",
    meaning: "Mỗi đồng doanh thu giữ lại bao nhiêu lợi nhuận gộp.",
  },
  {
    id: "aov",
    name: "Giá trị giao dịch hoàn tất bình quân",
    formula: "SUM(r) / COUNT(COMPLETED)",
    unit: "VNĐ mỗi giao dịch",
    dataLevel: "tổng hợp theo kỳ",
    numerator: "tổng doanh thu",
    denominator: "số giao dịch COMPLETED",
    zeroDenominator: "không có giao dịch COMPLETED thì trả null (NA) kèm lý do",
    meaning: "Quy mô trung bình của một giao dịch hoàn tất.",
  },
  {
    id: "targetAttainment",
    name: "Tỷ lệ hoàn thành chỉ tiêu",
    formula: "SUM(r) / SUM(revenue_target) tại cấp (tháng, chi nhánh)",
    unit: "tỷ lệ (hiển thị %)",
    dataLevel: "gom doanh thu theo (tháng, chi nhánh) trước khi nối chỉ tiêu",
    numerator: "doanh thu của các khóa (tháng, chi nhánh) có chỉ tiêu",
    denominator: "tổng chỉ tiêu của các khóa đó",
    zeroDenominator:
      "tổng chỉ tiêu bằng 0 thì trả null (NA); khóa không có chỉ tiêu không bị tự điền 0, doanh thu của khóa đó báo riêng ở unmatchedRevenue",
    meaning:
      "Mức đạt so với chỉ tiêu doanh thu; trên 100% là vượt chỉ tiêu.",
  },
  {
    id: "returnRate",
    name: "Tỷ lệ trả lại",
    formula: "RETURNED / (COMPLETED + RETURNED)",
    unit: "tỷ lệ theo SỐ giao dịch (không phải giá trị)",
    dataLevel: "tổng hợp theo kỳ hoặc theo nhóm",
    numerator: "số giao dịch RETURNED",
    denominator: "số giao dịch COMPLETED cộng RETURNED (CANCELLED không tính)",
    zeroDenominator: "mẫu số bằng 0 thì trả null (NA) kèm lý do",
    meaning:
      "Tỷ trọng giao dịch bị trả lại trong số giao dịch đã giao; so sánh mô tả, không suy ra nguyên nhân.",
  },
] as const;

export const SKILLS: readonly SkillDefinition[] = [
  {
    id: "skill_data_preparation",
    name: "Chuẩn bị và kiểm toán dữ liệu",
    goal: "Kiểm tra cấu trúc CSV đầu vào (Gate 1), chuẩn hóa, tách clean/quarantine/duplicates, nối bảng danh mục/sự kiện và đánh giá ngưỡng sử dụng được (Gate 2).",
    inputs: [
      "Nguồn builtin (data_de03/source_A.csv, source_B.csv) hoặc 1–3 tệp CSV tải lên",
      "Bảng danh mục units.csv, items.csv, parties.csv và sự kiện events.csv trong data_de03",
    ],
    outputs: [
      "inputSummary (tên tệp, dung lượng byte, số dòng)",
      "reconciliation, byFile, quarantineByReason, before.normalization",
      "gate2 (ok, blockers, warnings, metrics)",
      "enrichChecks (4 chốt toàn vẹn) và dimensionSource",
    ],
    howToCall:
      "Gọi qua HTTP POST /api/agent/run (toàn chuỗi Agent) hoặc gọi trực tiếp runSkill(\"skill_data_preparation\", ctx) trong lib/agent.ts.",
    dependsOn: [],
    modules: [
      "lib/gate1.ts",
      "lib/prepare.ts",
      "lib/enrich.ts",
      "lib/quality.ts",
      "lib/gate2.ts",
    ],
    checks: [
      {
        id: "CP_GATE1",
        name: "Kiểm tra cấu trúc tệp đầu vào (Gate 1)",
        severity: "blocker",
        stopsAgent: true,
        condition:
          "Mọi tệp phải qua kiểm tra cấu trúc: không rỗng, đủ 12 cột bắt buộc sau ánh xạ, cột số không toàn chữ.",
      },
      {
        id: "CP_RECONCILIATION",
        name: "Cân bằng đối soát sau làm sạch",
        severity: "blocker",
        stopsAgent: true,
        condition: "Số dòng thô = sạch + cách ly + bản dư.",
      },
      {
        id: "CP_GATE2",
        name: "Ngưỡng dữ liệu dùng được (Gate 2 blocker)",
        severity: "blocker",
        stopsAgent: true,
        condition:
          "Dữ liệu sạch ít nhất 100 dòng, đạt ít nhất 20% số dòng thô, và có ít nhất 1 giao dịch COMPLETED.",
      },
      {
        id: "CP_GATE2_SOFT",
        name: "Cảnh báo mẫu thấp hoặc thiếu dữ liệu Q3/Q4",
        severity: "warning",
        stopsAgent: false,
        condition:
          "Tỷ lệ sạch dưới 80% hoặc số dòng sạch Q3 hoặc Q4 dưới 100 dòng.",
      },
      {
        id: "CP_JOIN_INTEGRITY",
        name: "Toàn vẹn nối bảng và tính tiền (Enrich)",
        severity: "blocker",
        stopsAgent: true,
        condition:
          "Cả 4 chốt checks của enrich đều true: record_id duy nhất, không nhân dòng, khớp sự kiện, doanh thu đối soát.",
      },
    ],
  },
  {
    id: "skill_eda",
    name: "Khám phá dữ liệu (EDA)",
    goal: "Tính thống kê mô tả doanh thu COMPLETED, phân bố histogram, doanh thu theo tháng 2025, phân nhóm theo ngành hàng/thời gian giao/dải chiết khấu, tương quan Pearson/Spearman, top 5 ngoại lai và 3 giả thuyết mô tả.",
    inputs: [
      "Tập dòng đã làm sạch và nối bảng (enriched.rows) từ skill_data_preparation",
    ],
    outputs: [
      "summary, histogram (9 khoảng), monthlyRevenue (2025-01..2025-12)",
      "byCategory, leadVsScore, byDiscountBand",
      "correlation (pairs, pearson, spearman, justification, interpretation)",
      "outliers (top 5 + outlierPolicy) và hypotheses (H1, H2, H3)",
    ],
    howToCall:
      "Gọi qua HTTP POST /api/agent/run hoặc gọi trực tiếp runSkill(\"skill_eda\", ctx) trong lib/agent.ts sau khi chạy skill_data_preparation.",
    dependsOn: ["skill_data_preparation"],
    modules: ["lib/eda.ts"],
    checks: [
      {
        id: "EDA_HISTOGRAM_SUM",
        name: "Khớp tổng số lượng các khoảng histogram",
        severity: "blocker",
        stopsAgent: true,
        condition: "Tổng count trên 9 khoảng histogram = n (số đơn COMPLETED).",
      },
      {
        id: "EDA_MONTHLY_SUM",
        name: "Khớp tổng doanh thu 12 tháng năm 2025",
        severity: "blocker",
        stopsAgent: true,
        condition:
          "Tổng doanh thu 12 tháng 2025-01..2025-12 = tổng doanh thu COMPLETED năm 2025.",
      },
      {
        id: "EDA_CORRELATION_VALID",
        name: "Tính hợp lệ của phép tính tương quan",
        severity: "warning",
        stopsAgent: false,
        condition:
          "Có ít nhất 3 cặp hợp lệ (event_score_mean khác null) và phương sai hai biến khác 0.",
      },
    ],
  },
  {
    id: "skill_kpi",
    name: "Tính KPI",
    goal: "Tính 5 KPI cốt lõi + tỷ lệ trả lại trên 3 kỳ (Cả năm 2025, Q3, Q4) theo chuỗi tháng row.month, nối chỉ tiêu tại cấp (tháng, chi nhánh) và đính kèm từ điển định nghĩa KPI cố định.",
    inputs: [
      "Tập dòng enriched.rows từ skill_data_preparation",
      "Bảng chỉ tiêu data_de03/targets.csv",
    ],
    outputs: [
      "kpis cho 3 kỳ: year2025, q3, q4 (revenue, grossProfit, grossMargin, aov, targetAttainment, returnRate, unmatchedRevenue, naReasons)",
      "definitions (6 định nghĩa KPI chuẩn từ KPI_DEFINITIONS)",
    ],
    howToCall:
      "Gọi qua HTTP POST /api/agent/run hoặc gọi trực tiếp runSkill(\"skill_kpi\", ctx) trong lib/agent.ts sau khi chạy skill_data_preparation.",
    dependsOn: ["skill_data_preparation"],
    modules: ["lib/kpi.ts", "lib/targets.ts"],
    checks: [
      {
        id: "KPI_TARGET_JOIN",
        name: "Báo cáo khớp khóa chỉ tiêu",
        severity: "info",
        stopsAgent: false,
        condition:
          "Báo số khóa (tháng, chi nhánh) khớp chỉ tiêu (targetKeysMatched) và doanh thu không khớp (unmatchedRevenue).",
      },
      {
        id: "KPI_NA_EXPLAINED",
        name: "Giải thích đầy đủ chỉ số null (NA)",
        severity: "warning",
        stopsAgent: false,
        condition:
          "Mọi chỉ số KPI trả null do mẫu số bằng 0 đều phải có giải thích tương ứng trong naReasons.",
      },
    ],
  },
  {
    id: "skill_diagnosis",
    name: "Chẩn đoán biến động Q3 → Q4",
    goal: "Phân rã cộng chênh lệch doanh thu Q3 → Q4 theo 4 chiều, so sánh tỷ lệ trả lại và phân rã đóng góp điểm phần trăm kèm kiểm định z hai tỷ lệ trên 5 chiều, tổng hợp các số liệu headline không suy diễn nhân quả.",
    inputs: [
      "Tập dòng enriched.rows từ skill_data_preparation",
      "Kết quả bối cảnh từ skill_kpi",
    ],
    outputs: [
      "decomposition (region, channel, category, segment)",
      "returnRates (5 chiều) và attribution (5 chiều kèm kiểm định z)",
      "headlineFacts (topGroup 4 chiều phân rã + returnRateChange tổng hợp chỉ bằng số)",
    ],
    howToCall:
      "Gọi qua HTTP POST /api/agent/run hoặc gọi trực tiếp runSkill(\"skill_diagnosis\", ctx) trong lib/agent.ts sau khi chạy skill_data_preparation và skill_kpi.",
    dependsOn: ["skill_data_preparation", "skill_kpi"],
    modules: [
      "lib/decompose.ts",
      "lib/returns.ts",
      "lib/attribution.ts",
      "lib/stats.ts",
    ],
    checks: [
      {
        id: "CP_DECOMPOSITION",
        name: "Cân bằng phân rã doanh thu từng chiều",
        severity: "blocker",
        stopsAgent: true,
        condition:
          "Với từng chiều trong 4 chiều (region, channel, category, segment), tổng delta các nhóm = tổng chênh lệch; mỗi chiều được đối soát RIÊNG, không cộng hai chiều.",
      },
      {
        id: "CP_ATTRIBUTION",
        name: "Cân bằng phân rã tỷ lệ trả lại từng chiều",
        severity: "blocker",
        stopsAgent: true,
        condition:
          "Với từng chiều trong 5 chiều (category, region, channel, segment, leadGroup), tổng đóng góp điểm phần trăm = thay đổi tổng.",
      },
      {
        id: "CP_COMPARABLE_Q3_Q4",
        name: "Tính khả dụng so sánh Q3 và Q4",
        severity: "warning",
        stopsAgent: false,
        condition:
          "Nếu thiếu Q3 hoặc Q4 thì phân tích chẩn đoán báo comparable = false và không đưa kết luận so sánh.",
      },
    ],
  },
] as const;

/**
 * Derive agent stop/continue rules deterministically from SKILLS so documentation,
 * API metadata, and agent execution always share a single source of truth.
 */
export const STOP_RULES: readonly StopRule[] = SKILLS.flatMap((skill) =>
  skill.checks.map((check) => ({
    checkId: check.id,
    skillId: skill.id,
    skillName: skill.name,
    checkName: check.name,
    severity: check.severity,
    action: check.stopsAgent ? ("STOP" as const) : ("CONTINUE" as const),
    condition: check.condition,
    description: check.stopsAgent
      ? `DỪNG Agent ngay tại "${skill.name}" để người kiểm tra xử lý khi không đạt chốt "${check.name}" (${check.id}): ${check.condition}`
      : `TIẾP TỤC chạy Agent (ghi ${check.severity === "warning" ? "cảnh báo" : "thông tin"}) tại "${skill.name}" liên quan chốt "${check.name}" (${check.id}): ${check.condition}`,
  }))
);
