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

export interface EventQuality {
  invalidScoreRows: number;
  nonClaimRows: number;
}

export interface AggregateEventsResult {
  events: Map<string, EventAggregate>;
  stats: EventStats;
  quality: EventQuality;
}

interface EventAccumulator {
  count: number;
  scoreSum: number;
  scoreCount: number;
}

function parseEventScore(raw: string): number | null {
  const trimmed = raw.trim();
  if (!/^[1-5]$/.test(trimmed)) {
    return null;
  }
  return Number(trimmed);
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
  let invalidScoreRows = 0;
  let nonClaimRows = 0;

  for (const row of rows) {
    const recordId = (row.record_id ?? "").trim().toUpperCase();
    if (!validRecordIds.has(recordId)) {
      orphanEventRows++;
      continue;
    }

    matchedEventRows++;
    const eventType = (row.event_type ?? "").trim().toUpperCase();
    if (eventType !== "CLAIM") {
      nonClaimRows++;
    }

    const score = parseEventScore(row.event_score ?? "");
    if (score === null) {
      invalidScoreRows++;
    }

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
    quality: {
      invalidScoreRows,
      nonClaimRows,
    },
  };
}
