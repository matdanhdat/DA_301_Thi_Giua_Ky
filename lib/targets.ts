import fs from "node:fs";
import path from "node:path";
import { parseCsv } from "./csv";

export type TargetMap = Map<string, number>;

export function makeTargetKey(month: string, branchId: string): string {
  return `${month}|${branchId}`;
}

/**
 * Load revenue targets from targets.csv (or provided CSV text), normalizing
 * branch_id with trim + uppercase, validating non-negative integer revenue_target,
 * and throwing DUPLICATE_TARGET_KEY on duplicate (month, branch_id).
 */
export function loadTargets(text?: string): TargetMap {
  const csvText =
    typeof text === "string"
      ? text
      : fs.readFileSync(
          path.join(process.cwd(), "data_de03", "targets.csv"),
          "utf8"
        );

  const { rows } = parseCsv(csvText);
  const targets: TargetMap = new Map<string, number>();

  for (const row of rows) {
    const month = (row.month ?? "").trim();
    const branchId = (row.branch_id ?? "").trim().toUpperCase();
    const rawTarget = (row.revenue_target ?? "").trim();

    if (month === "" || branchId === "") {
      throw new Error(
        `INVALID_TARGET_KEY: Thiếu month hoặc branch_id trong targets.csv ("${month}", "${branchId}").`
      );
    }

    if (!/^\d+$/.test(rawTarget)) {
      throw new Error(
        `INVALID_TARGET_VALUE: revenue_target phải là số nguyên không âm cho (${month}, ${branchId}), nhận được "${rawTarget}".`
      );
    }

    const revenueTarget = Number(rawTarget);
    if (!Number.isSafeInteger(revenueTarget)) {
      throw new Error(
        `INVALID_TARGET_VALUE: revenue_target vượt quá số nguyên an toàn cho (${month}, ${branchId}).`
      );
    }

    const key = makeTargetKey(month, branchId);
    if (targets.has(key)) {
      throw new Error(
        `DUPLICATE_TARGET_KEY: Trùng khóa mục tiêu (${month}, ${branchId}).`
      );
    }

    targets.set(key, revenueTarget);
  }

  return targets;
}
