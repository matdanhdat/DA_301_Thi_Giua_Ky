import { type EdaResult, HYPOTHESIS_LIMITATION } from "./eda";
import { fmtAuto, fmtInt, fmtNum, fmtPct, fmtPP, fmtSignedPct } from "./format_vi";
import type { KpiSummary } from "./kpi";
import type { KpiDefinition, KpiId } from "./skills/definitions";

export interface ExplainedEdaMetrics {
  n: string;
  mean: string;
  median: string;
  std: string;
  minmax: string;
  quartiles: string;
  fences: string;
}

export type HypothesisVerdict =
  | "phù hợp với dữ liệu quan sát"
  | "không phù hợp với dữ liệu quan sát"
  | "không đủ dữ liệu";

export interface ExplainedHypothesis {
  id: string;
  statement: string;
  observation: string;
  verdict: HypothesisVerdict;
  limitation: string;
}

export interface EdaExplanation {
  metrics: ExplainedEdaMetrics;
  meanVsMedian: string;
  correlation: string;
  hypotheses: ExplainedHypothesis[];
}

export interface ExplainedKpiItem extends KpiDefinition {
  q3: number | null;
  q4: number | null;
  year2025: number | null;
  sentence: string;
}

const KPI_ORDER: readonly KpiId[] = [
  "revenue",
  "grossProfit",
  "grossMargin",
  "aov",
  "targetAttainment",
  "returnRate",
] as const;

/**
 * Generate templated Vietnamese descriptive explanations (with exact observed
 * values formatted by format_vi.ts and zero causal claims) for EDA output.
 */
export function explainEda(eda: EdaResult): EdaExplanation {
  const s = eda.summary;

  const nText = `Tập quan sát gồm ${fmtInt(s.n)} giao dịch COMPLETED; mỗi giao dịch là một dòng (một sản phẩm), không phải một hóa đơn.`;

  const meanText =
    s.mean !== null
      ? `Doanh thu trung bình mỗi giao dịch COMPLETED là ${fmtInt(s.mean)} VNĐ.`
      : "Doanh thu trung bình mỗi giao dịch COMPLETED: không tính được (không có giao dịch COMPLETED).";

  const medianText =
    s.median !== null
      ? `Một nửa số giao dịch COMPLETED có doanh thu từ ${fmtAuto(s.median)} VNĐ trở xuống, một nửa từ mức đó trở lên.`
      : "Trung vị doanh thu mỗi giao dịch COMPLETED: không tính được (không có giao dịch COMPLETED).";

  let stdText: string;
  if (
    s.stdDdof1 !== null &&
    s.stdDdof0 !== null &&
    s.mean !== null &&
    s.mean !== 0
  ) {
    const ratio = s.stdDdof1 / s.mean;
    const levelDesc =
      ratio > 1
        ? "cho thấy doanh thu mỗi giao dịch phân tán rất rộng, lớn hơn cả mức trung bình"
        : ratio > 0.5
          ? "cho thấy mức phân tán khá rộng"
          : "cho thấy mức phân tán vừa phải";
    stdText = `Độ lệch chuẩn mẫu (ddof=1) là ${fmtInt(s.stdDdof1)} VNĐ, bằng ${fmtNum(ratio, 2)} lần giá trị trung bình, ${levelDesc}; độ lệch chuẩn tổng thể (ddof=0) là ${fmtInt(s.stdDdof0)} VNĐ để đối chiếu.`;
  } else if (s.stdDdof0 !== null) {
    stdText = `Độ lệch chuẩn mẫu (ddof=1): không tính được (cần ít nhất 2 giao dịch COMPLETED); độ lệch chuẩn tổng thể (ddof=0) là ${fmtInt(s.stdDdof0)} VNĐ.`;
  } else {
    stdText = "Độ lệch chuẩn doanh thu: không tính được (thiếu dữ liệu COMPLETED).";
  }

  const minmaxText =
    s.min !== null && s.max !== null
      ? `Giao dịch nhỏ nhất là ${fmtInt(s.min)} VNĐ; lớn nhất là ${fmtInt(s.max)} VNĐ, gấp ${s.median !== null && s.median !== 0 ? fmtNum(s.max / s.median, 2) : "không tính được"} lần trung vị.`
      : "Giá trị nhỏ nhất và lớn nhất: không tính được (thiếu dữ liệu COMPLETED).";

  const quartilesText =
    s.p25 !== null && s.p75 !== null && s.iqr !== null
      ? `25% giao dịch có doanh thu không quá ${fmtAuto(s.p25)} VNĐ, 75% không quá ${fmtAuto(s.p75)} VNĐ; khoảng tứ phân vị (IQR) là ${fmtAuto(s.iqr)} VNĐ.`
      : "Tứ phân vị và khoảng tứ phân vị (IQR): không tính được (thiếu dữ liệu COMPLETED).";

  const fencesText =
    s.upperFence !== null
      ? `Hàng rào trên (P75 + 1,5 × IQR) là ${fmtAuto(s.upperFence)} VNĐ; ${fmtInt(s.nAboveUpperFence)} giao dịch vượt hàng rào này, đều hợp lệ nên được giữ lại, không loại.`
      : "Hàng rào trên (P75 + 1,5 × IQR): không tính được (thiếu dữ liệu COMPLETED).";

  let meanVsMedian: string;
  if (s.mean !== null && s.median !== null && s.max !== null) {
    if (s.mean > s.median && s.median !== 0) {
      meanVsMedian = `Trung bình (${fmtInt(s.mean)} VNĐ) cao hơn trung vị (${fmtAuto(s.median)} VNĐ) ${fmtPct(s.mean / s.median - 1)}: phân phối lệch phải, một số ít giao dịch rất lớn (lớn nhất ${fmtInt(s.max)} VNĐ) làm trung bình cao hơn trung vị; vì vậy trung vị phản ánh giao dịch điển hình tốt hơn.`;
    } else {
      meanVsMedian = `Trung bình và trung vị gần nhau (${fmtInt(s.mean)} và ${fmtAuto(s.median)} VNĐ), không thấy dấu hiệu lệch rõ.`;
    }
  } else {
    meanVsMedian = "So sánh trung bình và trung vị: không tính được (thiếu dữ liệu COMPLETED).";
  }

  const corr = eda.correlation;
  const correlationText =
    corr.spearman !== null && corr.pearson !== null
      ? `Giữa lead_days và event_score_mean trên ${fmtInt(corr.pairs)} cặp hợp lệ: Spearman ${fmtNum(corr.spearman, 4)} (chỉ số chính), Pearson ${fmtNum(corr.pearson, 4)}; ${corr.interpretation}. Hệ số tương quan chỉ đo mức đồng biến, không chứng minh quan hệ nhân quả.`
      : `Giữa lead_days và event_score_mean trên ${fmtInt(corr.pairs)} cặp hợp lệ: không tính được (${corr.reason ?? corr.interpretation}). Hệ số tương quan chỉ đo mức đồng biến, không chứng minh quan hệ nhân quả.`;

  // H1
  const h1Raw = eda.hypotheses.find((h) => h.id === "H1");
  const leadGroups = eda.leadVsScore.groups;
  const firstLead = leadGroups[0];
  const lastLead = leadGroups[leadGroups.length - 1];
  let h1Verdict: HypothesisVerdict = "không đủ dữ liệu";
  let h1Obs = `Chưa đủ dữ liệu tương quan hoặc điểm sự kiện theo nhóm thời gian giao (${corr.reason ?? "thiếu cặp hợp lệ"}).`;
  if (
    corr.spearman !== null &&
    firstLead &&
    lastLead &&
    firstLead.meanScore !== null &&
    lastLead.meanScore !== null
  ) {
    if (Math.abs(corr.spearman) < 0.1) {
      h1Verdict = "phù hợp với dữ liệu quan sát";
      h1Obs = `Spearman ${fmtNum(corr.spearman, 4)} (|ρ| < 0,1); điểm sự kiện trung bình nhóm ${firstLead.group} ngày là ${fmtNum(firstLead.meanScore, 4)} so với ${fmtNum(lastLead.meanScore, 4)} ở nhóm ${lastLead.group} ngày: không thấy dấu hiệu giao lâu đi cùng điểm thấp hơn.`;
    } else {
      h1Verdict = "không phù hợp với dữ liệu quan sát";
      h1Obs = `Spearman ${fmtNum(corr.spearman, 4)} (|ρ| >= 0,1); điểm sự kiện trung bình nhóm ${firstLead.group} ngày là ${fmtNum(firstLead.meanScore, 4)} so với ${fmtNum(lastLead.meanScore, 4)} ở nhóm ${lastLead.group} ngày: dữ liệu ghi nhận độ lệch điểm theo thời gian giao (${corr.interpretation}).`;
    }
  }

  // H2
  const h2Raw = eda.hypotheses.find((h) => h.id === "H2");
  const freshItem = eda.byCategory.find((c) => c.category === "FRESH_MILK");
  const otherCats = eda.byCategory.filter(
    (c) => c.category !== "FRESH_MILK" && c.median !== null
  );
  let h2Verdict: HypothesisVerdict = "không đủ dữ liệu";
  let h2Obs = "Không đủ dữ liệu trung vị theo ngành hàng để so sánh FRESH_MILK với các ngành khác.";
  if (freshItem && freshItem.median !== null && otherCats.length > 0) {
    const freshMed = freshItem.median;
    const isLowest = otherCats.every((o) => freshMed < (o.median as number));
    h2Verdict = isLowest
      ? "phù hợp với dữ liệu quan sát"
      : "không phù hợp với dữ liệu quan sát";
    const othersSummary = otherCats
      .map((o) => `${o.category}: ${fmtAuto(o.median)} VNĐ`)
      .join("; ");
    h2Obs = isLowest
      ? `Trung vị doanh thu mỗi giao dịch của FRESH_MILK là ${fmtAuto(freshMed)} VNĐ, so với ${othersSummary}.`
      : `Trung vị doanh thu mỗi giao dịch của FRESH_MILK là ${fmtAuto(freshMed)} VNĐ, không thấp hơn toàn bộ các ngành còn lại (${othersSummary}).`;
  }

  // H3
  const h3Raw = eda.hypotheses.find((h) => h.id === "H3");
  const activeBands = eda.byDiscountBand.bands.filter(
    (b) => b.n > 0 && b.meanRevenue !== null
  );
  let h3Verdict: HypothesisVerdict = "không đủ dữ liệu";
  let h3Obs = "Không đủ từ 2 dải chiết khấu có dữ liệu trở lên để đối chiếu xu hướng doanh thu trung bình.";
  if (activeBands.length >= 2) {
    let nonIncreasing = true;
    for (let i = 1; i < activeBands.length; i++) {
      if (
        (activeBands[i].meanRevenue as number) >
        (activeBands[i - 1].meanRevenue as number)
      ) {
        nonIncreasing = false;
        break;
      }
    }
    const firstB = activeBands[0];
    const lastB = activeBands[activeBands.length - 1];
    h3Verdict = nonIncreasing
      ? "phù hợp với dữ liệu quan sát"
      : "không phù hợp với dữ liệu quan sát";
    h3Obs = nonIncreasing
      ? `Doanh thu trung bình giảm dần qua các dải chiết khấu, từ ${fmtInt(firstB.meanRevenue)} VNĐ (${firstB.band}) xuống ${fmtInt(lastB.meanRevenue)} VNĐ (${lastB.band}); số lượng trung bình mỗi giao dịch đổi từ ${fmtNum(firstB.meanQuantity, 2)} sang ${fmtNum(lastB.meanQuantity, 2)}; mức giảm doanh thu một phần đến từ công thức doanh thu có thừa số (1 − discount_rate).`
      : `Doanh thu trung bình không giảm đơn điệu qua các dải chiết khấu, thay đổi từ ${fmtInt(firstB.meanRevenue)} VNĐ (${firstB.band}) tới ${fmtInt(lastB.meanRevenue)} VNĐ (${lastB.band}); số lượng trung bình mỗi giao dịch đổi từ ${fmtNum(firstB.meanQuantity, 2)} sang ${fmtNum(lastB.meanQuantity, 2)}; sự thay đổi doanh thu một phần liên quan công thức doanh thu có thừa số (1 − discount_rate).`;
  }

  return {
    metrics: {
      n: nText,
      mean: meanText,
      median: medianText,
      std: stdText,
      minmax: minmaxText,
      quartiles: quartilesText,
      fences: fencesText,
    },
    meanVsMedian,
    correlation: correlationText,
    hypotheses: [
      {
        id: "H1",
        statement:
          h1Raw?.statement ??
          "Thời gian giao (lead_days) dài hơn không đi cùng điểm sự kiện thấp hơn.",
        observation: h1Obs,
        verdict: h1Verdict,
        limitation: HYPOTHESIS_LIMITATION,
      },
      {
        id: "H2",
        statement:
          h2Raw?.statement ??
          "FRESH_MILK có giá trị đơn trung vị thấp hơn các ngành hàng còn lại.",
        observation: h2Obs,
        verdict: h2Verdict,
        limitation: HYPOTHESIS_LIMITATION,
      },
      {
        id: "H3",
        statement:
          h3Raw?.statement ??
          "Dải chiết khấu cao hơn đi cùng giá trị đơn trung bình thấp hơn.",
        observation: h3Obs,
        verdict: h3Verdict,
        limitation: HYPOTHESIS_LIMITATION,
      },
    ],
  };
}

function findNaReasonsForMetric(
  id: KpiId,
  q3: KpiSummary,
  q4: KpiSummary,
  year2025: KpiSummary
): string {
  const prefix = `${id}:`;
  const found: string[] = [];
  for (const [label, kpi] of [
    ["Q3", q3],
    ["Q4", q4],
    ["2025", year2025],
  ] as const) {
    const val = kpi[id];
    if (val === null) {
      const msg = kpi.naReasons.find((r) => r.startsWith(prefix));
      const cleaned = msg ? msg.slice(prefix.length).trim() : "mẫu số bằng 0";
      found.push(`${label}: ${cleaned}`);
    }
  }
  return found.length > 0 ? found.join("; ") : "mẫu số bằng 0";
}

/**
 * Generate templated Vietnamese summary sentences and dictionary definitions for the 6 KPIs.
 */
export function explainKpis(
  kpisQ3: KpiSummary,
  kpisQ4: KpiSummary,
  kpisYear: KpiSummary,
  definitions: readonly KpiDefinition[]
): ExplainedKpiItem[] {
  const defMap = new Map<KpiId, KpiDefinition>(
    definitions.map((d) => [d.id, d])
  );

  return KPI_ORDER.map((id) => {
    const def = defMap.get(id);
    if (!def) {
      throw new Error(
        `MISSING_KPI_DEFINITION: Thiếu định nghĩa KPI cho "${id}".`
      );
    }

    const q3 = kpisQ3[id];
    const q4 = kpisQ4[id];
    const year2025 = kpisYear[id];

    let sentence: string;
    if (id === "revenue" || id === "grossProfit") {
      const q3Num = kpisQ3[id];
      const q4Num = kpisQ4[id];
      const label = id === "revenue" ? "Doanh thu" : "Lợi nhuận gộp";
      if (q3Num === 0) {
        sentence = `${label}: Q3 ${fmtInt(q3Num)} → Q4 ${fmtInt(q4Num)} VNĐ (không tính được tỷ lệ biến động vì Q3 bằng 0).`;
      } else {
        sentence = `${label}: Q3 ${fmtInt(q3Num)} → Q4 ${fmtInt(q4Num)} VNĐ (${fmtSignedPct(q4Num / q3Num - 1)}).`;
      }
    } else if (id === "grossMargin") {
      if (q3 === null || q4 === null) {
        sentence = `${def.name}: không tính được (${findNaReasonsForMetric(id, kpisQ3, kpisQ4, kpisYear)}).`;
      } else {
        sentence = `Biên lợi nhuận gộp: Q3 ${fmtPct(q3)} → Q4 ${fmtPct(q4)} (${fmtPP(q4 - q3)}).`;
      }
    } else if (id === "aov") {
      if (q3 === null || q4 === null) {
        sentence = `${def.name}: không tính được (${findNaReasonsForMetric(id, kpisQ3, kpisQ4, kpisYear)}).`;
      } else if (q3 === 0) {
        sentence = `Giá trị giao dịch hoàn tất bình quân: Q3 ${fmtInt(q3)} → Q4 ${fmtInt(q4)} VNĐ (không tính được tỷ lệ biến động vì Q3 bằng 0).`;
      } else {
        sentence = `Giá trị giao dịch hoàn tất bình quân: Q3 ${fmtInt(q3)} → Q4 ${fmtInt(q4)} VNĐ (${fmtSignedPct(q4 / q3 - 1)}).`;
      }
    } else if (id === "targetAttainment") {
      if (q3 === null || q4 === null || year2025 === null) {
        sentence = `${def.name}: không tính được (${findNaReasonsForMetric(id, kpisQ3, kpisQ4, kpisYear)}).`;
      } else {
        sentence = `Tỷ lệ hoàn thành chỉ tiêu: Q3 ${fmtPct(q3)} → Q4 ${fmtPct(q4)} (${fmtPP(q4 - q3)}); cả năm 2025: ${fmtPct(year2025)}.`;
      }
    } else {
      // returnRate
      if (q3 === null || q4 === null) {
        sentence = `${def.name}: không tính được (${findNaReasonsForMetric(id, kpisQ3, kpisQ4, kpisYear)}).`;
      } else {
        sentence = `Tỷ lệ trả lại: Q3 ${fmtPct(q3)} → Q4 ${fmtPct(q4)} (${fmtPP(q4 - q3)}); tính trên số giao dịch.`;
      }
    }

    return {
      ...def,
      q3,
      q4,
      year2025,
      sentence,
    };
  });
}
