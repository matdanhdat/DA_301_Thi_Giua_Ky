import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { POST } from "../app/api/prepare/route";
import { mapRowToStandard } from "../lib/columns";
import { loadDimensions, type Dimensions } from "../lib/dimensions";
import { prepare } from "../lib/prepare";

const DATA_DIR = path.join(process.cwd(), "data_de03");

const TEST_DIMENSIONS: Dimensions = {
  branch_id: new Set(["U012", "U013"]),
  product_id: new Set(["P001", "P002"]),
  dealer_id: new Set(["C001", "C002"]),
};

const STANDARD_HEADER =
  "record_id,record_date,branch_id,product_id,dealer_id,channel,quantity,unit_price,unit_cost,discount_rate,status,lead_days";

test("mapRowToStandard maps src_ prefixes and case-insensitive headers with source metadata", () => {
  const mappedA = mapRowToStandard(
    {
      " Record_ID ": "D03-1",
      BRANCH_ID: "u012",
    },
    [" Record_ID ", "BRANCH_ID"],
    "source_A.csv",
    7
  );
  assert.equal(mappedA.record_id, "D03-1");
  assert.equal(mappedA.branch_id, "u012");
  assert.equal(mappedA.sourceFile, "source_A.csv");
  assert.equal(mappedA.sourceRow, 7);

  const mappedB = mapRowToStandard(
    {
      src_record_id: "D03-2",
      SRC_UNIT_PRICE: "53,700",
    },
    ["src_record_id", "SRC_UNIT_PRICE"],
    "source_B.csv",
    3
  );
  assert.equal(mappedB.record_id, "D03-2");
  assert.equal(mappedB.unit_price, "53,700");
  assert.equal(mappedB.sourceFile, "source_B.csv");
  assert.equal(mappedB.sourceRow, 3);
});

test("loadDimensions loads trimmed and uppercased branch_id, product_id, dealer_id Sets", () => {
  const dims = loadDimensions();
  assert.equal(dims.branch_id.has("U001"), true);
  assert.equal(dims.branch_id.has("U030"), true);
  assert.equal(dims.product_id.has("P001"), true);
  assert.equal(dims.product_id.has("P120"), true);
  assert.equal(dims.dealer_id.has("C00001"), true);
  assert.equal(dims.dealer_id.has("C06000"), true);
});

test("normalization trims whitespace, uppercases code/enum fields, normalizes valid dates and thousand commas, and keeps valid outliers", () => {
  const csv =
    `${STANDARD_HEADER}\n` +
    ' d03-100 ,31/12/2025, u012 , p001 , c001 , direct ,999999,"53,700",35000,0.05, completed ,14\n';

  const res = prepare([{ fileName: "test.csv", text: csv }], TEST_DIMENSIONS);
  assert.equal(res.reconciliation.rawRows, 1);
  assert.equal(res.reconciliation.clean, 1);
  assert.equal(res.reconciliation.quarantine, 0);
  assert.equal(res.reconciliation.duplicates, 0);
  assert.equal(res.reconciliation.balanced, true);

  const row = res.clean[0];
  assert.equal(row.record_id, "D03-100");
  assert.equal(row.record_date, "2025-12-31");
  assert.equal(row.branch_id, "U012");
  assert.equal(row.product_id, "P001");
  assert.equal(row.dealer_id, "C001");
  assert.equal(row.channel, "DIRECT");
  assert.equal(row.status, "COMPLETED");
  assert.equal(row.quantity, "999999");
  assert.equal(row.unit_price, "53700");
});

test("validation catches BAD_DATE (2025-02-30), BAD_discount_rate (1.2), BAD_quantity (0), MISSING_record_id, negative values, bad enums, and collects all reasons", () => {
  const csv =
    `${STANDARD_HEADER}\n` +
    "D03-BAD-DATE,2025-02-30,U012,P001,C001,DIRECT,10,20000,15000,0.1,COMPLETED,5\n" +
    "D03-BAD-DISC,2025-03-01,U012,P001,C001,DIRECT,10,20000,15000,1.2,COMPLETED,5\n" +
    "D03-BAD-QTY,2025-03-01,U012,P001,C001,DIRECT,0,20000,15000,0.1,COMPLETED,5\n" +
    "   ,2025-03-01,U012,P001,C001,DIRECT,10,20000,15000,0.1,COMPLETED,5\n" +
    "D03-MULTI,bad-date,U999,P999,C999,ONLINE,-5,-10,-20,-0.5,PENDING,1.5\n" +
    "D03-EMPTY-NUM,2025-03-01,U012,P001,C001,DIRECT,10,,15000,0.1,COMPLETED,5\n";

  const res = prepare([{ fileName: "rules.csv", text: csv }], TEST_DIMENSIONS);
  assert.equal(res.reconciliation.rawRows, 6);
  assert.equal(res.reconciliation.clean, 0);
  assert.equal(res.reconciliation.quarantine, 6);
  assert.equal(res.reconciliation.duplicates, 0);
  assert.equal(res.reconciliation.balanced, true);

  assert.deepEqual(res.quarantine[0].reasons, ["MISSING_record_id"]);
  assert.equal(res.quarantine[0].sourceRow, 4);

  assert.deepEqual(res.quarantine[1].reasons, ["BAD_DATE"]);
  assert.deepEqual(res.quarantine[2].reasons, ["BAD_discount_rate"]);
  assert.deepEqual(res.quarantine[3].reasons, ["BAD_quantity"]);

  assert.deepEqual(res.quarantine[4].reasons, [
    "BAD_DATE",
    "FK_branch_id",
    "FK_product_id",
    "FK_dealer_id",
    "BAD_CHANNEL",
    "BAD_STATUS",
    "BAD_quantity",
    "NEGATIVE_unit_price",
    "NEGATIVE_unit_cost",
    "BAD_discount_rate",
    "BAD_lead_days",
  ]);

  assert.deepEqual(res.quarantine[5].reasons, ["MISSING_unit_price"]);
});

test("identical duplicates keep first row and send subsequent rows to duplicates; conflicting duplicates send whole group to quarantine", () => {
  const fileA =
    `${STANDARD_HEADER}\n` +
    'D03-DUP,31/12/2025,u012,p001,c001,direct,10,"53,700",35000,0.1,completed,3\n' +
    "D03-CONF,2025-05-01,U012,P001,C001,DIRECT,10,20000,15000,0.1,COMPLETED,3\n";

  const fileB =
    "src_record_id,src_record_date,src_branch_id,src_product_id,src_dealer_id,src_channel,src_quantity,src_unit_price,src_unit_cost,src_discount_rate,src_status,src_lead_days\n" +
    "d03-dup,2025-12-31,U012,P001,C001,DIRECT,10.0,53700,35000.0,0.10,COMPLETED,3\n" +
    "D03-CONF,2025-05-01,U012,P001,C001,DIRECT,99,20000,15000,0.1,COMPLETED,3\n";

  const res = prepare(
    [
      { fileName: "source_B.csv", text: fileB },
      { fileName: "source_A.csv", text: fileA },
    ],
    TEST_DIMENSIONS
  );

  assert.equal(res.reconciliation.rawRows, 4);
  assert.equal(res.reconciliation.clean, 1);
  assert.equal(res.reconciliation.duplicates, 1);
  assert.equal(res.reconciliation.quarantine, 2);
  assert.equal(res.reconciliation.balanced, true);

  assert.equal(res.clean[0].sourceFile, "source_A.csv");
  assert.equal(res.clean[0].sourceRow, 1);
  assert.equal(res.duplicates[0].sourceFile, "source_B.csv");
  assert.equal(res.duplicates[0].sourceRow, 1);
  assert.equal(res.duplicates[0].reason, "DUPLICATE_OF_source_A.csv:1");

  assert.equal(res.quarantine.length, 2);
  assert.deepEqual(res.quarantine[0].reasons, ["CONFLICTING_DUPLICATE_GROUP"]);
  assert.deepEqual(res.quarantine[1].reasons, ["CONFLICTING_DUPLICATE_GROUP"]);
  assert.equal(res.reasonCounts.CONFLICTING_DUPLICATE_GROUP, 2);
});

test("reconciliation stays balanced for arbitrary inputs including empty dataset", () => {
  const emptyRes = prepare(
    [{ fileName: "empty.csv", text: `${STANDARD_HEADER}\n` }],
    TEST_DIMENSIONS
  );
  assert.deepEqual(emptyRes.reconciliation, {
    rawRows: 0,
    clean: 0,
    quarantine: 0,
    duplicates: 0,
    balanced: true,
  });
  assert.equal(emptyRes.cleanRatio, 0);

  const mixedCsv =
    `${STANDARD_HEADER}\n` +
    "D03-1,2025-01-01,U012,P001,C001,DIRECT,10,20000,15000,0.1,COMPLETED,2\n" +
    "D03-1,2025-01-01,U012,P001,C001,DIRECT,10,20000,15000,0.1,COMPLETED,2\n" +
    "D03-2,2025-01-01,U012,P001,C001,DIRECT,10,abc,15000,0.1,COMPLETED,2\n" +
    ",2025-01-01,U012,P001,C001,DIRECT,10,20000,15000,0.1,COMPLETED,2\n";
  const mixedRes = prepare(
    [{ fileName: "mixed.csv", text: mixedCsv }],
    TEST_DIMENSIONS
  );
  assert.equal(mixedRes.reconciliation.rawRows, 4);
  assert.equal(
    mixedRes.reconciliation.clean +
      mixedRes.reconciliation.quarantine +
      mixedRes.reconciliation.duplicates,
    4
  );
  assert.equal(mixedRes.reconciliation.balanced, true);
});

test("real data_de03 source_A.csv + source_B.csv matches exact expected counts and 6 reasonCodes", () => {
  const textA = fs.readFileSync(path.join(DATA_DIR, "source_A.csv"), "utf8");
  const textB = fs.readFileSync(path.join(DATA_DIR, "source_B.csv"), "utf8");

  const res = prepare([
    { fileName: "source_A.csv", text: textA },
    { fileName: "source_B.csv", text: textB },
  ]);

  assert.deepEqual(res.reconciliation, {
    rawRows: 48480,
    clean: 45120,
    quarantine: 2880,
    duplicates: 480,
    balanced: true,
  });

  assert.equal(
    Object.hasOwn(res.reasonCounts, "CONFLICTING_DUPLICATE_GROUP"),
    false
  );
  assert.equal(Object.keys(res.reasonCounts).length, 6);

  assert.deepEqual(res.reasonCounts, {
    FK_product_id: 480,
    NOT_NUMERIC_unit_price: 480,
    BAD_discount_rate: 480,
    BAD_quantity: 480,
    BAD_DATE: 480,
    MISSING_branch_id: 480,
  });
});

test("POST /api/prepare returns reconciliation, reasonCounts, cleanRatio, durationMs, and max 5 samples per bucket", async () => {
  const req = new Request("http://localhost/api/prepare", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ dataset: "de03" }),
  });

  const res = await POST(req);
  assert.equal(res.status, 200);
  const json = (await res.json()) as {
    reconciliation: {
      rawRows: number;
      clean: number;
      quarantine: number;
      duplicates: number;
      balanced: boolean;
    };
    reasonCounts: Record<string, number>;
    cleanRatio: number;
    durationMs: number;
    samples: {
      clean: unknown[];
      quarantine: unknown[];
      duplicates: unknown[];
    };
  };

  assert.equal(json.reconciliation.rawRows, 48480);
  assert.equal(json.reconciliation.clean, 45120);
  assert.equal(json.reconciliation.quarantine, 2880);
  assert.equal(json.reconciliation.duplicates, 480);
  assert.equal(json.reconciliation.balanced, true);
  assert.equal(json.cleanRatio, 45120 / 48480);
  assert.equal(typeof json.durationMs, "number");
  assert.ok(json.durationMs >= 0);
  assert.equal(json.samples.clean.length, 5);
  assert.equal(json.samples.quarantine.length, 5);
  assert.equal(json.samples.duplicates.length, 5);

  const badReq = new Request("http://localhost/api/prepare", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ dataset: "other" }),
  });
  const badRes = await POST(badReq);
  assert.equal(badRes.status, 400);
});
