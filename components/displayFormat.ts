import { fmtInt, fmtNum } from "../lib/ui/format";

/**
 * Format raw technical tokens inside checkpoint detail strings for end-user display
 * without mutating underlying API values or reason codes.
 */
export function formatCheckpointDetailForUi(detail: string): string {
  // Format long decimal literals (3+ fractional digits) first, before thousand-dot grouping.
  const roundedDecimals = detail.replace(
    /([=:\s(])(-?\d+\.\d{3,})(?!(?:\d|\.\d))/g,
    (_full, prefix: string, numStr: string) => {
      const n = Number(numStr);
      return Number.isFinite(n) ? `${prefix}${fmtNum(n, 2)}` : `${prefix}${numStr}`;
    }
  );

  return roundedDecimals.replace(
    /\brawTotal=(\d+)\b/g,
    (_full, digits: string) => {
      const n = Number(digits);
      return Number.isFinite(n)
        ? `tổng dòng thô ${fmtInt(n)}`
        : `tổng dòng thô ${digits}`;
    }
  );
}
