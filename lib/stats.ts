export interface TwoProportionZTestResult {
  z: number | null;
  pValue: number | null;
  p1: number | null;
  p2: number | null;
  diffPP: number | null;
  reason: string | null;
}

/**
 * Complementary error function erfc(x) using Abramowitz-Stegun 7.1.26
 * (max absolute error < 1.5e-7, well under 1e-6).
 */
export function erfc(x: number): number {
  if (!Number.isFinite(x)) {
    return x > 0 ? 0 : 2;
  }
  if (x === 0) {
    return 1;
  }
  if (x < 0) {
    return 2 - erfc(-x);
  }

  const a1 = 0.254829592;
  const a2 = -0.284496736;
  const a3 = 1.421413741;
  const a4 = -1.453152027;
  const a5 = 1.061405429;
  const p = 0.3275911;

  const t = 1 / (1 + p * x);
  const poly = ((((a5 * t + a4) * t + a3) * t + a2) * t + a1) * t;
  return poly * Math.exp(-x * x);
}

/**
 * Two-sided standard normal p-value: erfc(|z| / sqrt(2)).
 */
export function normalTwoSidedP(z: number): number {
  if (z === 0) {
    return 1;
  }
  return erfc(Math.abs(z) / Math.SQRT2);
}

/**
 * Pooled two-proportion z-test comparing x1/n1 vs x2/n2.
 * Returns z = null and pValue = null with reason if n1 <= 0, n2 <= 0, or se = 0.
 */
export function twoProportionZTest(
  x1: number,
  n1: number,
  x2: number,
  n2: number
): TwoProportionZTestResult {
  if (n1 <= 0 || n2 <= 0) {
    const p1 = n1 > 0 ? x1 / n1 : null;
    const p2 = n2 > 0 ? x2 / n2 : null;
    return {
      z: null,
      pValue: null,
      p1,
      p2,
      diffPP: p1 !== null && p2 !== null ? (p2 - p1) * 100 : null,
      reason: `Mẫu số bằng 0 (n1=${n1}, n2=${n2}) nên không thể chạy kiểm định z.`,
    };
  }

  const p1 = x1 / n1;
  const p2 = x2 / n2;
  const diffPP = (p2 - p1) * 100;
  const pooled = (x1 + x2) / (n1 + n2);
  const se = Math.sqrt(pooled * (1 - pooled) * (1 / n1 + 1 / n2));

  if (!Number.isFinite(se) || se === 0) {
    return {
      z: null,
      pValue: null,
      p1,
      p2,
      diffPP,
      reason:
        "Sai số chuẩn se bằng 0 (tỷ lệ gộp bằng 0 hoặc 1) nên không thể chạy kiểm định z.",
    };
  }

  const z = (p2 - p1) / se;
  const pValue = normalTwoSidedP(z);

  return {
    z,
    pValue,
    p1,
    p2,
    diffPP,
    reason: null,
  };
}
