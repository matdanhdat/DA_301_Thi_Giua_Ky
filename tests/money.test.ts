import assert from "node:assert/strict";
import test from "node:test";
import type { StandardRow } from "../lib/columns";
import { enrich } from "../lib/enrich";
import { costRounded, parseDecimalToScaled, revenueRounded } from "../lib/money";

test("parseDecimalToScaled parses clean decimals and throws on invalid formats", () => {
  assert.deepEqual(parseDecimalToScaled("0"), { int: BigInt(0), scale: 0 });
  assert.deepEqual(parseDecimalToScaled("22000"), {
    int: BigInt(22000),
    scale: 0,
  });
  assert.deepEqual(parseDecimalToScaled("0.125"), {
    int: BigInt(125),
    scale: 3,
  });
  assert.deepEqual(parseDecimalToScaled("-10.50"), {
    int: BigInt(-1050),
    scale: 2,
  });

  assert.throws(() => parseDecimalToScaled("abc"));
  assert.throws(() => parseDecimalToScaled("53,700"));
  assert.throws(() => parseDecimalToScaled(""));
  assert.throws(() => parseDecimalToScaled("10."));
  assert.throws(() => parseDecimalToScaled(".5"));
});

test("revenueRounded computes exact ROUND_HALF_UP revenue with BigInt", () => {
  assert.equal(revenueRounded(16, "22000", "0.15"), 299200);
  assert.equal(revenueRounded(1, "100", "0.125"), 88);
  assert.equal(revenueRounded(1, "99", "0.5"), 50);
  assert.equal(revenueRounded(1, "1", "0.5"), 1);
  assert.equal(revenueRounded(3, "33333", "0"), 99999);
  assert.equal(revenueRounded(5, "53700", "1"), 0);
  assert.equal(revenueRounded(1, "53700", "0"), 53700);
});

test("costRounded computes exact ROUND_HALF_UP cost with BigInt", () => {
  assert.equal(costRounded(7, "14520"), 101640);
  assert.equal(costRounded(3, "10.5"), 32);
  assert.equal(costRounded(1, "0"), 0);
});

test("revenueRounded and costRounded throw on non-numeric strings", () => {
  assert.throws(() => revenueRounded("abc", "100", "0"));
  assert.throws(() => revenueRounded(1, "not_available", "0"));
  assert.throws(() => revenueRounded(1, "100", "xyz"));
  assert.throws(() => costRounded(2, "bad_cost"));
});

test("RETURNED and CANCELLED rows always yield revenue=0 and cost=0 in enrich", () => {
  const sampleRows: StandardRow[] = [
    {
      record_id: "D03-R",
      record_date: "2025-03-01",
      branch_id: "U001",
      product_id: "P001",
      dealer_id: "C00001",
      channel: "DIRECT",
      quantity: "10",
      unit_price: "22000",
      unit_cost: "14520",
      discount_rate: "0.1",
      status: "RETURNED",
      lead_days: "5",
      sourceFile: "test.csv",
      sourceRow: 1,
    },
    {
      record_id: "D03-C",
      record_date: "2025-03-02",
      branch_id: "U001",
      product_id: "P001",
      dealer_id: "C00001",
      channel: "DIRECT",
      quantity: "5",
      unit_price: "30000",
      unit_cost: "20000",
      discount_rate: "0",
      status: "CANCELLED",
      lead_days: "2",
      sourceFile: "test.csv",
      sourceRow: 2,
    },
  ];

  const dims = {
    unitsText: "branch_id,unit_name,region\nU001,CN1,bac\n",
    itemsText: "product_id,item_name,category,standard_price,sla_days\nP001,SP1,fresh_milk,22000,3\n",
    partiesText: "dealer_id,segment\nC00001,new\n",
  };

  const res = enrich(sampleRows, dims, "event_id,record_id,event_type,event_date,event_score\n");
  assert.equal(res.rows.length, 2);
  assert.equal(res.rows[0].revenue, 0);
  assert.equal(res.rows[0].cost, 0);
  assert.equal(res.rows[0].grossProfit, 0);
  assert.equal(res.rows[1].revenue, 0);
  assert.equal(res.rows[1].cost, 0);
  assert.equal(res.rows[1].grossProfit, 0);
});
