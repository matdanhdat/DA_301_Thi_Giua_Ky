import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { POST } from "../app/api/enrich/route";
import type { StandardRow } from "../lib/columns";
import { enrich } from "../lib/enrich";
import { aggregateEvents } from "../lib/events";
import { prepare } from "../lib/prepare";

const DATA_DIR = path.join(process.cwd(), "data_de03");

test("aggregateEvents normalizes record_id, filters to validRecordIds, counts orphans, and ignores non-numeric scores", () => {
  const eventsCsv =
    "event_id,record_id,event_type,event_date,event_score\n" +
    "E1, d03-1 ,CLAIM,2025-01-02,4\n" +
    "E2,D03-1,CLAIM,2025-01-03,not_a_number\n" +
    "E3,D03-1,CLAIM,2025-01-04,2\n" +
    "E4,D03-ORPHAN,CLAIM,2025-01-05,5\n";

  const validIds = new Set(["D03-1", "D03-2"]);
  const { events, stats } = aggregateEvents(eventsCsv, validIds);

  assert.deepEqual(stats, {
    totalEventRows: 4,
    matchedEventRows: 3,
    orphanEventRows: 1,
  });
  assert.equal(events.has("D03-ORPHAN"), false);
  assert.deepEqual(events.get("D03-1"), {
    event_count: 3,
    event_score_mean: 3,
  });
  assert.equal(events.get("D03-2"), undefined);
});

test("enrich throws DUPLICATE_DIMENSION_KEY when a dimension key has conflicting attributes", () => {
  const row: StandardRow = {
    record_id: "D03-1",
    record_date: "2025-01-15",
    branch_id: "U001",
    product_id: "P001",
    dealer_id: "C00001",
    channel: "DIRECT",
    quantity: "2",
    unit_price: "10000",
    unit_cost: "5000",
    discount_rate: "0",
    status: "COMPLETED",
    lead_days: "3",
    sourceFile: "test.csv",
    sourceRow: 1,
  };

  assert.throws(
    () =>
      enrich(
        [row],
        {
          unitsText:
            "branch_id,unit_name,region\nU001,CN1,BAC\nU001,CN1,NAM\n",
          itemsText:
            "product_id,item_name,category,standard_price,sla_days\nP001,SP1,CHEESE,10000,2\n",
          partiesText: "dealer_id,segment\nC00001,NEW\n",
        },
        "event_id,record_id,event_type,event_date,event_score\n"
      ),
    /DUPLICATE_DIMENSION_KEY/
  );
});

test("real data_de03 prepare + enrich matches exact counts, financials, events, null means, and dimension domains", () => {
  const textA = fs.readFileSync(path.join(DATA_DIR, "source_A.csv"), "utf8");
  const textB = fs.readFileSync(path.join(DATA_DIR, "source_B.csv"), "utf8");
  const eventsText = fs.readFileSync(path.join(DATA_DIR, "events.csv"), "utf8");

  const prep = prepare([
    { fileName: "source_A.csv", text: textA },
    { fileName: "source_B.csv", text: textB },
  ]);
  const res = enrich(prep.clean, undefined, eventsText);

  assert.equal(res.summary.rows, 45120);
  assert.deepEqual(res.summary.statusCounts, {
    COMPLETED: 39880,
    RETURNED: 2209,
    CANCELLED: 3031,
  });

  assert.equal(res.summary.totalRevenue, 32418510810);
  assert.equal(res.summary.totalGrossProfit, 9134611616);

  const expectedRevenueByMonth: Record<string, number> = {
    "2025-01": 2788466373,
    "2025-02": 2576636937,
    "2025-03": 2974320253,
    "2025-04": 2743513548,
    "2025-05": 2768018671,
    "2025-06": 2790736783,
    "2025-07": 2783786218,
    "2025-08": 2904728394,
    "2025-09": 2800956515,
    "2025-10": 2448621522,
    "2025-11": 2455898675,
    "2025-12": 2382826921,
  };
  assert.deepEqual(res.summary.revenueByMonth, expectedRevenueByMonth);
  const sumOfMonths = Object.values(res.summary.revenueByMonth).reduce(
    (acc, val) => acc + val,
    0
  );
  assert.equal(sumOfMonths, res.summary.totalRevenue);

  assert.deepEqual(res.summary.events, {
    totalEventRows: 72172,
    matchedEventRows: 67818,
    orphanEventRows: 4354,
  });
  assert.equal(res.summary.rowsWithEvents, 33887);
  assert.equal(res.summary.rowsWithoutEvents, 11233);
  assert.equal(res.summary.completedRowsWithEvents, 29887);

  const regions = new Set<string>();
  const segments = new Set<string>();
  const categories = new Set<string>();

  for (const row of res.rows) {
    if (row.event_count === 0) {
      assert.equal(row.event_score_mean, null);
    }
    if (row.status !== "COMPLETED") {
      assert.equal(row.revenue, 0);
      assert.equal(row.cost, 0);
      assert.equal(row.grossProfit, 0);
    }
    regions.add(row.region);
    segments.add(row.segment);
    categories.add(row.category);
  }

  assert.deepEqual([...regions].sort(), ["BAC", "NAM", "TRUNG"]);
  assert.deepEqual([...segments].sort(), ["NEW", "PRIORITY", "REGULAR"]);
  assert.deepEqual(
    [...categories].sort(),
    ["CHEESE", "FRESH_MILK", "NUT_MILK", "YOGURT"]
  );
});

test("POST /api/enrich returns exact summary, max 5 samples, durationMs, and 400 on bad dataset", async () => {
  const req = new Request("http://localhost/api/enrich", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ dataset: "de03" }),
  });

  const res = await POST(req);
  assert.equal(res.status, 200);
  const json = (await res.json()) as {
    rows: number;
    statusCounts: { COMPLETED: number; RETURNED: number; CANCELLED: number };
    totalRevenue: number;
    totalGrossProfit: number;
    revenueByMonth: Record<string, number>;
    events: {
      totalEventRows: number;
      matchedEventRows: number;
      orphanEventRows: number;
    };
    rowsWithEvents: number;
    rowsWithoutEvents: number;
    completedRowsWithEvents: number;
    durationMs: number;
    samples: unknown[];
  };

  assert.equal(json.rows, 45120);
  assert.deepEqual(json.statusCounts, {
    COMPLETED: 39880,
    RETURNED: 2209,
    CANCELLED: 3031,
  });
  assert.equal(json.totalRevenue, 32418510810);
  assert.equal(json.totalGrossProfit, 9134611616);
  assert.deepEqual(json.events, {
    totalEventRows: 72172,
    matchedEventRows: 67818,
    orphanEventRows: 4354,
  });
  assert.equal(json.rowsWithEvents, 33887);
  assert.equal(json.rowsWithoutEvents, 11233);
  assert.equal(json.completedRowsWithEvents, 29887);
  assert.equal(typeof json.durationMs, "number");
  assert.ok(json.durationMs >= 0);
  assert.equal(json.samples.length, 5);
  assert.equal(Object.hasOwn(json, "rows") && typeof json.rows === "number", true);

  const badReq = new Request("http://localhost/api/enrich", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ dataset: "other" }),
  });
  const badRes = await POST(badReq);
  assert.equal(badRes.status, 400);
});
