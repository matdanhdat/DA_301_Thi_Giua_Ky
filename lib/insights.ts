import type {
  AgentRunResult,
  SkillDataPreparationOutput,
  SkillDiagnosisOutput,
  SkillKpiOutput,
} from "./agent";
import type { DecomposeDimension } from "./decompose";
import type { DriversResult, GroupDriverComparison } from "./drivers";
import type { EdaResult } from "./eda";
import { fmtInt, fmtNum, fmtPct, fmtPP, fmtSignedPct } from "./format_vi";
import type { ReturnDimension } from "./returns";

export const FORBIDDEN_CAUSAL_PHRASES = [
  "gây ra",
  "nguyên nhân là",
  "dẫn đến",
  "khiến",
  "bởi vì",
  "do đó",
  "chính vì",
] as const;

export interface InsightItem {
  id: string;
  category: string;
  headline: string;
  finding: string;
  evidence: string[];
  businessMeaning: string;
  nextChecks: string[];
  limitation: string;
}

export interface ActionItem {
  id: string;
  title: string;
  owner: string;
  audience: string;
  how: string[];
  kpi: string[];
  limitation: string;
  evidenceRefs: string[];
}

export interface BuildInsightsResult {
  insights: InsightItem[];
  actions: ActionItem[];
  comparable: boolean;
  generatedBy: "rules";
}

const DECOMP_DIM_LABELS: Record<DecomposeDimension, string> = {
  category: "ngành hàng",
  channel: "kênh",
  region: "vùng",
  segment: "phân khúc",
};

const RETURN_DIM_LABELS: Record<ReturnDimension, string> = {
  category: "ngành hàng",
  region: "vùng",
  channel: "kênh",
  segment: "phân khúc",
  leadGroup: "nhóm thời gian giao",
};

const FORBIDDEN_TECHNICAL_TOKENS = [
  "undefined",
  "NaN",
  "Infinity",
  "null",
] as const;

function scanForbiddenStrings(value: unknown, pathLabel: string): void {
  if (typeof value === "string") {
    const lower = value.toLowerCase();
    for (const phrase of FORBIDDEN_CAUSAL_PHRASES) {
      if (lower.includes(phrase.toLowerCase())) {
        throw new Error(
          `INSIGHT_TEXT_VIOLATION: Chuỗi tại ${pathLabel} chứa cụm suy diễn nhân quả bị cấm ("${phrase}").`
        );
      }
    }
    for (const token of FORBIDDEN_TECHNICAL_TOKENS) {
      if (value.includes(token)) {
        throw new Error(
          `INSIGHT_TEXT_VIOLATION: Chuỗi tại ${pathLabel} chứa giá trị kỹ thuật cấm ("${token}").`
        );
      }
    }
    return;
  }

  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) {
      scanForbiddenStrings(value[i], `${pathLabel}[${i}]`);
    }
    return;
  }

  if (value && typeof value === "object") {
    for (const [k, v] of Object.entries(value)) {
      scanForbiddenStrings(v, `${pathLabel}.${k}`);
    }
  }
}

function getStepOutput<T>(agentResult: AgentRunResult, skillId: string): T | null {
  const step = agentResult.steps.find((s) => s.skillId === skillId);
  return step && step.output ? (step.output as T) : null;
}

function findHotChannel(
  drivers: DriversResult,
  fallbackChannel: string
): { group: GroupDriverComparison; anyCancelIncreased: boolean } {
  const channels = drivers.dimensions.channel;
  let best = channels[0];
  for (const ch of channels) {
    const chDelta = ch.cancelRateDelta ?? Number.NEGATIVE_INFINITY;
    const bestDelta = best?.cancelRateDelta ?? Number.NEGATIVE_INFINITY;
    if (chDelta > bestDelta) {
      best = ch;
    }
  }

  const maxDelta = best?.cancelRateDelta ?? Number.NEGATIVE_INFINITY;
  if (maxDelta <= 0) {
    const fallback =
      channels.find((c) => c.group === fallbackChannel) ?? channels[0];
    return { group: fallback, anyCancelIncreased: false };
  }

  return { group: best, anyCancelIncreased: true };
}

/**
 * Generate rule-based descriptive insights (I0 when non-comparable; I1, I2, I3 + A1, A2 when comparable)
 * strictly from observed AgentRunResult and ComputeDrivers numbers with zero AI calls and strict anti-causality checks.
 */
export function buildInsights(facts: {
  agentResult: AgentRunResult;
  drivers: DriversResult;
}): BuildInsightsResult {
  const { agentResult, drivers } = facts;

  const prepOut = getStepOutput<SkillDataPreparationOutput>(
    agentResult,
    "skill_data_preparation"
  );
  const edaOut = getStepOutput<EdaResult>(agentResult, "skill_eda");
  const kpiOut = getStepOutput<SkillKpiOutput>(agentResult, "skill_kpi");
  const diagOut = getStepOutput<SkillDiagnosisOutput>(
    agentResult,
    "skill_diagnosis"
  );

  const comparable = Boolean(
    drivers.comparable && diagOut?.headlineFacts.comparable
  );

  if (!comparable || !diagOut || !kpiOut || !edaOut) {
    const n3 = prepOut?.gate2.metrics.cleanByQuarter.Q3 ?? drivers.totals.q3.rows;
    const n4 = prepOut?.gate2.metrics.cleanByQuarter.Q4 ?? drivers.totals.q4.rows;

    const result: BuildInsightsResult = {
      insights: [
        {
          id: "I0",
          category: "KHÔNG ĐỦ DỮ LIỆU",
          headline: "Không đủ dữ liệu để so sánh Q3 và Q4",
          finding: `Số dòng sạch: Q3 là ${fmtInt(n3)}, Q4 là ${fmtInt(n4)}; cần cả hai quý để phân rã biến động và so sánh tỷ lệ trả lại.`,
          evidence: [],
          businessMeaning:
            "Chưa thể kết luận về biến động giữa hai quý với tệp này.",
          nextChecks: [
            "Tải thêm dữ liệu của quý còn thiếu hoặc dùng dữ liệu có sẵn.",
          ],
          limitation:
            "Không đưa kết luận so sánh khi thiếu một trong hai kỳ.",
        },
      ],
      actions: [],
      comparable: false,
      generatedBy: "rules",
    };

    scanForbiddenStrings(result.insights, "insights");
    scanForbiddenStrings(result.actions, "actions");
    return result;
  }

  // ----- INSIGHT I1: DOANH THU -----
  const decompOrder: readonly DecomposeDimension[] = [
    "category",
    "channel",
    "region",
    "segment",
  ];
  const catDecomp = diagOut.decomposition.category;
  const chDecomp = diagOut.decomposition.channel;
  const topCategory = catDecomp.groups[0]?.group ?? "";
  const topChannel = chDecomp.groups[0]?.group ?? "";

  const q3Rev = catDecomp.totalQ3;
  const q4Rev = catDecomp.totalQ4;
  const totalDelta = catDecomp.totalDelta;
  const pctChangeTotal = catDecomp.pctChangeTotal;

  const isDecrease = totalDelta < 0;
  const revDirectionVerb = isDecrease
    ? "giảm"
    : totalDelta > 0
      ? "tăng"
      : "không đổi";
  const revDirectionNoun = isDecrease ? "mức giảm" : "mức thay đổi";

  const i1Headline =
    totalDelta === 0
      ? `Doanh thu Q4 không đổi (${fmtPct(0)}) so với Q3; biến động tập trung ở ngành hàng ${topCategory} và kênh ${topChannel}`
      : `Doanh thu Q4 ${revDirectionVerb} ${fmtPct(pctChangeTotal !== null ? Math.abs(pctChangeTotal) : null)} so với Q3; ${revDirectionNoun} tập trung ở ngành hàng ${topCategory} và kênh ${topChannel}`;

  const i1Finding = `Doanh thu ghi nhận đổi từ ${fmtInt(q3Rev)} VNĐ (Q3) sang ${fmtInt(q4Rev)} VNĐ (Q4), chênh lệch ${fmtInt(totalDelta)} VNĐ (${fmtSignedPct(pctChangeTotal)}).`;

  const i1Evidence: string[] = decompOrder.map((dim) => {
    const top = diagOut.decomposition[dim].groups[0];
    if (!top) {
      return `Theo ${DECOMP_DIM_LABELS[dim]}: không có nhóm dữ liệu.`;
    }
    return `Theo ${DECOMP_DIM_LABELS[dim]}: ${top.group} đổi ${fmtInt(top.delta)} VNĐ (${fmtSignedPct(top.pctChange)}), chiếm ${fmtPct(top.shareOfTotalDelta)} tổng chênh lệch.`;
  });

  const topCatDriver = drivers.dimensions.category.find(
    (g) => g.group === topCategory
  );
  if (topCatDriver) {
    const c3 = topCatDriver.q3.completed;
    const c4 = topCatDriver.q4.completed;
    const aov3 = topCatDriver.q3.aov;
    const aov4 = topCatDriver.q4.aov;
    const qty3 = topCatDriver.q3.avgQuantity;
    const qty4 = topCatDriver.q4.avgQuantity;
    const price3 = topCatDriver.q3.avgUnitPrice;
    const price4 = topCatDriver.q4.avgUnitPrice;

    const effectSegment =
      topCatDriver.valueEffect !== null &&
      topCatDriver.volumeEffect !== null &&
      topCatDriver.deltaRevenue !== 0
        ? `; hiệu ứng giá trị mỗi giao dịch là ${fmtPct(topCatDriver.valueEffect / topCatDriver.deltaRevenue)} và hiệu ứng số giao dịch là ${fmtPct(topCatDriver.volumeEffect / topCatDriver.deltaRevenue)} của chênh lệch nhóm`
        : "";

    i1Evidence.push(
      `Trong ${topCategory}: số giao dịch COMPLETED ${fmtInt(c3)} → ${fmtInt(c4)}; giá trị mỗi giao dịch bình quân ${fmtInt(aov3)} → ${fmtInt(aov4)} VNĐ (${fmtSignedPct(topCatDriver.aovPct)})${effectSegment}; số lượng trung bình mỗi giao dịch ${fmtNum(qty3, 2)} → ${fmtNum(qty4, 2)} (${fmtSignedPct(topCatDriver.avgQuantityPct)}); đơn giá trung bình ${fmtInt(price3)} → ${fmtInt(price4)} VNĐ.`
    );
  }

  const i1: InsightItem = {
    id: "I1",
    category: "DOANH THU",
    headline: i1Headline,
    finding: i1Finding,
    evidence: i1Evidence,
    businessMeaning: `Doanh thu ${isDecrease ? "giảm" : "biến động"} không đều: một ngành hàng và một kênh chiếm phần lớn chênh lệch. Cần phân biệt chênh lệch đến từ số giao dịch hay từ giá trị mỗi giao dịch trước khi chọn biện pháp.`,
    nextChecks: [
      `Đối chiếu ${topCategory} theo đại lý và theo tuần để xác định phạm vi ${isDecrease ? "giảm" : "biến động"}.`,
      "Kiểm tra thông tin ngoài dữ liệu (khuyến mại, mùa vụ, tồn kho) vì dữ liệu hiện tại không cho biết lý do.",
    ],
    limitation:
      "Phân rã doanh thu được làm riêng cho từng chiều; không cộng đóng góp giữa các chiều. Mô tả thống kê, không suy ra quan hệ nhân quả.",
  };

  // ----- INSIGHT I2: HỦY ĐƠN, CHIẾT KHẤU VÀ BIÊN LỢI NHUẬN -----
  const { group: hotCh, anyCancelIncreased } = findHotChannel(
    drivers,
    topChannel
  );
  const hotChannel = hotCh.group;
  const cellTop = drivers.cells.find(
    (c) => c.channel === hotChannel && c.category === topCategory
  );

  const crTotalQ3 = drivers.totals.q3.cancelRate;
  const crTotalQ4 = drivers.totals.q4.cancelRate;
  const crTotalDiff =
    crTotalQ3 !== null && crTotalQ4 !== null ? crTotalQ4 - crTotalQ3 : null;
  const marginQ3 = kpiOut.kpis.q3.grossMargin;
  const marginQ4 = kpiOut.kpis.q4.grossMargin;
  const marginDiff =
    marginQ3 !== null && marginQ4 !== null ? marginQ4 - marginQ3 : null;

  const i2Headline = anyCancelIncreased
    ? `Kênh ${hotChannel} có tỷ lệ hủy đơn tăng mạnh nhất (${fmtPct(hotCh.q3.cancelRate)} → ${fmtPct(hotCh.q4.cancelRate)}) và chiết khấu trung bình thay đổi cùng kỳ`
    : `Tỷ lệ hủy đơn không tăng ở kênh nào; kênh ${hotChannel} có doanh thu đổi nhiều nhất`;

  const i2Finding = `Tỷ lệ giao dịch CANCELLED toàn công ty đổi từ ${fmtPct(crTotalQ3)} (Q3) sang ${fmtPct(crTotalQ4)} (Q4), ${fmtPP(crTotalDiff)}; biên lợi nhuận gộp đổi từ ${fmtPct(marginQ3)} sang ${fmtPct(marginQ4)} (${fmtPP(marginDiff)}).`;

  const i2Evidence: string[] = [
    `Kênh ${hotChannel}: tỷ lệ hủy ${fmtPct(hotCh.q3.cancelRate)} → ${fmtPct(hotCh.q4.cancelRate)} (${fmtPP(hotCh.cancelRateDelta)}); chiết khấu trung bình ${fmtPct(hotCh.q3.avgDiscount)} → ${fmtPct(hotCh.q4.avgDiscount)} (${fmtPP(hotCh.avgDiscountDelta)}); giá trị mỗi giao dịch bình quân ${fmtInt(hotCh.q3.aov)} → ${fmtInt(hotCh.q4.aov)} VNĐ (${fmtSignedPct(hotCh.aovPct)}).`,
  ];

  const otherChannels = drivers.dimensions.channel.filter(
    (c) => c.group !== hotChannel
  );
  if (otherChannels.length > 0) {
    const othersText = otherChannels
      .map(
        (c) =>
          `${c.group} tỷ lệ hủy ${fmtPP(c.cancelRateDelta)}, chiết khấu trung bình ${fmtPP(c.avgDiscountDelta)}`
      )
      .join("; ");
    i2Evidence.push(`Các kênh còn lại: ${othersText}.`);
  }

  if (cellTop) {
    const cellCr3 =
      cellTop.q3.rows === 0 ? null : cellTop.q3.cancelled / cellTop.q3.rows;
    const cellCr4 =
      cellTop.q4.rows === 0 ? null : cellTop.q4.cancelled / cellTop.q4.rows;
    i2Evidence.push(
      `Riêng giao dịch ${topCategory} của kênh ${hotChannel}: số lượng trung bình mỗi giao dịch ${fmtNum(cellTop.q3.avgQuantity, 2)} → ${fmtNum(cellTop.q4.avgQuantity, 2)}, tỷ lệ hủy ${fmtPct(cellCr3)} → ${fmtPct(cellCr4)}.`
    );
  }

  const i2: InsightItem = {
    id: "I2",
    category: "HỦY ĐƠN, CHIẾT KHẤU VÀ BIÊN LỢI NHUẬN",
    headline: i2Headline,
    finding: i2Finding,
    evidence: i2Evidence,
    businessMeaning: `Ở kênh ${hotChannel}, chiết khấu trung bình, tỷ lệ hủy đơn và giá trị mỗi giao dịch đổi cùng kỳ, trong khi biên lợi nhuận gộp toàn công ty đổi theo; các kênh khác ít đổi hơn. Đây là dấu hiệu cần ưu tiên kiểm tra, chưa phải kết luận về lý do.`,
    nextChecks: [
      `Rà soát chương trình chiết khấu của kênh ${hotChannel} trong Q4 (đại lý áp dụng, mức chiết khấu, thời điểm).`,
      "Bổ sung dữ liệu lý do hủy đơn vì dữ liệu hiện tại không có.",
    ],
    limitation:
      "Tỷ lệ hủy tính theo số giao dịch (CANCELLED chia tổng số giao dịch). Hai hiện tượng xảy ra cùng kênh và cùng kỳ chưa đủ để kết luận hiện tượng này làm đổi hiện tượng kia.",
  };

  // ----- INSIGHT I3: TỶ LỆ TRẢ LẠI -----
  const attrDims: readonly ReturnDimension[] = [
    "category",
    "region",
    "channel",
    "segment",
    "leadGroup",
  ];
  const baseAttr = diagOut.attribution.category;
  const rate3 = baseAttr.rate3;
  const rate4 = baseAttr.rate4;
  const deltaTotalPP = baseAttr.deltaTotalPP;
  const overallP = baseAttr.overallTest.pValue;

  let m = 0;
  let k = 0;
  const significantDetails: string[] = [];
  for (const dim of attrDims) {
    const dimAttr = diagOut.attribution[dim];
    for (const grp of dimAttr.groups) {
      if (grp.test.pValue !== null) {
        m += 1;
      }
      if (grp.significantAt5pct) {
        k += 1;
        significantDetails.push(
          `${RETURN_DIM_LABELS[dim]} ${grp.group} (p = ${fmtNum(grp.test.pValue, 4)})`
        );
      }
    }
  }

  const overallSig = overallP !== null && overallP < 0.05;
  const i3Headline =
    (!overallSig && k === 0)
      ? `Tỷ lệ trả lại gần như không đổi (${fmtPct(rate3)} → ${fmtPct(rate4)}) và không nhóm nào giải thích được thay đổi`
      : `Tỷ lệ trả lại đổi từ ${fmtPct(rate3)} sang ${fmtPct(rate4)}; có ${fmtInt(k)} nhóm có thay đổi đạt ý nghĩa thống kê 5%`;

  const pStatusText =
    overallP === null
      ? "không đủ điều kiện kiểm định hai tỷ lệ"
      : overallP >= 0.05
        ? "chưa đạt ý nghĩa thống kê ở mức 5%"
        : "đạt ý nghĩa thống kê ở mức 5%";

  const i3Finding = `Tỷ lệ trả lại (RETURNED chia tổng COMPLETED và RETURNED) là ${fmtPct(rate3)} ở Q3 và ${fmtPct(rate4)} ở Q4, đổi ${fmtPP(deltaTotalPP !== null ? deltaTotalPP / 100 : null)}; kiểm định hai tỷ lệ cho p = ${fmtNum(overallP, 4)} (${pStatusText}).`;

  const topContributorsText = attrDims
    .map((dim) => {
      const top = diagOut.attribution[dim].groups[0];
      const contribStr = top
        ? fmtPP(top.contributionPP !== null ? top.contributionPP / 100 : null)
        : "không tính được";
      return `${RETURN_DIM_LABELS[dim]} ${top?.group ?? "không có"} ${contribStr}`;
    })
    .join("; ");

  const leadRatesAll = diagOut.returnRates.leadGroup.groups
    .map((g) => g.year2025.returnRate)
    .filter((v): v is number => v !== null);
  const leadRangeSentence =
    leadRatesAll.length > 0
      ? `Tỷ lệ trả lại cả năm theo nhóm thời gian giao nằm trong khoảng ${fmtPct(Math.min(...leadRatesAll))} đến ${fmtPct(Math.max(...leadRatesAll))}.`
      : "Tỷ lệ trả lại cả năm theo nhóm thời gian giao: không tính được.";

  const corrEda = edaOut.correlation;
  const corrSentence =
    corrEda.spearman !== null
      ? `Spearman giữa lead_days và event_score_mean là ${fmtNum(corrEda.spearman, 4)} trên ${fmtInt(corrEda.pairs)} cặp (${corrEda.interpretation}).`
      : `Spearman giữa lead_days và event_score_mean trên ${fmtInt(corrEda.pairs)} cặp: không tính được (${corrEda.reason ?? corrEda.interpretation}).`;

  const i3Evidence: string[] = [
    `Trong ${fmtInt(m)} phép kiểm định theo nhóm (ngành hàng, vùng, kênh, phân khúc, nhóm thời gian giao), có ${fmtInt(k)} nhóm có p < 0,05.`,
    `Nhóm đóng góp lớn nhất (theo giá trị tuyệt đối) vào thay đổi của tỷ lệ trả lại: ${topContributorsText}.`,
    leadRangeSentence,
    corrSentence,
  ];
  if (k > 0 && significantDetails.length > 0) {
    i3Evidence.push(
      `Các nhóm có p < 0,05: ${significantDetails.join("; ")}.`
    );
  }

  const i3: InsightItem = {
    id: "I3",
    category: "TỶ LỆ TRẢ LẠI",
    headline: i3Headline,
    finding: i3Finding,
    evidence: i3Evidence,
    businessMeaning:
      "Doanh thu đổi nhiều nhưng tỷ lệ trả lại đổi rất ít và không tập trung ở nhóm nào; chưa có cơ sở để ưu tiên xử lý hàng trả lại trước doanh thu và đơn hủy.",
    nextChecks: [
      "Theo dõi tỷ lệ trả lại hàng tháng để xem có xu hướng rõ hơn khi có thêm dữ liệu.",
    ],
    limitation:
      "So sánh mô tả, không suy ra quan hệ nhân quả (đặc biệt không suy ra giao chậm làm tăng trả hàng). Kiểm định từng nhóm là so sánh nhiều lần nên cần thận trọng khi diễn giải mức p.",
  };

  // ----- ACTIONS A1, A2 -----
  const a1: ActionItem = {
    id: "A1",
    title: `Rà soát chiết khấu và đơn hủy của kênh ${hotChannel}`,
    owner: "Kinh doanh & Thương mại",
    audience: `Đại lý và đội kinh doanh kênh ${hotChannel}`,
    how: [
      `Lập danh sách đại lý kênh ${hotChannel} có chiết khấu trung bình Q4 cao nhất và số đơn hủy nhiều nhất (dữ liệu có mã đại lý trong bộ giao dịch).`,
      "Đối chiếu chính sách chiết khấu đã ban hành trong Q4 với mức chiết khấu thực tế và ghi nhận lý do hủy từ phía bán hàng.",
      "Quyết định điều chỉnh mức chiết khấu hoặc quy trình xác nhận đơn cho nhóm đại lý bất thường.",
    ],
    kpi: [
      `Chiết khấu trung bình kênh ${hotChannel}: hiện ${fmtPct(hotCh.q4.avgDiscount)} (Q3 ${fmtPct(hotCh.q3.avgDiscount)})`,
      `Tỷ lệ hủy đơn kênh ${hotChannel}: hiện ${fmtPct(hotCh.q4.cancelRate)} (Q3 ${fmtPct(hotCh.q3.cancelRate)})`,
      `Biên lợi nhuận gộp toàn công ty: hiện ${fmtPct(marginQ4)} (Q3 ${fmtPct(marginQ3)})`,
    ],
    limitation:
      "Dữ liệu không ghi lý do hủy hay quyết định chiết khấu; cần thông tin nội bộ để xác nhận trước khi đổi chính sách. Mục tiêu cho từng KPI do doanh nghiệp tự đặt; báo cáo này chỉ cung cấp mốc Q3 và Q4.",
    evidenceRefs: ["I2"],
  };

  const valEff = topCatDriver?.valueEffect ?? null;
  const volEff = topCatDriver?.volumeEffect ?? null;
  const preferValueEffect =
    valEff !== null &&
    volEff !== null &&
    Math.abs(valEff) >= Math.abs(volEff);

  const a2How = preferValueEffect
    ? [
        `So sánh số lượng trung bình mỗi giao dịch của ${topCategory} theo kênh và theo đại lý giữa Q3 và Q4 (hiện ${fmtNum(topCatDriver?.q3.avgQuantity, 2)} → ${fmtNum(topCatDriver?.q4.avgQuantity, 2)}).`,
        "Xác định nhóm đại lý giảm số lượng đặt nhiều nhất và trao đổi với họ về nhu cầu, tồn kho và lịch giao.",
        "Thử một chương trình đặt hàng theo gói số lượng cho nhóm đại lý đó và so sánh với nhóm đối chứng.",
      ]
    : [
        `So sánh số giao dịch COMPLETED của ${topCategory} theo kênh và theo đại lý giữa Q3 và Q4 (hiện ${fmtInt(topCatDriver?.q3.completed)} → ${fmtInt(topCatDriver?.q4.completed)}).`,
        "Xác định nhóm đại lý giảm số lần đặt nhiều nhất và trao đổi với họ về nhu cầu, tồn kho và lịch giao.",
        "Thử một chương trình khuyến khích đặt lại cho nhóm đại lý đó và so sánh với nhóm đối chứng.",
      ];

  const a2: ActionItem = {
    id: "A2",
    title: `Theo dõi kích thước đơn hàng của ngành ${topCategory}`,
    owner: "Marketing & Danh mục sản phẩm",
    audience: `Danh mục ${topCategory} và các đại lý đặt hàng ngành này`,
    how: a2How,
    kpi: [
      `Số lượng trung bình mỗi giao dịch COMPLETED của ${topCategory} (Q3 ${fmtNum(topCatDriver?.q3.avgQuantity, 2)}, Q4 ${fmtNum(topCatDriver?.q4.avgQuantity, 2)})`,
      `Giá trị mỗi giao dịch bình quân của ${topCategory} (Q3 ${fmtInt(topCatDriver?.q3.aov)}, Q4 ${fmtInt(topCatDriver?.q4.aov)} VNĐ)`,
      `Doanh thu ${topCategory} theo tháng`,
    ],
    limitation:
      "Chưa biết lý do thay đổi (mùa vụ, tồn kho, cạnh tranh, chương trình khuyến mại) vì dữ liệu không có; chương trình thử nghiệm cần nhóm đối chứng mới đánh giá được hiệu quả.",
    evidenceRefs: ["I1"],
  };

  const result: BuildInsightsResult = {
    insights: [i1, i2, i3],
    actions: [a1, a2],
    comparable: true,
    generatedBy: "rules",
  };

  scanForbiddenStrings(result.insights, "insights");
  scanForbiddenStrings(result.actions, "actions");
  return result;
}
