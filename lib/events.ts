import { parseCsv } from "./csv";

export interface EventAggregate {
  event_count: number;
  event_score_mean: number | null;
}

export interface EventStats {
  totalEventRows: number;
  matchedEventRows: number;
  orphanEventRows: number;
}

export interface AggregateEventsResult {
  events: Map<string, EventAggregate>;
  stats: EventStats;
}

interface EventAccumulator {
  count: number;
  scoreSum: number;
  scoreCount: number;
}

function parseEventScore(raw: string): number | null {
  const trimmed = raw.trim();
  if (trimmed === "" || !/^[+-]?(\d+(\.\d+)?|\.\d+)$/.test(trimmed)) {
    return null;
  }
  const num = Number(trimmed);
  return Number.isFinite(num) ? num : null;
}

/**
 * Aggregate events.csv rows strictly for record_ids present in validRecordIds.
 * Orphan event rows are counted in stats without being treated as errors.
 */
export function aggregateEvents(
  text: string,
  validRecordIds: Set<string>
): AggregateEventsResult {
  const { rows } = parseCsv(text);
  const accumulators = new Map<string, EventAccumulator>();

  let matchedEventRows = 0;
  let orphanEventRows = 0;

  for (const row of rows) {
    const recordId = (row.record_id ?? "").trim().toUpperCase();
    if (!validRecordIds.has(recordId)) {
      orphanEventRows++;
      continue;
    }

    matchedEventRows++;
    const score = parseEventScore(row.event_score ?? "");
    const existing = accumulators.get(recordId);

    if (existing) {
      existing.count++;
      if (score !== null) {
        existing.scoreSum += score;
        existing.scoreCount++;
      }
    } else {
      accumulators.set(recordId, {
        count: 1,
        scoreSum: score ?? 0,
        scoreCount: score !== null ? 1 : 0,
      });
    }
  }

  const events = new Map<string, EventAggregate>();
  for (const [recordId, acc] of accumulators.entries()) {
    events.set(recordId, {
      event_count: acc.count,
      event_score_mean: acc.scoreCount > 0 ? acc.scoreSum / acc.scoreCount : null,
    });
  }

  return {
    events,
    stats: {
      totalEventRows: rows.length,
      matchedEventRows,
      orphanEventRows,
    },
  };
}
