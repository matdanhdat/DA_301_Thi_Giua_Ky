import { FORBIDDEN_CAUSAL_PHRASES } from "../insights";
import type { InsightReport } from "../insights_run";
import { collectAllowedNumbers, type FactSheet } from "./fact_sheet";

export interface AiInsightRewrite {
  id: string;
  headline: string;
  finding: string;
  businessMeaning: string;
}

export interface AiActionRewrite {
  id: string;
  title: string;
}

export interface AiRewritePayload {
  insights: AiInsightRewrite[];
  actions: AiActionRewrite[];
  executiveSummary: string;
}

export interface AiValidationResult {
  passed: boolean;
  errors: string[];
}

export const EXTRA_FORBIDDEN_CAUSAL_PHRASES = [
  "là lý do",
  "lý do là",
  "làm giảm",
  "làm tăng",
  "kéo giảm",
  "kéo tăng",
  "gây",
  "tác động của",
  "nhờ vào",
  "bị ảnh hưởng bởi",
] as const;

const ALL_CAUSAL_PHRASES: readonly string[] = [
  ...FORBIDDEN_CAUSAL_PHRASES,
  ...EXTRA_FORBIDDEN_CAUSAL_PHRASES,
];

const FORBIDDEN_TECHNICAL_SUBSTRINGS = [
  "undefined",
  "NaN",
  "Infinity",
  "null",
  "```",
  "http",
  "<",
  ">",
] as const;

const EXPECTED_INSIGHT_IDS = ["I1", "I2", "I3"] as const;
const EXPECTED_ACTION_IDS = ["A1", "A2"] as const;

const MAX_LENGTHS = {
  headline: 220,
  finding: 700,
  businessMeaning: 500,
  title: 160,
  executiveSummary: 800,
} as const;

// Match Vietnamese numbers (thousands "." and decimals ",") with optional leading sign and trailing "%".
// Exclude tokens glued immediately before or after a Unicode letter, digit, or underscore (e.g. Q3, P75, I1, A2).
const NUMBER_TOKEN_REGEX =
  /(?<![\p{L}\d_])[+\-\u2212]?\d+(?:\.\d+)*(?:,\d+)?%?(?![\p{L}\d_])/gu;

const UPPER_ANCHOR_REGEX = /[A-Z][A-Z_]{2,}/g;

/**
 * Extract Vietnamese-formatted number tokens from text, ignoring identifiers such
 * as Q3, Q4, P75, I1, A2, H1, and normalizing by stripping +/-, %, and trailing dots/commas.
 */
export function extractNumberTokens(text: string): string[] {
  if (typeof text !== "string" || text.length === 0) {
    return [];
  }

  const out: string[] = [];
  const matches = text.matchAll(NUMBER_TOKEN_REGEX);
  for (const m of matches) {
    const raw = m[0];
    const normalized = raw
      .replace(/^[+\-\u2212]+/, "")
      .replace(/[.,%]+$/, "");
    if (normalized.length > 0 && /\d/.test(normalized)) {
      out.push(normalized);
    }
  }
  return out;
}

function checkCausalAndTechnical(
  text: string,
  fieldLabel: string,
  errors: string[]
): void {
  const lower = text.toLowerCase();
  for (const phrase of ALL_CAUSAL_PHRASES) {
    if (lower.includes(phrase.toLowerCase())) {
      errors.push(
        `NHAN_QUA: Cụm bị cấm "${phrase}" trong ${fieldLabel}`
      );
    }
  }

  for (const token of FORBIDDEN_TECHNICAL_SUBSTRINGS) {
    const hit =
      token === "http" ? lower.includes("http") : text.includes(token);
    if (hit) {
      errors.push(
        `CHUOI_CAM: Chuỗi cấm "${token}" trong ${fieldLabel}`
      );
    }
  }
}

function checkAnchors(
  ruleText: string,
  aiText: string,
  fieldLabel: string,
  checkNumbers: boolean,
  errors: string[]
): void {
  const upperAnchors = new Set(ruleText.match(UPPER_ANCHOR_REGEX) ?? []);
  for (const anchor of upperAnchors) {
    if (!aiText.includes(anchor)) {
      errors.push(`MAT_NEO: ${anchor} trong ${fieldLabel}`);
    }
  }

  if (checkNumbers) {
    const ruleNumbers = new Set(extractNumberTokens(ruleText));
    const aiNumbers = new Set(extractNumberTokens(aiText));
    for (const numTok of ruleNumbers) {
      if (!aiNumbers.has(numTok)) {
        errors.push(`MAT_NEO: ${numTok} trong ${fieldLabel}`);
      }
    }
  }
}

/**
 * Strictly validate an AI rewrite payload against the rule-based report and factSheet,
 * verifying schema, lengths, allowed numbers (SO_BIA), anti-causality, forbidden strings,
 * mandatory anchors (MAT_NEO), I3 statistical conclusion consistency, and I1 direction.
 */
export function validateAiOutput(
  aiJson: unknown,
  factSheet: FactSheet,
  ruleReport: InsightReport
): AiValidationResult {
  const errors: string[] = [];

  if (!aiJson || typeof aiJson !== "object" || Array.isArray(aiJson)) {
    return {
      passed: false,
      errors: ["CAU_TRUC: Phản hồi AI phải là JSON object."],
    };
  }

  const candidate = aiJson as Record<string, unknown>;
  const textEntries: { label: string; text: string }[] = [];

  // (1) Structure & lengths
  const rawInsights = candidate.insights;
  if (!Array.isArray(rawInsights)) {
    errors.push("CAU_TRUC: Thiếu hoặc sai kiểu mảng insights.");
  } else {
    if (rawInsights.length !== EXPECTED_INSIGHT_IDS.length) {
      errors.push(
        `CAU_TRUC: insights phải có đúng ${EXPECTED_INSIGHT_IDS.length} phần tử (nhận ${rawInsights.length}).`
      );
    }

    for (let idx = 0; idx < EXPECTED_INSIGHT_IDS.length; idx++) {
      const expectedId = EXPECTED_INSIGHT_IDS[idx];
      const item = rawInsights[idx] as Record<string, unknown> | undefined;
      if (!item || typeof item !== "object" || Array.isArray(item)) {
        errors.push(`CAU_TRUC: insights[${idx}] không phải object.`);
        continue;
      }
      if (item.id !== expectedId) {
        errors.push(
          `CAU_TRUC: insights[${idx}].id phải là "${expectedId}" theo đúng thứ tự (nhận "${String(item.id)}").`
        );
      }

      for (const key of ["headline", "finding", "businessMeaning"] as const) {
        const val = item[key];
        const fieldLabel = `${expectedId}.${key}`;
        if (typeof val !== "string" || val.trim().length === 0) {
          errors.push(`CAU_TRUC: ${fieldLabel} phải là chuỗi không rỗng.`);
        } else {
          const maxLen = MAX_LENGTHS[key];
          if (val.length > maxLen) {
            errors.push(
              `CAU_TRUC: ${fieldLabel} dài ${val.length} vượt tối đa ${maxLen} ký tự.`
            );
          }
          textEntries.push({ label: fieldLabel, text: val });
        }
      }
    }
  }

  const rawActions = candidate.actions;
  if (!Array.isArray(rawActions)) {
    errors.push("CAU_TRUC: Thiếu hoặc sai kiểu mảng actions.");
  } else {
    if (rawActions.length !== EXPECTED_ACTION_IDS.length) {
      errors.push(
        `CAU_TRUC: actions phải có đúng ${EXPECTED_ACTION_IDS.length} phần tử (nhận ${rawActions.length}).`
      );
    }

    for (let idx = 0; idx < EXPECTED_ACTION_IDS.length; idx++) {
      const expectedId = EXPECTED_ACTION_IDS[idx];
      const item = rawActions[idx] as Record<string, unknown> | undefined;
      if (!item || typeof item !== "object" || Array.isArray(item)) {
        errors.push(`CAU_TRUC: actions[${idx}] không phải object.`);
        continue;
      }
      if (item.id !== expectedId) {
        errors.push(
          `CAU_TRUC: actions[${idx}].id phải là "${expectedId}" theo đúng thứ tự (nhận "${String(item.id)}").`
        );
      }

      const val = item.title;
      const fieldLabel = `${expectedId}.title`;
      if (typeof val !== "string" || val.trim().length === 0) {
        errors.push(`CAU_TRUC: ${fieldLabel} phải là chuỗi không rỗng.`);
      } else {
        if (val.length > MAX_LENGTHS.title) {
          errors.push(
            `CAU_TRUC: ${fieldLabel} dài ${val.length} vượt tối đa ${MAX_LENGTHS.title} ký tự.`
          );
        }
        textEntries.push({ label: fieldLabel, text: val });
      }
    }
  }

  const execSummary = candidate.executiveSummary;
  if (typeof execSummary !== "string" || execSummary.trim().length === 0) {
    errors.push("CAU_TRUC: executiveSummary phải là chuỗi không rỗng.");
  } else {
    if (execSummary.length > MAX_LENGTHS.executiveSummary) {
      errors.push(
        `CAU_TRUC: executiveSummary dài ${execSummary.length} vượt tối đa ${MAX_LENGTHS.executiveSummary} ký tự.`
      );
    }
    textEntries.push({ label: "executiveSummary", text: execSummary });
  }

  // (2) Numbers, (3) Causal phrases, (4) Forbidden substrings
  const allowedNumbers = collectAllowedNumbers(factSheet);
  allowedNumbers.add("2025");

  for (const { label, text } of textEntries) {
    for (const tok of extractNumberTokens(text)) {
      if (!allowedNumbers.has(tok)) {
        errors.push(`SO_BIA: ${tok} trong ${label}`);
      }
    }
    checkCausalAndTechnical(text, label, errors);
  }

  // (5) Mandatory anchors vs corresponding rule fields
  const ruleInsightMap = new Map(ruleReport.insights.map((i) => [i.id, i]));
  const aiInsightMap = new Map<string, Record<string, unknown>>();
  if (Array.isArray(rawInsights)) {
    for (const item of rawInsights) {
      if (item && typeof item === "object" && !Array.isArray(item)) {
        const rec = item as Record<string, unknown>;
        if (typeof rec.id === "string") {
          aiInsightMap.set(rec.id, rec);
        }
      }
    }
  }

  for (const id of EXPECTED_INSIGHT_IDS) {
    const ruleIns = ruleInsightMap.get(id);
    const aiIns = aiInsightMap.get(id);
    if (!ruleIns || !aiIns) continue;

    for (const key of ["headline", "finding", "businessMeaning"] as const) {
      const aiVal = aiIns[key];
      if (typeof aiVal === "string" && aiVal.trim().length > 0) {
        const checkNumbers = !(
          key === "businessMeaning" &&
          (id === "I1" || id === "I3")
        );
        checkAnchors(ruleIns[key], aiVal, `${id}.${key}`, checkNumbers, errors);
      }
    }
  }

  const ruleActionMap = new Map(ruleReport.actions.map((a) => [a.id, a]));
  const aiActionMap = new Map<string, Record<string, unknown>>();
  if (Array.isArray(rawActions)) {
    for (const item of rawActions) {
      if (item && typeof item === "object" && !Array.isArray(item)) {
        const rec = item as Record<string, unknown>;
        if (typeof rec.id === "string") {
          aiActionMap.set(rec.id, rec);
        }
      }
    }
  }

  for (const id of EXPECTED_ACTION_IDS) {
    const ruleAct = ruleActionMap.get(id);
    const aiAct = aiActionMap.get(id);
    if (!ruleAct || !aiAct) continue;

    const aiTitle = aiAct.title;
    if (typeof aiTitle === "string" && aiTitle.trim().length > 0) {
      checkAnchors(ruleAct.title, aiTitle, `${id}.title`, true, errors);
    }
  }

  // (6) I3 statistical significance conclusion consistency
  const ruleI3 = ruleInsightMap.get("I3");
  const aiI3 = aiInsightMap.get("I3");
  if (
    ruleI3 &&
    aiI3 &&
    ruleI3.finding.toLowerCase().includes("chưa đạt ý nghĩa thống kê")
  ) {
    const aiI3Finding =
      typeof aiI3.finding === "string" ? aiI3.finding.toLowerCase() : "";
    if (!aiI3Finding.includes("chưa đạt ý nghĩa thống kê")) {
      errors.push(
        'SAI_KET_LUAN_THONG_KE: I3.finding phải giữ đúng cụm "chưa đạt ý nghĩa thống kê".'
      );
    }

    const aiI3Headline =
      typeof aiI3.headline === "string" ? aiI3.headline.toLowerCase() : "";
    const strippedHeadline = aiI3Headline.replace(
      /chưa đạt ý nghĩa thống kê/g,
      ""
    );
    if (strippedHeadline.includes("có ý nghĩa thống kê")) {
      errors.push(
        'SAI_KET_LUAN_THONG_KE: I3.headline không được khẳng định "có ý nghĩa thống kê" khi chưa đạt ý nghĩa thống kê.'
      );
    }
  }

  // (7) I1 headline direction consistency
  const ruleI1 = ruleInsightMap.get("I1");
  const aiI1 = aiInsightMap.get("I1");
  if (ruleI1 && aiI1 && typeof aiI1.headline === "string") {
    const ruleHead = ruleI1.headline.toLowerCase();
    const aiHead = aiI1.headline.toLowerCase();
    if (ruleHead.includes("giảm") && aiHead.includes("tăng")) {
      errors.push(
        'SAI_HUONG: I1.headline bản luật là "giảm" nhưng bản AI chứa "tăng".'
      );
    } else if (ruleHead.includes("tăng") && aiHead.includes("giảm")) {
      errors.push(
        'SAI_HUONG: I1.headline bản luật là "tăng" nhưng bản AI chứa "giảm".'
      );
    }
  }

  return {
    passed: errors.length === 0,
    errors,
  };
}
