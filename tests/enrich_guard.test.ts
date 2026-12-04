import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import type { StandardRow } from "../lib/columns";
import { enrich, type DimensionTextsInput } from "../lib/enrich";
import { aggregateEvents } from "../lib/events";
import { prepare } from "../lib/prepare";

const DATA_DIR = path.join(process.cwd(), "data_de03");

const VALID_DIMS: DimensionTextsInput = {
  unitsText: "branch_id,unit_name,region\nU001,CN1,BAC\n",
  itemsText:
    "product_id,item_name,category,standard_price,sla_days\nP001,SP1,CHEESE,20000,3\n",
  partiesText: "dealer_id,segment\nC00001,NEW\n",
};

const EMPTY_EVENTS = "event_id,record_id,event_type,event_date,event_score\n";

function makeCleanRow(overrides: Partial<StandardRow> = {}): StandardRow {
  return {
    record_id: "D03-0001",
    record_date: "2025-03-01",
    branch_id: "U001",
    product_id: "P001",
    dealer_id: "C00001",
    channel: "DIRECT",
    quantity: "2",
    unit_price: "10000",
    unit_cost: "6000",
    discount_rate: "0",
    status: "COMPLETED",
    lead_days: "3",
    sourceFile: "test.csv",
    sourceRow: 1,
    ...overrides,
  };
}

test("1. clean with duplicate record_id throws DUPLICATE_RECORD_ID_IN_CLEAN", () => {
  const row1 = makeCleanRow({ record_id: "D03-DUP", sourceRow: 1 });
  const row2 = makeCleanRow({ record_id: "D03-DUP", sourceRow: 2 });

  assert.throws(
    () => enrich([row1, row2], VALID_DIMS, EMPTY_EVENTS),
    /DUPLICATE_RECORD_ID_IN_CLEAN.*D03-DUP/
  );
});

test("2. invalid dims keys or non-string values throw INVALID_DIMS_INPUT", () => {
  const row = makeCleanRow();

  assert.throws(
    () =>
      enrich(
        [row],
        { unknownKey: "abc" } as unknown as DimensionTextsInput,
        EMPTY_EVENTS
      ),
    /INVALID_DIMS_INPUT.*unknownKey/
  );

  assert.throws(
    () =>
      enrich(
        [row],
        { unitsText: 123 } as unknown as DimensionTextsInput,
        EMPTY_EVENTS
      ),
    /INVALID_DIMS_INPUT.*unitsText/
  );

  assert.throws(
    () =>
      enrich(
        [row],
        [] as unknown as DimensionTextsInput,
        EMPTY_EVENTS
      ),
    /INVALID_DIMS_INPUT/
  );
});

test("3. invalid record_date formats (25/03/2025 and 2025-13-01) throw INVALID_DATE_FORMAT", () => {
  assert.throws(
    () =>
      enrich(
        [makeCleanRow({ record_id: "D03-D1", record_date: "25/03/2025" })],
        VALID_DIMS,
        EMPTY_EVENTS
      ),
    /INVALID_DATE_FORMAT.*D03-D1/
  );

  assert.throws(
    () =>
      enrich(
        [makeCleanRow({ record_id: "D03-D2", record_date: "2025-13-01" })],
        VALID_DIMS,
        EMPTY_EVENTS
      ),
    /INVALID_DATE_FORMAT.*D03-D2/
  );
});

test("4. out-of-domain region, category, or segment throws DIMENSION_VALUE_OUT_OF_DOMAIN", () => {
  const row = makeCleanRow();

  assert.throws(
    () =>
      enrich(
        [row],
        {
          ...VALID_DIMS,
          unitsText: "branch_id,unit_name,region\nU001,CN1,MIEN_BAC\n",
        },
        EMPTY_EVENTS
      ),
    /DIMENSION_VALUE_OUT_OF_DOMAIN/
  );

  assert.throws(
    () =>
      enrich(
        [row],
        {
          ...VALID_DIMS,
          itemsText:
            "product_id,item_name,category,standard_price,sla_days\nP001,SP1,SNACK,20000,3\n",
        },
        EMPTY_EVENTS
      ),
    /DIMENSION_VALUE_OUT_OF_DOMAIN/
  );

  assert.throws(
    () =>
      enrich(
        [row],
        {
          ...VALID_DIMS,
          partiesText: "dealer_id,segment\nC00001,VIP\n",
        },
        EMPTY_EVENTS
      ),
    /DIMENSION_VALUE_OUT_OF_DOMAIN/
  );
});

test("5. aggregateEvents rejects scores 6, 0, 3.5, and abc while keeping event_count and counting invalidScoreRows", () => {
  const eventsCsv =
    "event_id,record_id,event_type,event_date,event_score\n" +
    "E1,D03-0001,CLAIM,2025-03-02,6\n" +
    "E2,D03-0001,CLAIM,2025-03-03,0\n" +
    "E3,D03-0001,CLAIM,2025-03-04,3.5\n" +
    "E4,D03-0001,CLAIM,2025-03-05,abc\n" +
    "E5,D03-0001,CLAIM,2025-03-06,4\n" +
    "E6,D03-0001,CLAIM,2025-03-07,2\n";

  const res = aggregateEvents(eventsCsv, new Set(["D03-0001"]));
  assert.deepEqual(res.events.get("D03-0001"), {
    event_count: 6,
    event_score_mean: 3,
  });
  assert.equal(res.quality.invalidScoreRows, 4);
  assert.equal(res.quality.nonClaimRows, 0);
});

test("6. event_count=1 with invalid score gives event_score_mean=null, and record without events stays absent from Map and yields count=0 mean=null in enrich", () => {
  const eventsCsv =
    "event_id,record_id,event_type,event_date,event_score\n" +
    "E1,D03-A,CLAIM,2025-03-02,6\n";

  const validIds = new Set(["D03-A", "D03-B"]);
  const agg = aggregateEvents(eventsCsv, validIds);

  assert.deepEqual(agg.events.get("D03-A"), {
    event_count: 1,
    event_score_mean: null,
  });
  assert.equal(agg.events.has("D03-B"), false);
  assert.equal(agg.quality.invalidScoreRows, 1);

  const enriched = enrich(
    [
      makeCleanRow({ record_id: "D03-A" }),
      makeCleanRow({ record_id: "D03-B" }),
    ],
    VALID_DIMS,
    eventsCsv
  );
  assert.equal(enriched.rows[0].event_count, 1);
  assert.equal(enriched.rows[0].event_score_mean, null);
  assert.equal(enriched.rows[1].event_count, 0);
  assert.equal(enriched.rows[1].event_score_mean, null);
});

test("7. lowercase claim is not counted as nonClaim while OTHER increments nonClaimRows and keeps event_count", () => {
  const eventsCsv =
    "event_id,record_id,event_type,event_date,event_score\n" +
    "E1,D03-0001, claim ,2025-03-02,5\n" +
    "E2,D03-0001,OTHER,2025-03-03,3\n";

  const agg = aggregateEvents(eventsCsv, new Set(["D03-0001"]));
  assert.deepEqual(agg.events.get("D03-0001"), {
    event_count: 2,
    event_score_mean: 4,
  });
  assert.equal(agg.quality.nonClaimRows, 1);
  assert.equal(agg.quality.invalidScoreRows, 0);
});

test("8. real data_de03 prepare + enrich passes all 4 checks and has zero eventQuality anomalies", () => {
  const textA = fs.readFileSync(path.join(DATA_DIR, "source_A.csv"), "utf8");
  const textB = fs.readFileSync(path.join(DATA_DIR, "source_B.csv"), "utf8");
  const eventsText = fs.readFileSync(path.join(DATA_DIR, "events.csv"), "utf8");

  const prep = prepare([
    { fileName: "source_A.csv", text: textA },
    { fileName: "source_B.csv", text: textB },
  ]);
  const res = enrich(prep.clean, undefined, eventsText);

  assert.deepEqual(res.summary.checks, {
    uniqueRecordIds: true,
    fanOutFree: true,
    eventJoinConsistent: true,
    revenueReconciled: true,
  });
  assert.deepEqual(res.summary.eventQuality, {
    invalidScoreRows: 0,
    nonClaimRows: 0,
  });
});

test('9. thousand comma in unit_price ("53,700") flows cleanly through prepare + enrich', () => {
  const csv =
    "record_id,record_date,branch_id,product_id,dealer_id,channel,quantity,unit_price,unit_cost,discount_rate,status,lead_days\n" +
    'D03-COMMA-1,2025-03-01,U001,P001,C00001,DIRECT,2,"53,700",30000,0.1,COMPLETED,3\n';

  const prep = prepare([{ fileName: "source_A.csv", text: csv }]);
  assert.equal(prep.reconciliation.clean, 1);

  const res = enrich(prep.clean, undefined, EMPTY_EVENTS);
  assert.equal(res.rows.length, 1);
  assert.equal(res.rows[0].revenue, 96660);
  assert.equal(res.rows[0].cost, 60000);
  assert.equal(res.rows[0].grossProfit, 36660);
});

test('10. canonicalDecimal handles "+3" quantity and ".5" discount_rate from prepare into enrich', () => {
  const csv =
    "record_id,record_date,branch_id,product_id,dealer_id,channel,quantity,unit_price,unit_cost,discount_rate,status,lead_days\n" +
    'D03-CANON-1,2025-03-01,U001,P001,C00001,DIRECT,+3,"1,000",400,.5,COMPLETED,3\n';

  const prep = prepare([{ fileName: "source_A.csv", text: csv }]);
  assert.equal(prep.reconciliation.clean, 1);

  const res = enrich(prep.clean, undefined, EMPTY_EVENTS);
  assert.equal(res.rows.length, 1);
  assert.equal(res.rows[0].quantity, 3);
  assert.equal(res.rows[0].revenue, 1500);
  assert.equal(res.rows[0].cost, 1200);
  assert.equal(res.rows[0].grossProfit, 300);
});
