import { mapRowToStandard, STANDARD_COLUMNS } from "./columns";
import { parseCsv } from "./csv";
import type { EnrichResult } from "./enrich";
import { gate2, type Gate2Result } from "./gate2";
import type { PrepareResult, SourceFileInput } from "./prepare";

const NUMERIC_COLS = [
  "quantity",
  "unit_price",
  "unit_cost",
  "discount_rate",
  "lead_days",
] as const;

const CODE_COLS = [
  "record_id",
  "branch_id",
  "product_id",
  "dealer_id",
  "channel",
  "status",
] as const;

export type NumericCol = (typeof NUMERIC_COLS)[number];
export type CodeCol = (typeof CODE_COLS)[number];

export interface FileNormalizationStats {
  dateNotIso: number;
  numericWithComma: Record<NumericCol, number>;
  codeWhitespace: Record<CodeCol, number>;
  codeNotUppercase: Record<CodeCol, number>;
}

export interface FileReconciliationStats {
  clean: number;
  quarantine: number;
  duplicates: number;
}

export interface QualityReport {
  reconciliation: {
    rawBySource: Record<string, number>;
    rawTotal: number;
    clean: number;
    quarantine: number;
    duplicates: number;
    balanced: boolean;
    cleanRatio: number;
  };
  byFile: Record<string, FileReconciliationStats>;
  quarantineByReason: Record<string, number>;
  quarantineByReasonAndFile: Record<string, Record<string, number>>;
  before: {
    blankRequiredCells: Record<string, Record<string, number>>;
    normalization: Record<string, FileNormalizationStats>;
  };
  after: {
    cleanRows: number;
    statusCounts: {
      COMPLETED: number;
      RETURNED: number;
      CANCELLED: number;
    };
    cleanRowsByMonth: Record<string, number>;
    cleanRowsByQuarter: {
      Q1: number;
      Q2: number;
      Q3: number;
      Q4: number;
    };
    completedRows: number;
  };
  gate2: Gate2Result;
  durationMs: number;
}

function createEmptyNormalizationStats(): FileNormalizationStats {
  return {
    dateNotIso: 0,
    numericWithComma: {
      quantity: 0,
      unit_price: 0,
      unit_cost: 0,
      discount_rate: 0,
      lead_days: 0,
    },
    codeWhitespace: {
      record_id: 0,
      branch_id: 0,
      product_id: 0,
      dealer_id: 0,
      channel: 0,
      status: 0,
    },
    codeNotUppercase: {
      record_id: 0,
      branch_id: 0,
      product_id: 0,
      dealer_id: 0,
      channel: 0,
      status: 0,
    },
  };
}

/**
 * Build before/after data quality report, reconciliation, and Gate 2 verdict.
 */
export function buildQualityReport(
  sources: SourceFileInput[],
  prep: PrepareResult,
  enriched: EnrichResult,
  durationMs = 0
): QualityReport {
  const rawBySource: Record<string, number> = {};
  const byFile: Record<string, FileReconciliationStats> = {};
  const quarantineByReason: Record<string, number> = {};
  const quarantineByReasonAndFile: Record<string, Record<string, number>> = {};
  const blankRequiredCells: Record<string, Record<string, number>> = {};
  const normalization: Record<string, FileNormalizationStats> = {};

  for (const { fileName, text } of sources) {
    const { headers, rows } = parseCsv(text);
    rawBySource[fileName] = rows.length;
    byFile[fileName] = { clean: 0, quarantine: 0, duplicates: 0 };
    quarantineByReasonAndFile[fileName] = {};

    const fileBlanks: Record<string, number> = {};
    const norm = createEmptyNormalizationStats();

    for (let i = 0; i < rows.length; i++) {
      const mapped = mapRowToStandard(rows[i], headers, fileName, i + 1);

      for (const col of STANDARD_COLUMNS) {
        if (mapped[col].trim() === "") {
          fileBlanks[col] = (fileBlanks[col] ?? 0) + 1;
        }
      }

      if (/^\d{2}\/\d{2}\/\d{4}$/.test(mapped.record_date.trim())) {
        norm.dateNotIso++;
      }

      for (const numCol of NUMERIC_COLS) {
        const trimmedNum = mapped[numCol].trim();
        if (/^[+-]?\d{1,3}(,\d{3})+(\.\d+)?$/.test(trimmedNum)) {
          norm.numericWithComma[numCol]++;
        }
      }

      for (const codeCol of CODE_COLS) {
        const rawCode = mapped[codeCol];
        if (rawCode !== rawCode.trim()) {
          norm.codeWhitespace[codeCol]++;
        }
        const trimmedCode = rawCode.trim();
        if (trimmedCode !== trimmedCode.toUpperCase()) {
          norm.codeNotUppercase[codeCol]++;
        }
      }
    }

    if (Object.keys(fileBlanks).length > 0) {
      blankRequiredCells[fileName] = fileBlanks;
    }
    normalization[fileName] = norm;
  }

  const rawTotal = Object.values(rawBySource).reduce((sum, n) => sum + n, 0);
  const cleanCount = prep.reconciliation.clean;
  const quarantineCount = prep.reconciliation.quarantine;
  const duplicatesCount = prep.reconciliation.duplicates;
  const balanced =
    rawTotal === cleanCount + quarantineCount + duplicatesCount;

  if (!balanced || rawTotal !== prep.reconciliation.rawRows) {
    throw new Error(
      `RECONCILIATION_FAILED: Đối soát không cân (rawTotal=${rawTotal}, prep.rawRows=${prep.reconciliation.rawRows}, clean=${cleanCount}, quarantine=${quarantineCount}, duplicates=${duplicatesCount}).`
    );
  }

  const cleanRatio =
    rawTotal > 0 ? Number((cleanCount / rawTotal).toFixed(4)) : 0;

  for (const row of prep.clean) {
    if (!byFile[row.sourceFile]) {
      byFile[row.sourceFile] = { clean: 0, quarantine: 0, duplicates: 0 };
    }
    byFile[row.sourceFile].clean++;
  }

  for (const row of prep.quarantine) {
    if (!byFile[row.sourceFile]) {
      byFile[row.sourceFile] = { clean: 0, quarantine: 0, duplicates: 0 };
    }
    byFile[row.sourceFile].quarantine++;

    if (!quarantineByReasonAndFile[row.sourceFile]) {
      quarantineByReasonAndFile[row.sourceFile] = {};
    }

    for (const reason of row.reasons) {
      quarantineByReason[reason] = (quarantineByReason[reason] ?? 0) + 1;
      quarantineByReasonAndFile[row.sourceFile][reason] =
        (quarantineByReasonAndFile[row.sourceFile][reason] ?? 0) + 1;
    }
  }

  for (const row of prep.duplicates) {
    if (!byFile[row.sourceFile]) {
      byFile[row.sourceFile] = { clean: 0, quarantine: 0, duplicates: 0 };
    }
    byFile[row.sourceFile].duplicates++;
  }

  const cleanRowsByMonthMap = new Map<string, number>();
  const cleanRowsByQuarter = {
    Q1: 0,
    Q2: 0,
    Q3: 0,
    Q4: 0,
  };

  for (const row of enriched.rows) {
    cleanRowsByQuarter[row.quarter]++;
    cleanRowsByMonthMap.set(
      row.month,
      (cleanRowsByMonthMap.get(row.month) ?? 0) + 1
    );
  }

  const cleanRowsByMonth: Record<string, number> = {};
  for (const monthKey of [...cleanRowsByMonthMap.keys()].sort()) {
    cleanRowsByMonth[monthKey] = cleanRowsByMonthMap.get(monthKey) ?? 0;
  }

  const cleanRows = enriched.summary.rows;
  const completedRows = enriched.summary.statusCounts.COMPLETED;

  const gate2Result = gate2({
    rawTotal,
    clean: cleanRows,
    completedClean: completedRows,
    cleanByQuarter: {
      Q3: cleanRowsByQuarter.Q3,
      Q4: cleanRowsByQuarter.Q4,
    },
  });

  return {
    reconciliation: {
      rawBySource,
      rawTotal,
      clean: cleanCount,
      quarantine: quarantineCount,
      duplicates: duplicatesCount,
      balanced,
      cleanRatio,
    },
    byFile,
    quarantineByReason,
    quarantineByReasonAndFile,
    before: {
      blankRequiredCells,
      normalization,
    },
    after: {
      cleanRows,
      statusCounts: enriched.summary.statusCounts,
      cleanRowsByMonth,
      cleanRowsByQuarter,
      completedRows,
    },
    gate2: gate2Result,
    durationMs,
  };
}
