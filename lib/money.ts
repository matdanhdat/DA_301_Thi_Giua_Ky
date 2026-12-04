export interface ScaledDecimal {
  int: bigint;
  scale: number;
}

const BIGINT_ZERO = BigInt(0);
const BIGINT_ONE = BigInt(1);
const BIGINT_TWO = BigInt(2);
const BIGINT_TEN = BigInt(10);

function pow10(exp: number): bigint {
  let result = BIGINT_ONE;
  for (let i = 0; i < exp; i++) {
    result *= BIGINT_TEN;
  }
  return result;
}

/**
 * Parse a clean decimal string matching "-?\\d+(\\.\\d+)?" into an exact BigInt
 * scaled integer and decimal place count.
 */
export function parseDecimalToScaled(s: string): ScaledDecimal {
  if (typeof s !== "string") {
    throw new Error("INVALID_DECIMAL: Giá trị đầu vào phải là chuỗi số.");
  }

  const match = /^(-?)(\d+)(?:\.(\d+))?$/.exec(s);
  if (!match) {
    throw new Error(
      `INVALID_DECIMAL: Chuỗi số không đúng định dạng "-?\\d+(\\.\\d+)?": "${s}"`
    );
  }

  const sign = match[1];
  const intPart = match[2];
  const fracPart = match[3] ?? "";
  const scale = fracPart.length;
  const int = BigInt(`${sign}${intPart}${fracPart}`);

  return { int, scale };
}

function toDecimalString(value: string | number): string {
  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      throw new Error(`INVALID_DECIMAL: Số không hữu hạn: ${value}`);
    }
    return String(value);
  }
  return value;
}

function roundHalfUp(numerator: bigint, denominator: bigint): number {
  if (denominator <= BIGINT_ZERO) {
    throw new Error("INVALID_DENOMINATOR: Mẫu số phải lớn hơn 0.");
  }
  if (numerator < BIGINT_ZERO) {
    throw new Error(
      `NEGATIVE_RESULT: Kết quả tính tiền không được âm (${numerator.toString()}).`
    );
  }

  const quotient = numerator / denominator;
  const remainder = numerator % denominator;
  const rounded =
    remainder * BIGINT_TWO >= denominator ? quotient + BIGINT_ONE : quotient;

  const num = Number(rounded);
  if (!Number.isSafeInteger(num)) {
    throw new Error(
      `UNSAFE_INTEGER: Giá trị tiền vượt quá Number.MAX_SAFE_INTEGER: ${rounded.toString()}`
    );
  }

  return num;
}

/**
 * Compute ROUND_HALF_UP(quantity * unitPrice * (1 - discountRate)) using exact BigInt arithmetic.
 */
export function revenueRounded(
  quantity: string | number,
  unitPrice: string | number,
  discountRate: string | number
): number {
  const q = parseDecimalToScaled(toDecimalString(quantity));
  const p = parseDecimalToScaled(toDecimalString(unitPrice));
  const d = parseDecimalToScaled(toDecimalString(discountRate));

  const discountScaleFactor = pow10(d.scale);
  const oneMinusDiscountInt = discountScaleFactor - d.int;

  if (
    q.int < BIGINT_ZERO ||
    p.int < BIGINT_ZERO ||
    d.int < BIGINT_ZERO ||
    oneMinusDiscountInt < BIGINT_ZERO
  ) {
    throw new Error(
      "INVALID_MONEY_INPUT: Số lượng, đơn giá không được âm và tỷ lệ giảm giá phải nằm trong [0, 1]."
    );
  }

  const numerator = q.int * p.int * oneMinusDiscountInt;
  const denominator = pow10(q.scale + p.scale + d.scale);

  return roundHalfUp(numerator, denominator);
}

/**
 * Compute ROUND_HALF_UP(quantity * unitCost) using exact BigInt arithmetic.
 */
export function costRounded(
  quantity: string | number,
  unitCost: string | number
): number {
  const q = parseDecimalToScaled(toDecimalString(quantity));
  const c = parseDecimalToScaled(toDecimalString(unitCost));

  if (q.int < BIGINT_ZERO || c.int < BIGINT_ZERO) {
    throw new Error(
      "INVALID_MONEY_INPUT: Số lượng và đơn giá vốn không được âm."
    );
  }

  const numerator = q.int * c.int;
  const denominator = pow10(q.scale + c.scale);

  return roundHalfUp(numerator, denominator);
}
