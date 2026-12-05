import assert from "node:assert/strict";
import test from "node:test";
import { normalTwoSidedP, twoProportionZTest } from "../lib/stats";

function assertNear(actual: number | null, expected: number, eps: number): void {
  assert.notEqual(actual, null);
  assert.ok(
    Math.abs((actual as number) - expected) <= eps,
    `Expected ${actual} to be within ${eps} of ${expected}`
  );
}

test("normalTwoSidedP(0) equals 1 and matches 1.96 / -1.96 within 1e-6", () => {
  assert.equal(normalTwoSidedP(0), 1);
  assertNear(normalTwoSidedP(1.96), 0.04999579, 1e-6);
  assert.equal(normalTwoSidedP(-1.96), normalTwoSidedP(1.96));
});

test("twoProportionZTest(50, 1000, 50, 1000) yields z=0 and pValue=1", () => {
  const res = twoProportionZTest(50, 1000, 50, 1000);
  assert.equal(res.z, 0);
  assert.equal(res.pValue, 1);
  assert.equal(res.diffPP, 0);
  assert.equal(res.reason, null);
});

test("twoProportionZTest returns z=null and pValue=null without NaN when n=0 or se=0", () => {
  const zeroN1 = twoProportionZTest(0, 0, 5, 100);
  assert.equal(zeroN1.z, null);
  assert.equal(zeroN1.pValue, null);
  assert.ok(zeroN1.reason);

  const zeroN2 = twoProportionZTest(5, 100, 0, 0);
  assert.equal(zeroN2.z, null);
  assert.equal(zeroN2.pValue, null);
  assert.ok(zeroN2.reason);

  const zeroSe = twoProportionZTest(0, 100, 0, 100);
  assert.equal(zeroSe.z, null);
  assert.equal(zeroSe.pValue, null);
  assert.ok(zeroSe.reason);

  const allOneSe = twoProportionZTest(100, 100, 100, 100);
  assert.equal(allOneSe.z, null);
  assert.equal(allOneSe.pValue, null);
  assert.ok(allOneSe.reason);
});

test("twoProportionZTest(30, 100, 45, 100) matches pooled z-test formula", () => {
  const res = twoProportionZTest(30, 100, 45, 100);
  const p1 = 30 / 100;
  const p2 = 45 / 100;
  const pPooled = 75 / 200;
  const se = Math.sqrt(pPooled * (1 - pPooled) * (1 / 100 + 1 / 100));
  const expectedZ = (p2 - p1) / se;
  const expectedP = normalTwoSidedP(expectedZ);

  assertNear(res.z, expectedZ, 1e-12);
  assertNear(res.pValue, expectedP, 1e-12);
  assertNear(res.z, 2.19089023, 1e-6);
  assertNear(res.pValue, 0.02845964, 1e-6);
});
