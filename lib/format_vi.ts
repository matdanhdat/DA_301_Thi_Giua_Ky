const NOT_AVAILABLE = "không tính được";

function isValidNumber(value: number | null | undefined): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

/**
 * Round |value| to `decimals` digits using exact decimal ROUND_HALF_UP on a fixed
 * decimal expansion, avoiding binary floating-point ".5" rounding artifacts.
 */
function roundHalfUpAbsParts(
  absValue: number,
  decimals: number
): { intPart: string; fracPart: string; isZero: boolean } {
  const safeDecimals = Math.max(0, Math.trunc(decimals));

  if (absValue === 0) {
    return {
      intPart: "0",
      fracPart: "0".repeat(safeDecimals),
      isZero: true,
    };
  }

  if (safeDecimals === 0 && Number.isSafeInteger(absValue)) {
    const intPart = String(absValue);
    return { intPart, fracPart: "", isZero: intPart === "0" };
  }

  // Expand extra precision digits so representations like 1.005 -> "1.0050000000"
  // round cleanly HALF_UP at the target decimal place.
  const extraDigits = safeDecimals === 0 ? 8 : 8;
  const fixed =
    absValue < 1e20
      ? absValue.toFixed(Math.min(100, safeDecimals + extraDigits))
      : Math.round(absValue).toFixed(0);

  const dotIdx = fixed.indexOf(".");
  const rawInt = dotIdx >= 0 ? fixed.slice(0, dotIdx) : fixed;
  const rawFrac = dotIdx >= 0 ? fixed.slice(dotIdx + 1) : "";
  const paddedFrac = rawFrac.padEnd(safeDecimals + 1, "0");

  const keptFrac = paddedFrac.slice(0, safeDecimals);
  const nextDigit = paddedFrac.charCodeAt(safeDecimals) - 48;

  const digits = (rawInt + keptFrac).split("").map((ch) => ch.charCodeAt(0) - 48);
  if (nextDigit >= 5) {
    let carry = 1;
    for (let i = digits.length - 1; i >= 0 && carry > 0; i--) {
      const sum = digits[i] + carry;
      digits[i] = sum % 10;
      carry = Math.floor(sum / 10);
    }
    if (carry > 0) {
      digits.unshift(carry);
    }
  }

  const allStr = digits.map((d) => String(d)).join("");
  const splitAt = allStr.length - safeDecimals;
  const intPart = splitAt > 0 ? allStr.slice(0, splitAt) : "0";
  const fracPart = safeDecimals > 0 ? allStr.slice(splitAt).padStart(safeDecimals, "0") : "";
  const isZero =
    intPart === "0" && (fracPart === "" || /^0+$/.test(fracPart));

  return { intPart, fracPart, isZero };
}

function groupThousands(intPart: string): string {
  return intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
}

/**
 * Format an integer rounded with ROUND_HALF_UP using Vietnamese dot grouping
 * and ASCII minus sign "-".
 */
export function fmtInt(n: number | null | undefined): string {
  if (!isValidNumber(n)) {
    return NOT_AVAILABLE;
  }
  const { intPart, isZero } = roundHalfUpAbsParts(Math.abs(n), 0);
  const sign = n < 0 && !isZero ? "-" : "";
  return `${sign}${groupThousands(intPart)}`;
}

/**
 * Format with exact `d` decimal places using ROUND_HALF_UP, Vietnamese "." thousands
 * separator and "," decimal separator, and ASCII "-" negative sign.
 */
export function fmtNum(
  x: number | null | undefined,
  d: number
): string {
  if (!isValidNumber(x) || !isValidNumber(d) || d < 0) {
    return NOT_AVAILABLE;
  }
  const safeD = Math.trunc(d);
  if (safeD === 0) {
    return fmtInt(x);
  }
  const { intPart, fracPart, isZero } = roundHalfUpAbsParts(Math.abs(x), safeD);
  const sign = x < 0 && !isZero ? "-" : "";
  return `${sign}${groupThousands(intPart)},${fracPart}`;
}

/**
 * Format integer without decimals; if fractional, round up to 2 decimal places
 * and trim trailing zeros (e.g. 1044767.5 -> "1.044.767,5").
 */
export function fmtAuto(x: number | null | undefined): string {
  if (!isValidNumber(x)) {
    return NOT_AVAILABLE;
  }
  const { intPart, fracPart, isZero } = roundHalfUpAbsParts(Math.abs(x), 2);
  const trimmedFrac = fracPart.replace(/0+$/, "");
  const sign = x < 0 && !isZero ? "-" : "";
  const grouped = groupThousands(intPart);
  return trimmedFrac ? `${sign}${grouped},${trimmedFrac}` : `${sign}${grouped}`;
}

/**
 * Format a proportion ratio as percentage with 2 decimal places (e.g. 0.1416 -> "14,16%").
 */
export function fmtPct(x: number | null | undefined): string {
  if (!isValidNumber(x)) {
    return NOT_AVAILABLE;
  }
  const pct = x * 100;
  const { intPart, fracPart, isZero } = roundHalfUpAbsParts(Math.abs(pct), 2);
  const sign = pct < 0 && !isZero ? "-" : "";
  return `${sign}${groupThousands(intPart)},${fracPart}%`;
}

/**
 * Format a proportion ratio with explicit "+" for positive values (e.g. 0.00265 -> "+0,27%").
 */
export function fmtSignedPct(x: number | null | undefined): string {
  if (!isValidNumber(x)) {
    return NOT_AVAILABLE;
  }
  const pct = x * 100;
  const { intPart, fracPart, isZero } = roundHalfUpAbsParts(Math.abs(pct), 2);
  const sign = isZero ? "" : pct > 0 ? "+" : "-";
  return `${sign}${groupThousands(intPart)},${fracPart}%`;
}

/**
 * Format the difference between two proportions as percentage points with explicit sign
 * (0 -> "0,00 điểm phần trăm").
 */
export function fmtPP(x: number | null | undefined): string {
  if (!isValidNumber(x)) {
    return NOT_AVAILABLE;
  }
  const pp = x * 100;
  const { intPart, fracPart, isZero } = roundHalfUpAbsParts(Math.abs(pp), 2);
  const sign = isZero ? "" : pp > 0 ? "+" : "-";
  return `${sign}${groupThousands(intPart)},${fracPart} điểm phần trăm`;
}
