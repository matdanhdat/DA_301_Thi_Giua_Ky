import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { POST } from "../app/api/gate1/route";
import { parseCsv } from "../lib/csv";
import { gate1, REQUIRED_COLUMNS } from "../lib/gate1";

const FIXTURES_DIR = path.join(process.cwd(), "tests", "fixtures");
const DATA_DIR = path.join(process.cwd(), "data_de03");

function readFixture(name: string): string {
  return fs.readFileSync(path.join(FIXTURES_DIR, name), "utf8");
}

test("parseCsv handles BOM, quotes, commas, newlines, blank lines, and keeps cell whitespace", () => {
  const sample =
    '\uFEFF  record_id , note , branch_id \r\n' +
    'D03-1,"line1,\n""quoted"",end", u020 \r\n' +
    "\r\n" +
    "   \n" +
    'D03-2,"plain",U001\n';

  const parsed = parseCsv(sample);
  assert.deepEqual(parsed.headers, ["record_id", "note", "branch_id"]);
  assert.equal(parsed.rows.length, 2);
  assert.deepEqual(parsed.rows[0], {
    record_id: "D03-1",
    note: 'line1,\n"quoted",end',
    branch_id: " u020 ",
  });
  assert.deepEqual(parsed.rows[1], {
    record_id: "D03-2",
    note: "plain",
    branch_id: "U001",
  });
});

test("fixture empty.csv fails with EMPTY_FILE", () => {
  const res = gate1("empty.csv", readFixture("empty.csv"));
  assert.equal(res.ok, false);
  assert.ok(res.errors.some((err) => err.startsWith("EMPTY_FILE")));
});

test("fixture whitespace.csv fails with EMPTY_FILE", () => {
  const res = gate1("whitespace.csv", readFixture("whitespace.csv"));
  assert.equal(res.ok, false);
  assert.ok(res.errors.some((err) => err.startsWith("EMPTY_FILE")));
});

test("fixture header_only.csv fails with HEADER_ONLY", () => {
  const res = gate1("header_only.csv", readFixture("header_only.csv"));
  assert.equal(res.ok, false);
  assert.equal(res.rowCount, 0);
  assert.ok(res.errors.some((err) => err.startsWith("HEADER_ONLY")));
});

test("fixture missing_col.csv fails with MISSING_COLUMNS for quantity", () => {
  const res = gate1("missing_col.csv", readFixture("missing_col.csv"));
  assert.equal(res.ok, false);
  assert.ok(
    res.errors.some(
      (err) => err.startsWith("MISSING_COLUMNS") && err.includes("quantity")
    )
  );
});

test("fixture text_only.csv fails with NUMERIC_ALL_TEXT for unit_price", () => {
  const res = gate1("text_only.csv", readFixture("text_only.csv"));
  assert.equal(res.ok, false);
  assert.ok(
    res.errors.some(
      (err) => err.startsWith("NUMERIC_ALL_TEXT") && err.includes("unit_price")
    )
  );
});

test("numeric column with only empty cells fails with NUMERIC_ALL_TEXT", () => {
  const csv =
    "record_id,record_date,branch_id,product_id,dealer_id,channel,quantity,unit_price,unit_cost,discount_rate,status,lead_days\n" +
    "D03-1,2025-01-01,U001,P001,C001,DIRECT,10,20000,15000,0.1,COMPLETED,\n" +
    "D03-2,2025-01-02,U001,P001,C001,DIRECT,5,20000,15000,0.1,COMPLETED,   \n";
  const res = gate1("empty_num.csv", csv);
  assert.equal(res.ok, false);
  assert.ok(
    res.errors.some(
      (err) => err.startsWith("NUMERIC_ALL_TEXT") && err.includes("lead_days")
    )
  );
});

test("case-insensitive header mapping and unknown column warning", () => {
  const csv =
    " RECORD_ID ,Record_Date,BRANCH_ID,product_id,dealer_id,channel,quantity,unit_price,unit_cost,discount_rate,status,lead_days,extra_col\n" +
    "D03-1,2025-01-01,U001,P001,C001,DIRECT,10,20000,15000,0.1,COMPLETED,5,abc\n";
  const res = gate1("extra_col.csv", csv);
  assert.equal(res.ok, true);
  assert.equal(res.rowCount, 1);
  assert.ok(res.warnings.some((w) => w.includes("extra_col")));
  assert.ok(
    res.warnings.some((w) => w.includes("dữ liệu quá ít, kết quả có thể kém tin cậy"))
  );
});

test("fixture good_small.csv passes with rowCount=5 and low-row warning", () => {
  const res = gate1("good_small.csv", readFixture("good_small.csv"));
  assert.equal(res.ok, true);
  assert.equal(res.errors.length, 0);
  assert.equal(res.rowCount, 5);
  assert.ok(
    res.warnings.some((w) =>
      w.includes("dữ liệu quá ít, kết quả có thể kém tin cậy")
    )
  );
});

test("real data_de03/source_A.csv passes gate1 with rowCount=24000", () => {
  const textA = fs.readFileSync(path.join(DATA_DIR, "source_A.csv"), "utf8");
  const res = gate1("source_A.csv", textA);
  assert.equal(res.ok, true);
  assert.equal(res.errors.length, 0);
  assert.equal(res.warnings.length, 0);
  assert.equal(res.rowCount, 24000);
  assert.deepEqual(res.mappedHeaders, [...REQUIRED_COLUMNS]);
});

test("real data_de03/source_B.csv passes gate1 with rowCount=24480 and standard mappedHeaders", () => {
  const textB = fs.readFileSync(path.join(DATA_DIR, "source_B.csv"), "utf8");
  const res = gate1("source_B.csv", textB);
  assert.equal(res.ok, true);
  assert.equal(res.errors.length, 0);
  assert.equal(res.warnings.length, 0);
  assert.equal(res.rowCount, 24480);
  assert.deepEqual(res.mappedHeaders, [...REQUIRED_COLUMNS]);
});

test("POST /api/gate1 validates de03 dataset, uploaded text, and enforces 4MB limit", async () => {
  const de03Req = new Request("http://localhost/api/gate1", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ dataset: "de03" }),
  });
  const de03Res = await POST(de03Req);
  assert.equal(de03Res.status, 200);
  const de03Json = (await de03Res.json()) as {
    results: Array<{ fileName: string; ok: boolean; rowCount: number }>;
    allOk: boolean;
  };
  assert.equal(de03Json.allOk, true);
  assert.equal(de03Json.results.length, 2);
  assert.equal(de03Json.results[0].fileName, "source_A.csv");
  assert.equal(de03Json.results[0].rowCount, 24000);
  assert.equal(de03Json.results[1].fileName, "source_B.csv");
  assert.equal(de03Json.results[1].rowCount, 24480);

  const uploadReq = new Request("http://localhost/api/gate1", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      fileName: "good_small.csv",
      text: readFixture("good_small.csv"),
    }),
  });
  const uploadRes = await POST(uploadReq);
  assert.equal(uploadRes.status, 200);
  const uploadJson = (await uploadRes.json()) as {
    results: Array<{ fileName: string; ok: boolean; rowCount: number }>;
    allOk: boolean;
  };
  assert.equal(uploadJson.allOk, true);
  assert.equal(uploadJson.results[0].rowCount, 5);

  const oversizedText = "a".repeat(4 * 1024 * 1024 + 1);
  const bigReq = new Request("http://localhost/api/gate1", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ fileName: "too_big.csv", text: oversizedText }),
  });
  const bigRes = await POST(bigReq);
  assert.equal(bigRes.status, 413);
});
