import { execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { POST as analyzePost } from "../app/api/analysis/route";
import { GET as exportGet } from "../app/api/export/route";
import { parseCsv } from "../lib/csv";
import { computeEda } from "../lib/eda";
import { enrich } from "../lib/enrich";
import { gate1 } from "../lib/gate1";
import { parseDecimalToScaled, revenueRounded } from "../lib/money";
import { runPipeline } from "../lib/pipeline";
import { prepare } from "../lib/prepare";
import { buildQualityReport } from "../lib/quality";
import {
  applyReplay,
  buildBaseState,
  decimalsEqualExact,
  runReplayScenario,
  summarizeState,
} from "../lib/replay";
import { verifyFromExport } from "../verify/independent_kpi";

interface EvidenceRow {
  id: string;
  name: string;
  input: string;
  expected: string;
  actual: string;
  status: "PASS" | "FAIL";
}

interface RunLogEntry {
  timestamp: string;
  step: string;
  status: "ok" | "error";
  metrics: string;
  durationMs: number;
}

const STANDARD_HEADER =
  "record_id,record_date,branch_id,product_id,dealer_id,channel,quantity,unit_price,unit_cost,discount_rate,status,lead_days";

const BIGINT_ONE = BigInt(1);
const BIGINT_TEN = BigInt(10);

function pow10BigInt(exp: number): bigint {
  let acc = BIGINT_ONE;
  for (let i = 0; i < exp; i++) {
    acc *= BIGINT_TEN;
  }
  return acc;
}

function normalizeIllustrativeDecimal(raw: string): string {
  let s = raw.trim();
  if (s.startsWith("+")) s = s.slice(1);
  if (/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(s)) s = s.replace(/,/g, "");
  if (s.startsWith(".")) s = `0${s}`;
  else if (s.startsWith("-.")) s = `-0${s.slice(1)}`;
  return s;
}

/**
 * Hàm minh họa công thức sai thường gặp (dùng chung hệ số căn chỉnh của số thứ nhất
 * cho cả hai số). Chỉ dùng để minh họa đối chứng, KHÔNG phải mã từng chạy ở bất kỳ
 * bản nào của hệ thống.
 */
function illustrativeWrongEqual(a: string, b: string): boolean {
  const sa = parseDecimalToScaled(normalizeIllustrativeDecimal(a));
  const sb = parseDecimalToScaled(normalizeIllustrativeDecimal(b));
  const maxScale = Math.max(sa.scale, sb.scale);
  const intA = sa.int * pow10BigInt(maxScale - sa.scale);
  const intB = sb.int * pow10BigInt(maxScale - sa.scale);
  return intA === intB;
}

function escapeCsvCell(v: string): string {
  if (/[",\r\n]/.test(v)) {
    return `"${v.replace(/"/g, '""')}"`;
  }
  return v;
}

function sanitizeCell(text: string): string {
  return text.replace(/\|/g, "\\|").replace(/\r?\n/g, " ");
}

function nearEqual(a: number | null, b: number, eps = 1e-9): boolean {
  return a !== null && Math.abs(a - b) <= eps;
}

function getCurrentCommitShort(): string {
  try {
    return execSync("git rev-parse --short HEAD", {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    return "unknown";
  }
}

function sumNonZeroExcept(
  obj: Record<string, number>,
  allowedKey?: string
): { allowedVal: number; unexpectedOthers: Record<string, number> } {
  let allowedVal = 0;
  const unexpectedOthers: Record<string, number> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (k === allowedKey) {
      allowedVal = v;
    } else if (v !== 0) {
      unexpectedOthers[k] = v;
    }
  }
  return { allowedVal, unexpectedOthers };
}

async function main() {
  const runStartedIso = new Date().toISOString();
  const dataDir = path.join(process.cwd(), "data_de03");
  const docsDir = path.join(process.cwd(), "docs");
  fs.mkdirSync(docsDir, { recursive: true });

  const logEntries: RunLogEntry[] = [];
  const evidenceRows: EvidenceRow[] = [];

  const textA = fs.readFileSync(path.join(dataDir, "source_A.csv"), "utf8");
  const textB = fs.readFileSync(path.join(dataDir, "source_B.csv"), "utf8");
  const eventsText = fs.readFileSync(path.join(dataDir, "events.csv"), "utf8");
  const targetsText = fs.readFileSync(path.join(dataDir, "targets.csv"), "utf8");
  const replayText = fs.readFileSync(
    path.join(dataDir, "replay_batch.csv"),
    "utf8"
  );

  // Logged Step 1: gate1 source_A.csv
  const tG1A = performance.now();
  const g1A = gate1("source_A.csv", textA);
  logEntries.push({
    timestamp: new Date().toISOString(),
    step: "gate1(source_A.csv)",
    status: g1A.ok ? "ok" : "error",
    metrics: `rowCount=${g1A.rowCount}, errors=${g1A.errors.length}`,
    durationMs: Number((performance.now() - tG1A).toFixed(2)),
  });

  // Logged Step 2: gate1 source_B.csv
  const tG1B = performance.now();
  const g1B = gate1("source_B.csv", textB);
  logEntries.push({
    timestamp: new Date().toISOString(),
    step: "gate1(source_B.csv)",
    status: g1B.ok ? "ok" : "error",
    metrics: `rowCount=${g1B.rowCount}, errors=${g1B.errors.length}`,
    durationMs: Number((performance.now() - tG1B).toFixed(2)),
  });

  // Logged Step 3: prepare
  const tPrep = performance.now();
  const prep = prepare([
    { fileName: "source_A.csv", text: textA },
    { fileName: "source_B.csv", text: textB },
  ]);
  const prepDurationMs = Number((performance.now() - tPrep).toFixed(2));
  logEntries.push({
    timestamp: new Date().toISOString(),
    step: "prepare(source_A + source_B)",
    status: prep.reconciliation.balanced ? "ok" : "error",
    metrics: `raw=${prep.reconciliation.rawRows}, clean=${prep.reconciliation.clean}, quarantine=${prep.reconciliation.quarantine}, duplicates=${prep.reconciliation.duplicates}`,
    durationMs: prepDurationMs,
  });

  // Logged Step 4: enrich
  const tEnrich = performance.now();
  const enriched = enrich(prep.clean, undefined, eventsText);
  const enrichDurationMs = Number((performance.now() - tEnrich).toFixed(2));
  logEntries.push({
    timestamp: new Date().toISOString(),
    step: "enrich(clean, events.csv)",
    status: enriched.summary.checks.revenueReconciled ? "ok" : "error",
    metrics: `rows=${enriched.summary.rows}, revenue=${enriched.summary.totalRevenue}, grossProfit=${enriched.summary.totalGrossProfit}`,
    durationMs: enrichDurationMs,
  });

  // Logged Step 5: quality + gate2
  const tQuality = performance.now();
  const quality = buildQualityReport(
    [
      { fileName: "source_A.csv", text: textA },
      { fileName: "source_B.csv", text: textB },
    ],
    prep,
    enriched,
    Math.round(prepDurationMs + enrichDurationMs)
  );
  logEntries.push({
    timestamp: new Date().toISOString(),
    step: "buildQualityReport(gate2)",
    status: quality.gate2.ok ? "ok" : "error",
    metrics: `gate2.ok=${quality.gate2.ok}, cleanRatio=${quality.reconciliation.cleanRatio.toFixed(6)}, completedClean=${quality.gate2.metrics.completedClean}`,
    durationMs: Number((performance.now() - tQuality).toFixed(2)),
  });

  // Logged Step 6: export manifest + clean parts
  const tExport = performance.now();
  const manifestRes = await exportGet(
    new Request("http://localhost/api/export")
  );
  const manifestJson = await manifestRes.json();
  const cleanMeta = manifestJson.files?.find(
    (f: { file: string }) => f.file === "clean"
  );
  const cleanParts: string[] = [];
  if (manifestRes.status === 200 && cleanMeta) {
    for (let p = 1; p <= cleanMeta.parts; p++) {
      const partRes = await exportGet(
        new Request(`http://localhost/api/export?file=clean&part=${p}`)
      );
      cleanParts.push(await partRes.text());
    }
  }
  logEntries.push({
    timestamp: new Date().toISOString(),
    step: "GET /api/export (manifest + clean parts)",
    status: manifestRes.status === 200 ? "ok" : "error",
    metrics: `status=${manifestRes.status}, cleanRows=${cleanMeta?.rows ?? 0}, cleanParts=${cleanMeta?.parts ?? 0}`,
    durationMs: Number((performance.now() - tExport).toFixed(2)),
  });

  // Logged Step 7: POST /api/analysis
  const tAnalysis = performance.now();
  const analysisRes = await analyzePost(
    new Request("http://localhost/api/analysis", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ dataset: "de03" }),
    })
  );
  const analysisJson = await analysisRes.json();
  logEntries.push({
    timestamp: new Date().toISOString(),
    step: "POST /api/analysis",
    status: analysisRes.status === 200 ? "ok" : "error",
    metrics: `status=${analysisRes.status}, revenue2025=${analysisJson?.kpis?.year2025?.revenue ?? 0}, returnRate2025=${analysisJson?.kpis?.year2025?.returnRate ?? "null"}`,
    durationMs: Number((performance.now() - tAnalysis).toFixed(2)),
  });

  // Logged Step 8-10: replay run1, run2, secondLoad
  const pipeline = await runPipeline();
  if (!pipeline.ok) {
    throw new Error("PIPELINE_NOT_OK");
  }
  const baseState = buildBaseState(pipeline);
  const replayStartedAt = new Date();
  const replayStartMs = replayStartedAt.getTime();
  const replayScenario = runReplayScenario(baseState, replayText);
  if (replayScenario.ok) {
    const tRun1End = new Date(
      Math.round(replayStartMs + replayScenario.durationMs.run1)
    ).toISOString();
    const tRun2End = new Date(
      Math.round(
        replayStartMs +
          replayScenario.durationMs.run1 +
          replayScenario.durationMs.run2
      )
    ).toISOString();
    const tSecondEnd = new Date(
      Math.round(
        replayStartMs +
          replayScenario.durationMs.run1 +
          replayScenario.durationMs.run2 +
          replayScenario.durationMs.secondLoad
      )
    ).toISOString();
    logEntries.push({
      timestamp: tRun1End,
      step: "replay(run1)",
      status: "ok",
      metrics: `cleanRows=${replayScenario.run1Summary.cleanRows}, newKeys=${replayScenario.run1Report.newKeys}, revenue=${replayScenario.run1Summary.totalRevenue}`,
      durationMs: replayScenario.durationMs.run1,
    });
    logEntries.push({
      timestamp: tRun2End,
      step: "replay(run2)",
      status: "ok",
      metrics: `cleanRows=${replayScenario.run2Summary.cleanRows}, keySetMatch=${replayScenario.identical.keySet}, revenue=${replayScenario.run2Summary.totalRevenue}`,
      durationMs: replayScenario.durationMs.run2,
    });
    logEntries.push({
      timestamp: tSecondEnd,
      step: "replay(secondLoad)",
      status: "ok",
      metrics: `cleanRows=${replayScenario.secondLoadSummary.cleanRows}, newKeys=${replayScenario.secondLoadAddedKeys}, duplicatesVsState=${replayScenario.secondLoadReport.duplicatesVsState}, revenue=${replayScenario.secondLoadSummary.totalRevenue}`,
      durationMs: replayScenario.durationMs.secondLoad,
    });
  } else {
    logEntries.push({
      timestamp: new Date().toISOString(),
      step: "replay(scenario)",
      status: "error",
      metrics: `code=${replayScenario.code}, message=${replayScenario.message}`,
      durationMs: 0,
    });
  }

  // Logged Step 11: independent KPI verify
  const tVerify = performance.now();
  const verified = verifyFromExport(cleanParts, targetsText);
  logEntries.push({
    timestamp: new Date().toISOString(),
    step: "verifyFromExport (independent KPI)",
    status: verified.mismatchRows === 0 ? "ok" : "error",
    metrics: `rows=${verified.totalExportRows}, mismatchRows=${verified.mismatchRows}, revenue2025=${verified.year2025.revenue}`,
    durationMs: Number((performance.now() - tVerify).toFixed(2)),
  });

  // Evaluate T1..T11 evidence rows from real executions

  // T1: Normalization + example unit_price "53,700" -> "53700"
  const normA = quality.before.normalization["source_A.csv"];
  const normB = quality.before.normalization["source_B.csv"];
  const aCommaUnitPrice = sumNonZeroExcept(normA.numericWithComma, "unit_price");
  const aWsBranch = sumNonZeroExcept(normA.codeWhitespace, "branch_id");
  const aCaseBranch = sumNonZeroExcept(normA.codeNotUppercase, "branch_id");
  const bComma = sumNonZeroExcept(normB.numericWithComma);
  const bWs = sumNonZeroExcept(normB.codeWhitespace);
  const bCaseStatus = sumNonZeroExcept(normB.codeNotUppercase, "status");
  const samplePrepComma = prepare([
    {
      fileName: "sample_comma.csv",
      text: `${STANDARD_HEADER}\nD03-T1,2025-07-01,U001,P001,C00001,DIRECT,1,"53,700",30000,0,COMPLETED,3\n`,
    },
  ]);
  const samplePriceOut = samplePrepComma.clean[0]?.unit_price ?? "(missing)";
  const t1Ok =
    normB.dateNotIso === 480 &&
    bCaseStatus.allowedVal === 480 &&
    Object.keys(bCaseStatus.unexpectedOthers).length === 0 &&
    Object.keys(bComma.unexpectedOthers).length === 0 &&
    Object.keys(bWs.unexpectedOthers).length === 0 &&
    normA.dateNotIso === 0 &&
    aCommaUnitPrice.allowedVal === 480 &&
    Object.keys(aCommaUnitPrice.unexpectedOthers).length === 0 &&
    aWsBranch.allowedVal === 480 &&
    Object.keys(aWsBranch.unexpectedOthers).length === 0 &&
    aCaseBranch.allowedVal === 480 &&
    Object.keys(aCaseBranch.unexpectedOthers).length === 0 &&
    samplePriceOut === "53700";

  evidenceRows.push({
    id: "T1",
    name: "Chuẩn hóa",
    input: 'source_A.csv, source_B.csv + CSV 1 dòng unit_price="53,700"',
    expected:
      'source_B dateNotIso=480, codeNotUppercase.status=480; source_A numericWithComma.unit_price=480, codeWhitespace.branch_id=480, codeNotUppercase.branch_id=480; các mục khác=0; mẫu "53,700" -> "53700"',
    actual: `source_B: dateNotIso=${normB.dateNotIso}, statusCase=${bCaseStatus.allowedVal}, extras=${JSON.stringify({ ...bComma.unexpectedOthers, ...bWs.unexpectedOthers, ...bCaseStatus.unexpectedOthers })}; source_A: dateNotIso=${normA.dateNotIso}, commaPrice=${aCommaUnitPrice.allowedVal}, wsBranch=${aWsBranch.allowedVal}, caseBranch=${aCaseBranch.allowedVal}, extras=${JSON.stringify({ ...aCommaUnitPrice.unexpectedOthers, ...aWsBranch.unexpectedOthers, ...aCaseBranch.unexpectedOthers })}; mẫu="53,700"->"${samplePriceOut}"`,
    status: t1Ok ? "PASS" : "FAIL",
  });

  // T2: Duplicates + synthetic conflicting duplicate group
  const allDupFromB = prep.duplicates.every(
    (d) =>
      d.sourceFile === "source_B.csv" &&
      d.reason.startsWith("DUPLICATE_OF_source_B.csv:")
  );
  const conflictGroupPrep = prepare([
    {
      fileName: "conflict_syn.csv",
      text: [
        STANDARD_HEADER,
        "D03-T2-CONF,2025-07-01,U001,P001,C00001,DIRECT,5,10000,5000,0,COMPLETED,3",
        "D03-T2-CONF,2025-07-01,U001,P001,C00001,DIRECT,6,10000,5000,0,COMPLETED,3",
      ].join("\n"),
    },
  ]);
  const t2Ok =
    prep.duplicates.length === 480 &&
    allDupFromB &&
    conflictGroupPrep.clean.length === 0 &&
    conflictGroupPrep.quarantine.length === 2;

  evidenceRows.push({
    id: "T2",
    name: "Bản lặp",
    input: "source_A.csv + source_B.csv + CSV tự tạo 2 dòng trùng record_id khác quantity",
    expected:
      "duplicates=480 toàn bộ thuộc source_B.csv trỏ về source_B.csv; tự tạo cùng ID khác nội dung: clean=0, quarantine=2",
    actual: `duplicates=${prep.duplicates.length}, allSourceB=${allDupFromB}; tự tạo khác nội dung: clean=${conflictGroupPrep.clean.length}, quarantine=${conflictGroupPrep.quarantine.length}`,
    status: t2Ok ? "PASS" : "FAIL",
  });

  // T3: Quarantine reasons & reconciliation
  const qByA = quality.quarantineByReasonAndFile["source_A.csv"] ?? {};
  const qByB = quality.quarantineByReasonAndFile["source_B.csv"] ?? {};
  const t3Ok =
    prep.reconciliation.quarantine === 2880 &&
    qByA.FK_product_id === 480 &&
    qByA.NOT_NUMERIC_unit_price === 480 &&
    qByA.BAD_discount_rate === 480 &&
    Object.keys(qByA).length === 3 &&
    qByB.BAD_quantity === 480 &&
    qByB.BAD_DATE === 480 &&
    qByB.MISSING_branch_id === 480 &&
    Object.keys(qByB).length === 3 &&
    prep.reconciliation.rawRows === 48480 &&
    prep.reconciliation.clean === 45120 &&
    prep.reconciliation.duplicates === 480 &&
    prep.reconciliation.balanced;

  evidenceRows.push({
    id: "T3",
    name: "Cách ly",
    input: "source_A.csv + source_B.csv",
    expected:
      "quarantine=2880 (6 lý do x 480: A=[FK_product_id, NOT_NUMERIC_unit_price, BAD_discount_rate], B=[BAD_quantity, BAD_DATE, MISSING_branch_id]); đối soát 48480=45120+2880+480",
    actual: `quarantine=${prep.reconciliation.quarantine}, A=${JSON.stringify(qByA)}, B=${JSON.stringify(qByB)}; raw=${prep.reconciliation.rawRows}=${prep.reconciliation.clean}+${prep.reconciliation.quarantine}+${prep.reconciliation.duplicates} (balanced=${prep.reconciliation.balanced})`,
    status: t3Ok ? "PASS" : "FAIL",
  });

  // T4: Valid outliers preserved
  const eda = computeEda(enriched.rows);
  const largestRow = enriched.rows.find((r) => r.record_id === "D03-003647");
  const t4Ok =
    eda.summary.nAboveUpperFence === 1322 &&
    largestRow !== undefined &&
    largestRow.revenue === 79744500 &&
    eda.summary.n === 39880;

  evidenceRows.push({
    id: "T4",
    name: "Ngoại lai hợp lệ được giữ",
    input: "tập clean đã enrich (COMPLETED)",
    expected:
      "nAboveUpperFence=1322 còn trong clean; D03-003647 revenue=79744500 có mặt trong clean; COMPLETED=39880",
    actual: `nAboveUpperFence=${eda.summary.nAboveUpperFence}, D03-003647.revenue=${largestRow?.revenue ?? "missing"}, COMPLETED=${eda.summary.n}`,
    status: t4Ok ? "PASS" : "FAIL",
  });

  // T5: Enrich & events join
  const noEventRows = enriched.rows.filter((r) => r.event_count === 0);
  const allNullScoresOnNoEvent = noEventRows.every(
    (r) => r.event_score_mean === null
  );
  const checksAllTrue =
    enriched.summary.checks.uniqueRecordIds &&
    enriched.summary.checks.fanOutFree &&
    enriched.summary.checks.eventJoinConsistent &&
    enriched.summary.checks.revenueReconciled;
  const t5Ok =
    prep.clean.length === 45120 &&
    enriched.summary.rows === 45120 &&
    checksAllTrue &&
    enriched.summary.totalRevenue === 32418510810 &&
    enriched.summary.events.totalEventRows === 72172 &&
    enriched.summary.events.matchedEventRows === 67818 &&
    enriched.summary.events.orphanEventRows === 4354 &&
    enriched.summary.rowsWithoutEvents === 11233 &&
    noEventRows.length === 11233 &&
    allNullScoresOnNoEvent;

  evidenceRows.push({
    id: "T5",
    name: "Nối bảng",
    input: "prep.clean + units/items/parties + events.csv",
    expected:
      "clean trước=sau=45120; 4 checks=true; totalRevenue=32418510810; events total=72172, matched=67818, orphan=4354; rowsWithoutEvents=11233 đều có event_score_mean=null",
    actual: `trước=${prep.clean.length}, sau=${enriched.summary.rows}, checks=${JSON.stringify(enriched.summary.checks)}, rev=${enriched.summary.totalRevenue}, events=${JSON.stringify(enriched.summary.events)}, rowsWithoutEvents=${enriched.summary.rowsWithoutEvents}, allNull=${allNullScoresOnNoEvent}`,
    status: t5Ok ? "PASS" : "FAIL",
  });

  // T6: Independent KPI vs Section E & /api/analysis
  const t6Ok =
    verified.mismatchRows === 0 &&
    verified.totalExportRows === 45120 &&
    verified.year2025.revenue === 32418510810 &&
    verified.year2025.grossProfit === 9134611616 &&
    nearEqual(verified.year2025.grossMargin, 0.2817714752394575) &&
    nearEqual(verified.year2025.aov, 812901.474674022) &&
    verified.year2025.completed === 39880 &&
    verified.year2025.returned === 2209 &&
    nearEqual(verified.year2025.returnRate, 0.05248402195347953) &&
    verified.year2025.totalTargetUsed === 33787646373 &&
    nearEqual(verified.year2025.targetAttainment, 0.9594782202972834) &&
    verified.q3.revenue === 8489471127 &&
    nearEqual(verified.q3.returnRate, 0.05038903297517599) &&
    verified.q4.revenue === 7287347118 &&
    nearEqual(verified.q4.returnRate, 0.05303921568627451) &&
    verified.q3VsQ4.deltaRevenue === -1202124009 &&
    nearEqual(verified.q3VsQ4.pctChange, -0.141601754810939) &&
    analysisRes.status === 200 &&
    verified.year2025.revenue === analysisJson.kpis.year2025.revenue &&
    verified.year2025.grossProfit === analysisJson.kpis.year2025.grossProfit &&
    nearEqual(
      verified.year2025.returnRate,
      analysisJson.kpis.year2025.returnRate
    ) &&
    nearEqual(
      verified.year2025.targetAttainment,
      analysisJson.kpis.year2025.targetAttainment
    ) &&
    verified.q3VsQ4.deltaRevenue === analysisJson.decomposition.region.totalDelta;

  evidenceRows.push({
    id: "T6",
    name: "KPI độc lập",
    input: "4 phần clean.csv từ GET /api/export + data_de03/targets.csv + POST /api/analysis",
    expected:
      "mismatchRows=0 trên 45120 dòng; rev2025=32418510810, gp=9134611616, margin=0.281771475, aov=812901.474674, returnRate=0.052484022, targetUsed=33787646373, attainment=0.959478220, Q4-Q3=-1202124009; khớp /api/analysis",
    actual: `mismatchRows=${verified.mismatchRows}/${verified.totalExportRows}, rev2025=${verified.year2025.revenue}, gp=${verified.year2025.grossProfit}, margin=${verified.year2025.grossMargin}, aov=${verified.year2025.aov}, retRate=${verified.year2025.returnRate}, attainment=${verified.year2025.targetAttainment}, Q3=${verified.q3.revenue}, Q4=${verified.q4.revenue}, delta=${verified.q3VsQ4.deltaRevenue}`,
    status: t6Ok ? "PASS" : "FAIL",
  });

  // T7: Replay scenario
  const expectedBaseHash =
    "b953594fb6073ca97be165be56d6ce4d4d904592c6bda5207d599ac00cd663cd";
  const expectedAfterHash =
    "a8cb490ee930e91b2dab6cb842b041e59c0a0474ebe17b2b40a4af76d45c34ce";
  const t7Ok =
    replayScenario.ok &&
    replayScenario.baseBefore.keySetSha256 === expectedBaseHash &&
    replayScenario.baseAfter.keySetSha256 === expectedBaseHash &&
    replayScenario.run1Summary.keySetSha256 === expectedAfterHash &&
    replayScenario.run2Summary.keySetSha256 === expectedAfterHash &&
    replayScenario.secondLoadAddedKeys === 0 &&
    replayScenario.identical.keySet &&
    replayScenario.identical.revenue &&
    replayScenario.identical.cleanRows;

  evidenceRows.push({
    id: "T7",
    name: "Nạp lại (replay)",
    input: "baseState + replay_batch.csv (run1, run2, secondLoad)",
    expected: `baseSha256=${expectedBaseHash} (không đổi); run1=run2 Sha256=${expectedAfterHash}; secondLoad thêm 0 khóa`,
    actual: replayScenario.ok
      ? `baseBefore=${replayScenario.baseBefore.keySetSha256}, baseAfter=${replayScenario.baseAfter.keySetSha256}, run1=${replayScenario.run1Summary.keySetSha256}, run2=${replayScenario.run2Summary.keySetSha256}, secondLoadAdded=${replayScenario.secondLoadAddedKeys}`
      : `ERROR ${replayScenario.code}`,
    status: t7Ok ? "PASS" : "FAIL",
  });

  // T8: Missing column (replay without unit_price + source_A without quantity in memory)
  const missingPriceReplay = [
    "record_id,record_date,branch_id,product_id,dealer_id,channel,quantity,unit_cost,discount_rate,status,lead_days",
    "D03-T8,2026-01-01,U001,P001,C00001,DIRECT,5,10000,0,COMPLETED,3",
  ].join("\n");
  const baseBeforeT8 = replayScenario.ok ? replayScenario.baseBefore : null;
  const badReplayRes = applyReplay(baseState, missingPriceReplay);
  const { headers: headersA, rows: rowsA } = parseCsv(textA);
  const keptHeadersA = headersA.filter((h) => h.trim().toLowerCase() !== "quantity");
  const cutSourceAText = [
    keptHeadersA.map(escapeCsvCell).join(","),
    ...rowsA.map((r) => keptHeadersA.map((h) => escapeCsvCell(r[h] ?? "")).join(",")),
  ].join("\n");
  const cutGate1Res = gate1("source_A_no_quantity.csv", cutSourceAText);
  const baseAfterT8 = summarizeState(baseState);
  const baseHashStillOk =
    baseBeforeT8 !== null &&
    badReplayRes.ok === false &&
    badReplayRes.code === "GATE1_FAILED" &&
    baseAfterT8.keySetSha256 === baseBeforeT8.keySetSha256 &&
    baseAfterT8.totalRevenue === 32418510810 &&
    cutGate1Res.ok === false &&
    cutGate1Res.errors.some((e) => e.includes("MISSING_COLUMNS") && e.includes("quantity"));

  evidenceRows.push({
    id: "T8",
    name: "Thiếu cột",
    input: "replay thiếu unit_price; bản source_A.csv cắt bỏ cột quantity trong bộ nhớ",
    expected:
      "replay trả ok=false GATE1_FAILED, base giữ nguyên hash và revenue=32418510810; source_A cắt quantity fail MISSING_COLUMNS",
    actual: `replay: ok=${badReplayRes.ok}, code=${badReplayRes.ok ? "-" : badReplayRes.code}, baseRev=${baseBeforeT8?.totalRevenue ?? "N/A"}; source_A cắt quantity: ok=${cutGate1Res.ok}, errors=${JSON.stringify(cutGate1Res.errors)}`,
    status: baseHashStillOk ? "PASS" : "FAIL",
  });

  // T9: Fix 1 (".5" and "+3", Module 03B)
  let t9BeforeError = "";
  try {
    revenueRounded("+3", "1000", ".5");
  } catch (err) {
    t9BeforeError = err instanceof Error ? err.message : String(err);
  }
  const t9Prep = prepare([
    {
      fileName: "fix_03b.csv",
      text: `${STANDARD_HEADER}\nD03-T9,2025-07-01,U001,P001,C00001,DIRECT,+3,"1,000",400,.5,COMPLETED,2\n`,
    },
  ]);
  const t9Enrich = enrich(t9Prep.clean, undefined, eventsText);
  const t9Row = t9Enrich.rows[0];
  const t9Ok =
    t9BeforeError.includes("INVALID_DECIMAL") &&
    t9Row !== undefined &&
    t9Row.revenue === 1500 &&
    t9Row.cost === 1200 &&
    t9Row.grossProfit === 300;

  evidenceRows.push({
    id: "T9",
    name: 'Lỗi đã sửa 1 (".5" & "+3", module 03B)',
    input: 'TRƯỚC: revenueRounded("+3","1000",".5"); SAU: CSV qua prepare+enrich với +3, "1,000", .5, unit_cost=400',
    expected:
      "TRƯỚC ném INVALID_DECIMAL; SAU revenue=1500, cost=1200, grossProfit=300",
    actual: `TRƯỚC: ${t9BeforeError}; SAU: rev=${t9Row?.revenue}, cost=${t9Row?.cost}, gp=${t9Row?.grossProfit}`,
    status: t9Ok ? "PASS" : "FAIL",
  });

  // T10: Anti-regression numeric equality in lib/replay.ts
  const eq1 = decimalsEqualExact("1000", "100.0");
  const eq2 = decimalsEqualExact("30", "30.0");
  const eq3 = decimalsEqualExact("5", "0.5");
  const eq4 = decimalsEqualExact("0.1", "0.10");
  const eq5 = decimalsEqualExact("+5", "5");
  const wrongDemo = illustrativeWrongEqual("1000", "100.0");
  const t10Ok =
    eq1 === false &&
    eq2 === true &&
    eq3 === false &&
    eq4 === true &&
    eq5 === true;

  evidenceRows.push({
    id: "T10",
    name: "Chống hồi quy: so sánh số theo giá trị trong replay",
    input:
      'Các cặp số đưa vào decimalsEqualExact của lib/replay.ts hiện hành: ("1000","100.0"), ("30","30.0"), ("5","0.5"), ("0.1","0.10"), ("+5","5")',
    expected:
      '("1000","100.0") = false; ("30","30.0") = true; ("5","0.5") = false; ("0.1","0.10") = true; ("+5","5") = true',
    actual: `("1000","100.0")=${eq1}, ("30","30.0")=${eq2}, ("5","0.5")=${eq3}, ("0.1","0.10")=${eq4}, ("+5","5")=${eq5}`,
    status: t10Ok ? "PASS" : "FAIL",
  });

  // T11: Stage durations run1 vs run2
  let t11Actual = "Replay failed";
  let t11Ok = false;
  if (replayScenario.ok) {
    const r1 = replayScenario.durationMs.run1;
    const r2 = replayScenario.durationMs.run2;
    const maxD = Math.max(r1, r2);
    const diffPct = maxD > 0 ? (Math.abs(r1 - r2) / maxD) * 100 : 0;
    const under50 = diffPct < 50;
    const comment = under50
      ? `Chênh lệch ${diffPct.toFixed(2)}% (< 50%), thời gian hai lần chạy ổn định.`
      : `Chênh lệch ${diffPct.toFixed(2)}% (>= 50%), biến động lớn hơn ngưỡng 50%.`;
    t11Actual = `run1=${r1} ms, run2=${r2} ms — ${comment}`;
    t11Ok = r1 > 0 && r2 > 0;
  }

  evidenceRows.push({
    id: "T11",
    name: "Thời gian hai lần chạy cùng dữ liệu",
    input: "stageDurationsMs của run1 và run2 từ runReplayScenario",
    expected: "Ghi nhận thời gian (ms) thực tế và nhận xét chênh lệch dưới 50%",
    actual: t11Actual,
    status: t11Ok ? "PASS" : "FAIL",
  });

  const commitShort = getCurrentCommitShort();

  // Build docs/TEST_EVIDENCE.md
  const evidenceLines = [
    "# Hồ sơ bằng chứng kiểm thử (TEST EVIDENCE)",
    "",
    `- Thời điểm chạy (UTC): \`${runStartedIso}\``,
    `- Node: \`${process.version}\``,
    `- Commit nền (HEAD trước khi commit hồ sơ này): \`${commitShort}\``,
    "",
    "| Mã test | Tên | Đầu vào | Kết quả kỳ vọng | Kết quả thực tế | Kết luận |",
    "| --- | --- | --- | --- | --- | --- |",
    ...evidenceRows.map(
      (r) =>
        `| ${sanitizeCell(r.id)} | ${sanitizeCell(r.name)} | ${sanitizeCell(r.input)} | ${sanitizeCell(r.expected)} | ${sanitizeCell(r.actual)} | ${r.status} |`
    ),
    "",
    `Đối chứng minh họa: một công thức sai thường gặp (dùng chung hệ số căn chỉnh của số thứ nhất cho cả hai số) cho kết quả true với cặp (1000, 100.0). Hàm minh họa illustrativeWrongEqual được viết trong scripts/evidence.ts chỉ để minh họa, KHÔNG phải mã từng chạy ở bất kỳ bản nào của hệ thống. (Kết quả chạy thật: illustrativeWrongEqual("1000", "100.0") = ${wrongDemo}.)`,
    "",
    "## Lỗi đã sửa: trước và sau",
    "",
    `1. **Module 03B — Chuỗi số \`".5"\` và \`"+3"\` (T9):**`,
    `   - **Trước bản vá:** Mô phỏng bằng cách gọi hàm \`revenueRounded("+3", "1000", ".5")\` trực tiếp trên chuỗi chưa chuẩn hóa (đúng đường dữ liệu mà \`enrich\` ở tag \`v03\` đã dùng: \`prepare\` giữ nguyên \`"+3"\` và \`".5"\`, còn \`enrich\` ở \`v03\` truyền thẳng \`row.quantity, row.unit_price, row.discount_rate\` vào \`revenueRounded\` không qua bước chuẩn hóa chuỗi số nào) -> ném ngoại lệ \`${t9BeforeError}\`.`,
    `   - **Sau bản vá:** Sau khi chuẩn hóa qua \`prepare()\` + \`canonicalDecimal()\` ở \`lib/enrich.ts\` (với \`quantity="+3"\`, \`unit_price="1,000"\`, \`unit_cost="400"\`, \`discount_rate=".5"\`), kết quả thu được \`revenue=${t9Row?.revenue}\`, \`cost=${t9Row?.cost}\`, \`grossProfit=${t9Row?.grossProfit}\`.`,
    "",
    "## Ghi chú trung thực",
    "",
    "Module 09 không sửa lỗi nào trong lib/replay.ts: hàm decimalsEqualExact đã đúng từ module 08; module 09 chỉ thêm từ khóa export cho hàm này và bộ test chống hồi quy tests/replay_guard.test.ts.",
    "",
  ];

  // Build docs/RUN_LOG.md
  const runLogLines = [
    "# Nhật ký chạy kiểm chứng (RUN LOG)",
    "",
    `- Thời điểm chạy (UTC): \`${runStartedIso}\``,
    `- Node: \`${process.version}\``,
    `- Commit nền (HEAD trước khi commit hồ sơ này): \`${commitShort}\``,
    "",
    "| Thời điểm kết thúc (UTC) | Bước | Kết quả | Số liệu chính | durationMs |",
    "| --- | --- | --- | --- | --- |",
    ...logEntries.map(
      (e) =>
        `| ${e.timestamp} | ${sanitizeCell(e.step)} | ${e.status} | ${sanitizeCell(e.metrics)} | ${e.durationMs} |`
    ),
    "",
    `Các bước khác ghi lúc kết thúc bước; ba dòng replay tính từ thời điểm bắt đầu thật của kịch bản (\`${replayStartedAt.toISOString()}\`) cộng thời lượng đo được.`,
    "",
  ];

  fs.writeFileSync(
    path.join(docsDir, "TEST_EVIDENCE.md"),
    evidenceLines.join("\n"),
    "utf8"
  );
  fs.writeFileSync(
    path.join(docsDir, "RUN_LOG.md"),
    runLogLines.join("\n"),
    "utf8"
  );

  const failedRows = evidenceRows.filter((r) => r.status === "FAIL");
  for (const r of evidenceRows) {
    console.log(`[${r.status}] ${r.id} - ${r.name}`);
  }

  if (failedRows.length > 0) {
    console.error(
      `EVIDENCE_FAILED: ${failedRows.map((f) => `${f.id} (${f.name})`).join(", ")}`
    );
    process.exit(1);
  }
}

main().catch((err) => {
  console.error("EVIDENCE_ERROR:", err);
  process.exit(1);
});
