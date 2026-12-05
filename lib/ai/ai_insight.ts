import type { ActionItem, InsightItem } from "../insights";
import type { InsightReport } from "../insights_run";
import { buildFactSheet, type FactSheet } from "./fact_sheet";
import {
  callGemini,
  resolveGeminiTimeoutMs,
  sanitizeSecret,
} from "./gemini";
import {
  type AiRewritePayload,
  type AiValidationResult,
  validateAiOutput,
} from "./validate";

export type AiStatus =
  | "used"
  | "not_configured"
  | "failed_fallback"
  | "skipped";

export type FieldSource = "gemini" | "rules";

export interface InsightProvenance {
  insights: Record<
    string,
    {
      headline: FieldSource;
      finding: FieldSource;
      businessMeaning: FieldSource;
    }
  >;
  actions: Record<
    string,
    {
      title: FieldSource;
    }
  >;
  executiveSummary: FieldSource;
}

export interface GenerateAiInsightsResult {
  generatedBy: FieldSource;
  insights: InsightItem[];
  actions: ActionItem[];
  executiveSummary: string;
  provenance: InsightProvenance;
  ai: {
    status: AiStatus;
    model: string | null;
    attempts: number;
    errorCode: string | null;
    validation: AiValidationResult;
    durationMs: number;
  };
}

export const SYSTEM_INSTRUCTION =
  "Bạn là biên tập viên báo cáo kinh doanh. Nhiệm vụ: viết lại câu chữ cho rõ ràng, tự nhiên bằng tiếng Việt. QUY TẮC BẮT BUỘC: (1) Chỉ dùng các con số và tên nhóm có trong dữ liệu được cung cấp; chép NGUYÊN VĂN từng con số (kể cả dấu chấm, dấu phẩy, dấu %), không làm tròn, không tự tính số mới, không thêm số liệu ngoài dữ liệu. (2) Giữ nguyên mọi tên nhóm viết hoa như FRESH_MILK, DIRECT. (3) Chỉ mô tả, tuyệt đối không nêu nguyên nhân hay quan hệ nhân quả; không dùng các từ: gây ra, nguyên nhân là, dẫn đến, khiến, bởi vì, do đó, chính vì, làm giảm, làm tăng, kéo giảm, kéo tăng, gây, là lý do. (4) Không thêm sự kiện, giả thuyết, mùa vụ, khuyến mại hay bất kỳ thông tin nào không có trong dữ liệu. (5) Giữ nguyên kết luận thống kê: nếu dữ liệu nói chưa đạt ý nghĩa thống kê thì phải giữ đúng ý đó. (6) Chỉ trả về JSON đúng cấu trúc yêu cầu, không thêm chữ nào ngoài JSON.";

/**
 * Strip optional markdown ```json ... ``` fences before JSON.parse.
 */
export function stripMarkdownJsonFence(raw: string): string {
  const trimmed = raw.trim();
  const match = /^```(?:json)?\s*\r?\n?([\s\S]*?)\r?\n?```$/i.exec(trimmed);
  return match ? match[1].trim() : trimmed;
}

/**
 * Build deterministic rule-based executive summary from the report's rule headlines.
 */
export function buildRuleExecutiveSummary(report: InsightReport): string {
  if (report.insights.length === 1 && report.insights[0].id === "I0") {
    return `${report.insights[0].headline.replace(/\.+$/, "")}.`;
  }
  const headlines = report.insights
    .slice(0, 3)
    .map((i) => i.headline.replace(/\.+$/, ""));
  return `${headlines.join(". ")}.`;
}

function buildProvenance(
  report: InsightReport,
  source: FieldSource
): InsightProvenance {
  const insights: InsightProvenance["insights"] = {};
  for (const ins of report.insights) {
    insights[ins.id] = {
      headline: source,
      finding: source,
      businessMeaning: source,
    };
  }
  const actions: InsightProvenance["actions"] = {};
  for (const act of report.actions) {
    actions[act.id] = {
      title: source,
    };
  }
  return {
    insights,
    actions,
    executiveSummary: source,
  };
}

function cloneRuleInsights(insights: readonly InsightItem[]): InsightItem[] {
  return insights.map((i) => ({
    ...i,
    evidence: [...i.evidence],
    nextChecks: [...i.nextChecks],
  }));
}

function cloneRuleActions(actions: readonly ActionItem[]): ActionItem[] {
  return actions.map((a) => ({
    ...a,
    how: [...a.how],
    kpi: [...a.kpi],
    evidenceRefs: [...a.evidenceRefs],
  }));
}

/**
 * Construct the deterministic user prompt embedding output schema and serialized FactSheet,
 * appending explicit repair instructions when retrying after a rejected attempt.
 */
export function buildUserPrompt(
  factSheet: FactSheet,
  repairErrors?: string[]
): string {
  const schemaSample = JSON.stringify(
    {
      insights: [
        {
          id: "I1",
          headline: "chuỗi tối đa 220 ký tự",
          finding: "chuỗi tối đa 700 ký tự",
          businessMeaning: "chuỗi tối đa 500 ký tự",
        },
        {
          id: "I2",
          headline: "...",
          finding: "...",
          businessMeaning: "...",
        },
        {
          id: "I3",
          headline: "...",
          finding: "...",
          businessMeaning: "...",
        },
      ],
      actions: [
        { id: "A1", title: "chuỗi tối đa 160 ký tự" },
        { id: "A2", title: "chuỗi tối đa 160 ký tự" },
      ],
      executiveSummary:
        "Tóm tắt 3 đến 4 câu cho lãnh đạo (tối đa 800 ký tự), chỉ dùng số có trong dữ liệu.",
    },
    null,
    2
  );

  const lines = [
    "Hãy viết lại cho rõ ràng và tự nhiên các trường: headline, finding, businessMeaning của 3 insight (I1, I2, I3), trường title của 2 hành động (A1, A2), và viết thêm executiveSummary (3 đến 4 câu tóm tắt cho lãnh đạo, chỉ dùng các con số có trong dữ liệu).",
    "Giữ nguyên các định danh viết hoa (như FRESH_MILK, DIRECT), các con số gốc và kết luận thống kê.",
    "",
    "Cấu trúc JSON trả về BẮT BUỘC:",
    schemaSample,
    "",
    "Dữ liệu tổng hợp (factSheet):",
    JSON.stringify(factSheet),
  ];

  if (repairErrors && repairErrors.length > 0) {
    lines.push(
      "",
      `LẦN TRƯỚC BỊ TỪ CHỐI VÌ CÁC LỖI SAU, hãy sửa: ${repairErrors.join("; ")}`
    );
  }

  return lines.join("\n");
}

function mergeAiFieldsIntoRuleReport(
  report: InsightReport,
  aiPayload: AiRewritePayload
): { insights: InsightItem[]; actions: ActionItem[]; executiveSummary: string } {
  const aiInsightMap = new Map(aiPayload.insights.map((i) => [i.id, i]));
  const aiActionMap = new Map(aiPayload.actions.map((a) => [a.id, a]));

  const mergedInsights: InsightItem[] = report.insights.map((ruleItem) => {
    const aiItem = aiInsightMap.get(ruleItem.id);
    if (!aiItem) {
      return {
        ...ruleItem,
        evidence: [...ruleItem.evidence],
        nextChecks: [...ruleItem.nextChecks],
      };
    }
    return {
      ...ruleItem,
      headline: aiItem.headline,
      finding: aiItem.finding,
      businessMeaning: aiItem.businessMeaning,
      evidence: [...ruleItem.evidence],
      nextChecks: [...ruleItem.nextChecks],
    };
  });

  const mergedActions: ActionItem[] = report.actions.map((ruleAction) => {
    const aiAction = aiActionMap.get(ruleAction.id);
    if (!aiAction) {
      return {
        ...ruleAction,
        how: [...ruleAction.how],
        kpi: [...ruleAction.kpi],
        evidenceRefs: [...ruleAction.evidenceRefs],
      };
    }
    return {
      ...ruleAction,
      title: aiAction.title,
      how: [...ruleAction.how],
      kpi: [...ruleAction.kpi],
      evidenceRefs: [...ruleAction.evidenceRefs],
    };
  });

  return {
    insights: mergedInsights,
    actions: mergedActions,
    executiveSummary: aiPayload.executiveSummary,
  };
}

/**
 * Rewrite insight/action phrasing via Gemini when configured and validated cleanly,
 * automatically retrying at most once with repair guidance and seamlessly falling
 * back to Module 11 rule-based text on any error, timeout, missing env, or validation failure.
 */
export async function generateAiInsights(
  report: InsightReport,
  deps?: { env?: Record<string, string | undefined> }
): Promise<GenerateAiInsightsResult> {
  const startedAt = performance.now();
  const env = deps?.env ?? process.env;
  const apiKey = env.GEMINI_API_KEY?.trim() || "";
  const modelRaw = env.GEMINI_MODEL?.trim() || "";
  const model = modelRaw.length > 0 ? modelRaw : null;

  const ruleInsights = cloneRuleInsights(report.insights);
  const ruleActions = cloneRuleActions(report.actions);
  const ruleExecSummary = buildRuleExecutiveSummary(report);
  const ruleProvenance = buildProvenance(report, "rules");

  // Uncomparable report (only I0) never invokes Gemini
  if (report.insights.length === 1 && report.insights[0].id === "I0") {
    return {
      generatedBy: "rules",
      insights: ruleInsights,
      actions: ruleActions,
      executiveSummary: ruleExecSummary,
      provenance: ruleProvenance,
      ai: {
        status: "skipped",
        model,
        attempts: 0,
        errorCode: null,
        validation: { passed: true, errors: [] },
        durationMs: Math.round(performance.now() - startedAt),
      },
    };
  }

  if (!apiKey || !model) {
    return {
      generatedBy: "rules",
      insights: ruleInsights,
      actions: ruleActions,
      executiveSummary: ruleExecSummary,
      provenance: ruleProvenance,
      ai: {
        status: "not_configured",
        model,
        attempts: 0,
        errorCode: null,
        validation: { passed: true, errors: [] },
        durationMs: Math.round(performance.now() - startedAt),
      },
    };
  }

  const factSheet = buildFactSheet(report);
  const timeoutMs = resolveGeminiTimeoutMs(env);

  let attempts = 0;
  let lastErrorCode: string | null = null;
  let lastValidation: AiValidationResult = { passed: false, errors: [] };
  let repairErrors: string[] | undefined;

  for (let attempt = 1; attempt <= 2; attempt++) {
    attempts = attempt;
    try {
      const prompt = buildUserPrompt(factSheet, repairErrors);
      const callRes = await callGemini({
        prompt,
        systemInstruction: SYSTEM_INSTRUCTION,
        apiKey,
        model,
        timeoutMs,
      });

      if (!callRes.ok) {
        lastErrorCode = callRes.errorCode;
        lastValidation = {
          passed: false,
          errors: [sanitizeSecret(callRes.message, apiKey)],
        };
        if (!callRes.retryable) {
          break;
        }
        repairErrors = [
          `Lỗi gọi dịch vụ lần trước (${callRes.errorCode}), hãy trả đúng JSON yêu cầu.`,
        ];
        continue;
      }

      const stripped = stripMarkdownJsonFence(callRes.text);
      let parsedJson: unknown;
      try {
        parsedJson = JSON.parse(stripped);
      } catch (parseErr) {
        const msg =
          parseErr instanceof Error ? parseErr.message : "JSON không hợp lệ";
        lastErrorCode = "AI_BAD_JSON";
        lastValidation = {
          passed: false,
          errors: [sanitizeSecret(`AI_BAD_JSON: ${msg}`, apiKey)],
        };
        repairErrors = [
          "Phản hồi lần trước không phải JSON hợp lệ; hãy chỉ trả về JSON đúng cấu trúc.",
        ];
        continue;
      }

      const validation = validateAiOutput(parsedJson, factSheet, report);
      const cleanValidationErrors = validation.errors.map((e) =>
        sanitizeSecret(e, apiKey)
      );

      if (!validation.passed) {
        lastErrorCode = "AI_VALIDATION_FAILED";
        lastValidation = {
          passed: false,
          errors: cleanValidationErrors,
        };
        repairErrors = cleanValidationErrors;
        continue;
      }

      const merged = mergeAiFieldsIntoRuleReport(
        report,
        parsedJson as AiRewritePayload
      );
      const geminiProvenance = buildProvenance(report, "gemini");

      return {
        generatedBy: "gemini",
        insights: merged.insights,
        actions: merged.actions,
        executiveSummary: merged.executiveSummary,
        provenance: geminiProvenance,
        ai: {
          status: "used",
          model,
          attempts,
          errorCode: null,
          validation: { passed: true, errors: [] },
          durationMs: Math.round(performance.now() - startedAt),
        },
      };
    } catch (unexpected) {
      const msg =
        unexpected instanceof Error
          ? unexpected.message
          : String(unexpected ?? "AI_UNEXPECTED_ERROR");
      lastErrorCode = "AI_BAD_RESPONSE";
      lastValidation = {
        passed: false,
        errors: [sanitizeSecret(msg, apiKey)],
      };
      break;
    }
  }

  return {
    generatedBy: "rules",
    insights: ruleInsights,
    actions: ruleActions,
    executiveSummary: ruleExecSummary,
    provenance: ruleProvenance,
    ai: {
      status: "failed_fallback",
      model,
      attempts,
      errorCode: lastErrorCode,
      validation: {
        passed: false,
        errors: lastValidation.errors.map((e) => sanitizeSecret(e, apiKey)),
      },
      durationMs: Math.round(performance.now() - startedAt),
    },
  };
}
