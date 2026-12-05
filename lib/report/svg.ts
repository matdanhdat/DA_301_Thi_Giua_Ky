import { fmtInt } from "../format_vi";

export const NAVY = "#0F294A";
export const BLUE = "#134287";
export const LIGHT = "#5B9BD5";
export const GREEN = "#1E7E48";
export const ORANGE = "#D9531E";
export const GRAY = "#6B7280";
export const GRID = "#E5E7EB";

/**
 * Escape HTML and XML special characters so untrusted or numeric text
 * renders safely inside standalone HTML/SVG output.
 */
export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function stableHash(input: string): string {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

function makeIds(prefix: string, title: string, desc: string): {
  titleId: string;
  descId: string;
} {
  const hash = stableHash(`${prefix}|${title}|${desc}`);
  return {
    titleId: `svg-${prefix}-${hash}-t`,
    descId: `svg-${prefix}-${hash}-d`,
  };
}

function assertFiniteValue(v: number, label: string): void {
  if (!Number.isFinite(v)) {
    throw new Error(`INVALID_SVG_VALUE: Giá trị không hữu hạn tại ${label}.`);
  }
}

function wrapSvg(
  prefix: string,
  width: number,
  height: number,
  title: string,
  desc: string,
  inner: string
): string {
  const { titleId, descId } = makeIds(prefix, title, desc);
  return [
    `<svg viewBox="0 0 ${width} ${height}" role="img" aria-labelledby="${titleId} ${descId}" font-family="inherit" style="width:100%;height:auto;display:block;font-family:inherit">`,
    `<title id="${titleId}">${escapeHtml(title)}</title>`,
    `<desc id="${descId}">${escapeHtml(desc)}</desc>`,
    inner,
    `</svg>`,
  ].join("");
}

function buildTicks(minVal: number, maxVal: number, count = 4): number[] {
  const span = maxVal - minVal;
  if (span <= 0) return [minVal];
  const ticks: number[] = [];
  for (let i = 0; i <= count; i++) {
    ticks.push(minVal + (span * i) / count);
  }
  return ticks;
}

function renderLegend(
  items: { name: string; color: string }[],
  startX: number,
  y: number
): string {
  const parts: string[] = [];
  let cursorX = startX;
  for (const item of items) {
    parts.push(
      `<rect x="${cursorX}" y="${y - 9}" width="11" height="11" rx="2" fill="${escapeHtml(item.color)}"/>`
    );
    parts.push(
      `<text x="${cursorX + 16}" y="${y}" font-size="11" fill="#1F2937" font-family="inherit">${escapeHtml(item.name)}</text>`
    );
    cursorX += Math.max(84, item.name.length * 7 + 34);
  }
  return parts.join("");
}

export interface SeriesInput {
  name: string;
  color: string;
  values: (number | null)[];
}

export interface MultiSeriesChartParams {
  title: string;
  desc: string;
  categories: string[];
  series: SeriesInput[];
  valueLabel: (v: number) => string;
  axisLabel: string;
}

/**
 * Draw a grouped or single-series vertical column chart SVG without xmlns.
 */
export function columnChart(params: MultiSeriesChartParams): string {
  const { title, desc, categories, series, valueLabel, axisLabel } = params;
  if (
    categories.length === 0 ||
    series.length === 0 ||
    series.every((s) => s.values.length === 0)
  ) {
    throw new Error("NO_DATA: Biểu đồ cột không có dữ liệu.");
  }

  const nums: number[] = [];
  for (const s of series) {
    for (let i = 0; i < categories.length; i++) {
      const v = s.values[i] ?? null;
      if (v !== null) {
        assertFiniteValue(v, `columnChart[${s.name}][${i}]`);
        nums.push(v);
      }
    }
  }

  const rawMin = nums.length > 0 ? Math.min(0, ...nums) : 0;
  const rawMax = nums.length > 0 ? Math.max(0, ...nums) : 1;
  const yMin = rawMin < 0 ? rawMin * 1.15 : 0;
  const yMax = rawMax > 0 ? rawMax * 1.18 : rawMin < 0 ? 0 : 1;
  const span = yMax - yMin > 0 ? yMax - yMin : 1;

  const width = 760;
  const height = 360;
  const padLeft = 78;
  const padRight = 24;
  const padTop = series.length > 1 ? 56 : 42;
  const padBottom = 56;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const yOf = (val: number) => padTop + ((yMax - val) / span) * plotH;
  const zeroY = yOf(0);

  const pieces: string[] = [];
  pieces.push(
    `<text x="${padLeft}" y="20" font-size="11" fill="${GRAY}" font-family="inherit">${escapeHtml(axisLabel)}</text>`
  );
  if (series.length > 0) {
    pieces.push(renderLegend(series, padLeft, 38));
  }

  for (const t of buildTicks(yMin, yMax, 4)) {
    const ty = yOf(t).toFixed(1);
    const isZero = Math.abs(t) < 1e-12;
    pieces.push(
      `<line x1="${padLeft}" y1="${ty}" x2="${width - padRight}" y2="${ty}" stroke="${isZero ? "#9CA3AF" : GRID}" stroke-width="${isZero ? 1.2 : 1}"/>`
    );
    pieces.push(
      `<text x="${padLeft - 8}" y="${(Number(ty) + 4).toFixed(1)}" text-anchor="end" font-size="10.5" fill="${GRAY}" font-family="inherit">${escapeHtml(valueLabel(t))}</text>`
    );
  }
  pieces.push(
    `<line x1="${padLeft}" y1="${zeroY.toFixed(1)}" x2="${width - padRight}" y2="${zeroY.toFixed(1)}" stroke="#9CA3AF" stroke-width="1.2"/>`
  );

  const catCount = categories.length;
  const serCount = series.length;
  const groupSlot = plotW / catCount;
  const innerGroupW = Math.min(groupSlot * 0.72, serCount * 58);
  const barGap = serCount > 1 ? 6 : 0;
  const barW = Math.max(
    14,
    (innerGroupW - barGap * (serCount - 1)) / serCount
  );
  const actualGroupW = barW * serCount + barGap * (serCount - 1);

  for (let c = 0; c < catCount; c++) {
    const centerX = padLeft + groupSlot * (c + 0.5);
    const groupStartX = centerX - actualGroupW / 2;

    pieces.push(
      `<text x="${centerX.toFixed(1)}" y="${height - 20}" text-anchor="middle" font-size="11.5" font-weight="600" fill="#111827" font-family="inherit">${escapeHtml(categories[c])}</text>`
    );

    for (let s = 0; s < serCount; s++) {
      const ser = series[s];
      const val = c < ser.values.length ? ser.values[c] : null;
      const bx = groupStartX + s * (barW + barGap);
      const labelX = bx + barW / 2;

      if (val === null || val === undefined) {
        pieces.push(
          `<text x="${labelX.toFixed(1)}" y="${(zeroY - 6).toFixed(1)}" text-anchor="middle" font-size="10.5" fill="${GRAY}" font-family="inherit">n/a</text>`
        );
        continue;
      }

      const vy = yOf(val);
      const rectY = Math.min(vy, zeroY);
      const rectH = Math.max(1.5, Math.abs(zeroY - vy));
      pieces.push(
        `<rect x="${bx.toFixed(1)}" y="${rectY.toFixed(1)}" width="${barW.toFixed(1)}" height="${rectH.toFixed(1)}" rx="3" fill="${escapeHtml(ser.color)}"/>`
      );

      const labelY = val >= 0 ? vy - 6 : vy + 13;
      pieces.push(
        `<text x="${labelX.toFixed(1)}" y="${labelY.toFixed(1)}" text-anchor="middle" font-size="10.5" font-weight="600" fill="#111827" font-family="inherit">${escapeHtml(valueLabel(val))}</text>`
      );
    }
  }

  return wrapSvg("col", width, height, title, desc, pieces.join(""));
}

/**
 * Draw a horizontal grouped bar chart SVG without xmlns.
 */
export function hBarChart(params: MultiSeriesChartParams): string {
  const { title, desc, categories, series, valueLabel, axisLabel } = params;
  if (
    categories.length === 0 ||
    series.length === 0 ||
    series.every((s) => s.values.length === 0)
  ) {
    throw new Error("NO_DATA: Biểu đồ thanh ngang không có dữ liệu.");
  }

  const nums: number[] = [];
  for (const s of series) {
    for (let i = 0; i < categories.length; i++) {
      const v = s.values[i] ?? null;
      if (v !== null) {
        assertFiniteValue(v, `hBarChart[${s.name}][${i}]`);
        nums.push(v);
      }
    }
  }

  const rawMin = nums.length > 0 ? Math.min(0, ...nums) : 0;
  const rawMax = nums.length > 0 ? Math.max(0, ...nums) : 1;
  const xMin = rawMin < 0 ? rawMin * 1.15 : 0;
  const xMax = rawMax > 0 ? rawMax * 1.18 : rawMin < 0 ? 0 : 1;
  const span = xMax - xMin > 0 ? xMax - xMin : 1;

  const width = 760;
  const rowH = Math.max(54, series.length * 24 + 14);
  const padTop = 52;
  const padBottom = 42;
  const height = Math.max(300, padTop + padBottom + categories.length * rowH);
  const padLeft = 140;
  const padRight = 68;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const xOf = (val: number) => padLeft + ((val - xMin) / span) * plotW;
  const zeroX = xOf(0);

  const pieces: string[] = [];
  pieces.push(
    `<text x="${padLeft}" y="20" font-size="11" fill="${GRAY}" font-family="inherit">${escapeHtml(axisLabel)}</text>`
  );
  pieces.push(renderLegend(series, padLeft, 38));

  for (const t of buildTicks(xMin, xMax, 4)) {
    const tx = xOf(t).toFixed(1);
    const isZero = Math.abs(t) < 1e-12;
    pieces.push(
      `<line x1="${tx}" y1="${padTop}" x2="${tx}" y2="${height - padBottom}" stroke="${isZero ? "#9CA3AF" : GRID}" stroke-width="${isZero ? 1.2 : 1}"/>`
    );
    pieces.push(
      `<text x="${tx}" y="${height - padBottom + 16}" text-anchor="middle" font-size="10.5" fill="${GRAY}" font-family="inherit">${escapeHtml(valueLabel(t))}</text>`
    );
  }
  pieces.push(
    `<line x1="${zeroX.toFixed(1)}" y1="${padTop}" x2="${zeroX.toFixed(1)}" y2="${height - padBottom}" stroke="#9CA3AF" stroke-width="1.2"/>`
  );

  const serCount = series.length;
  const bandH = plotH / categories.length;
  const barGap = serCount > 1 ? 5 : 0;
  const barH = Math.min(24, Math.max(12, (bandH * 0.72 - barGap * (serCount - 1)) / serCount));
  const totalSerH = barH * serCount + barGap * (serCount - 1);

  for (let c = 0; c < categories.length; c++) {
    const bandTop = padTop + c * bandH;
    const bandCenterY = bandTop + bandH / 2;
    const startY = bandCenterY - totalSerH / 2;

    pieces.push(
      `<text x="${padLeft - 10}" y="${(bandCenterY + 4).toFixed(1)}" text-anchor="end" font-size="11.5" font-weight="600" fill="#111827" font-family="inherit">${escapeHtml(categories[c])}</text>`
    );

    for (let s = 0; s < serCount; s++) {
      const ser = series[s];
      const val = c < ser.values.length ? ser.values[c] : null;
      const by = startY + s * (barH + barGap);
      const labelY = by + barH / 2 + 4;

      if (val === null || val === undefined) {
        pieces.push(
          `<text x="${(zeroX + 6).toFixed(1)}" y="${labelY.toFixed(1)}" font-size="10.5" fill="${GRAY}" font-family="inherit">n/a</text>`
        );
        continue;
      }

      const vx = xOf(val);
      const rectX = Math.min(vx, zeroX);
      const rectW = Math.max(1.5, Math.abs(vx - zeroX));
      pieces.push(
        `<rect x="${rectX.toFixed(1)}" y="${by.toFixed(1)}" width="${rectW.toFixed(1)}" height="${barH.toFixed(1)}" rx="3" fill="${escapeHtml(ser.color)}"/>`
      );

      const labelX = val >= 0 ? vx + 6 : vx - 6;
      const anchor = val >= 0 ? "start" : "end";
      pieces.push(
        `<text x="${labelX.toFixed(1)}" y="${labelY.toFixed(1)}" text-anchor="${anchor}" font-size="10.5" font-weight="600" fill="#111827" font-family="inherit">${escapeHtml(valueLabel(val))}</text>`
      );
    }
  }

  return wrapSvg("hbar", width, height, title, desc, pieces.join(""));
}

export interface StackedBarSegment {
  name: string;
  color: string;
  values: (number | null)[];
}

export interface StackedBarChartParams {
  title: string;
  desc: string;
  categories: string[];
  segments: StackedBarSegment[];
  valueLabel: (v: number) => string;
  axisLabel: string;
}

/**
 * Draw a stacked vertical column chart SVG without xmlns.
 */
export function stackedBarChart(params: StackedBarChartParams): string {
  const { title, desc, categories, segments, valueLabel, axisLabel } = params;
  if (
    categories.length === 0 ||
    segments.length === 0 ||
    segments.every((s) => s.values.length === 0)
  ) {
    throw new Error("NO_DATA: Biểu đồ cột chồng không có dữ liệu.");
  }

  const catTotals: (number | null)[] = [];
  for (let c = 0; c < categories.length; c++) {
    let sum = 0;
    let hasAny = false;
    for (const seg of segments) {
      const v = seg.values[c] ?? null;
      if (v !== null) {
        assertFiniteValue(v, `stackedBarChart[${seg.name}][${c}]`);
        sum += Math.max(0, v);
        hasAny = true;
      }
    }
    catTotals.push(hasAny ? sum : null);
  }

  const validTotals = catTotals.filter((t): t is number => t !== null);
  const yMax = validTotals.length > 0 ? Math.max(...validTotals) * 1.18 : 1;
  const safeYMax = yMax > 0 ? yMax : 1;

  const width = 760;
  const height = 360;
  const padLeft = 78;
  const padRight = 24;
  const padTop = 58;
  const padBottom = 56;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const yOf = (val: number) => padTop + ((safeYMax - val) / safeYMax) * plotH;
  const zeroY = yOf(0);

  const pieces: string[] = [];
  pieces.push(
    `<text x="${padLeft}" y="20" font-size="11" fill="${GRAY}" font-family="inherit">${escapeHtml(axisLabel)}</text>`
  );
  pieces.push(renderLegend(segments, padLeft, 38));

  for (const t of buildTicks(0, safeYMax, 4)) {
    const ty = yOf(t).toFixed(1);
    const isZero = Math.abs(t) < 1e-12;
    pieces.push(
      `<line x1="${padLeft}" y1="${ty}" x2="${width - padRight}" y2="${ty}" stroke="${isZero ? "#9CA3AF" : GRID}" stroke-width="${isZero ? 1.2 : 1}"/>`
    );
    pieces.push(
      `<text x="${padLeft - 8}" y="${(Number(ty) + 4).toFixed(1)}" text-anchor="end" font-size="10.5" fill="${GRAY}" font-family="inherit">${escapeHtml(valueLabel(t))}</text>`
    );
  }

  const slot = plotW / categories.length;
  const barW = Math.min(110, slot * 0.48);

  for (let c = 0; c < categories.length; c++) {
    const cx = padLeft + slot * (c + 0.5);
    const bx = cx - barW / 2;

    pieces.push(
      `<text x="${cx.toFixed(1)}" y="${height - 20}" text-anchor="middle" font-size="11.5" font-weight="600" fill="#111827" font-family="inherit">${escapeHtml(categories[c])}</text>`
    );

    const total = catTotals[c];
    if (total === null) {
      pieces.push(
        `<text x="${cx.toFixed(1)}" y="${(zeroY - 6).toFixed(1)}" text-anchor="middle" font-size="10.5" fill="${GRAY}" font-family="inherit">n/a</text>`
      );
      continue;
    }

    let cum = 0;
    for (const seg of segments) {
      const v = seg.values[c] ?? null;
      if (v === null) continue;
      const val = Math.max(0, v);
      const yBottom = yOf(cum);
      const yTop = yOf(cum + val);
      const segH = Math.max(1, yBottom - yTop);
      pieces.push(
        `<rect x="${bx.toFixed(1)}" y="${yTop.toFixed(1)}" width="${barW.toFixed(1)}" height="${segH.toFixed(1)}" fill="${escapeHtml(seg.color)}" stroke="#FFFFFF" stroke-width="1"/>`
      );
      if (segH >= 18) {
        const textY = yTop + segH / 2 + 4;
        pieces.push(
          `<text x="${cx.toFixed(1)}" y="${textY.toFixed(1)}" text-anchor="middle" font-size="10.5" font-weight="600" fill="#FFFFFF" font-family="inherit">${escapeHtml(valueLabel(val))}</text>`
        );
      }
      cum += val;
    }

    const totalY = yOf(total) - 7;
    pieces.push(
      `<text x="${cx.toFixed(1)}" y="${totalY.toFixed(1)}" text-anchor="middle" font-size="11" font-weight="700" fill="${NAVY}" font-family="inherit">${escapeHtml(valueLabel(total))}</text>`
    );
  }

  return wrapSvg("stack", width, height, title, desc, pieces.join(""));
}

export interface LineChartParams {
  title: string;
  desc: string;
  labels: string[];
  values: (number | null)[];
  valueLabel: (v: number) => string;
  axisLabel: string;
}

/**
 * Draw a line chart with point markers and point value labels SVG without xmlns.
 */
export function lineChart(params: LineChartParams): string {
  const { title, desc, labels, values, valueLabel, axisLabel } = params;
  if (labels.length === 0 || values.length === 0) {
    throw new Error("NO_DATA: Biểu đồ đường không có dữ liệu.");
  }

  const nums: number[] = [];
  for (let i = 0; i < labels.length; i++) {
    const v = values[i] ?? null;
    if (v !== null) {
      assertFiniteValue(v, `lineChart[${i}]`);
      nums.push(v);
    }
  }

  const rawMin = nums.length > 0 ? Math.min(0, ...nums) : 0;
  const rawMax = nums.length > 0 ? Math.max(0, ...nums) : 1;
  const yMin = rawMin < 0 ? rawMin * 1.15 : 0;
  const yMax = rawMax > 0 ? rawMax * 1.18 : rawMin < 0 ? 0 : 1;
  const span = yMax - yMin > 0 ? yMax - yMin : 1;

  const width = 820;
  const height = 350;
  const padLeft = 74;
  const padRight = 30;
  const padTop = 44;
  const padBottom = 60;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const yOf = (val: number) => padTop + ((yMax - val) / span) * plotH;
  const xOf = (idx: number) =>
    labels.length === 1
      ? padLeft + plotW / 2
      : padLeft + (idx / (labels.length - 1)) * plotW;

  const pieces: string[] = [];
  pieces.push(
    `<text x="${padLeft}" y="20" font-size="11" fill="${GRAY}" font-family="inherit">${escapeHtml(axisLabel)}</text>`
  );

  for (const t of buildTicks(yMin, yMax, 4)) {
    const ty = yOf(t).toFixed(1);
    const isZero = Math.abs(t) < 1e-12;
    pieces.push(
      `<line x1="${padLeft}" y1="${ty}" x2="${width - padRight}" y2="${ty}" stroke="${isZero ? "#9CA3AF" : GRID}" stroke-width="${isZero ? 1.2 : 1}"/>`
    );
    pieces.push(
      `<text x="${padLeft - 8}" y="${(Number(ty) + 4).toFixed(1)}" text-anchor="end" font-size="10.5" fill="${GRAY}" font-family="inherit">${escapeHtml(valueLabel(t))}</text>`
    );
  }

  // Build contiguous polyline runs separated by null values
  let currentRun: string[] = [];
  for (let i = 0; i < labels.length; i++) {
    const v = values[i] ?? null;
    if (v === null) {
      if (currentRun.length >= 2) {
        pieces.push(
          `<polyline fill="none" stroke="${BLUE}" stroke-width="2.5" stroke-linejoin="round" points="${currentRun.join(" ")}"/>`
        );
      }
      currentRun = [];
    } else {
      currentRun.push(`${xOf(i).toFixed(1)},${yOf(v).toFixed(1)}`);
    }
  }
  if (currentRun.length >= 2) {
    pieces.push(
      `<polyline fill="none" stroke="${BLUE}" stroke-width="2.5" stroke-linejoin="round" points="${currentRun.join(" ")}"/>`
    );
  }

  const zeroY = yOf(0);
  for (let i = 0; i < labels.length; i++) {
    const px = xOf(i);
    const v = values[i] ?? null;
    const xLabelText = labels[i];

    pieces.push(
      `<text x="${px.toFixed(1)}" y="${height - 20}" text-anchor="middle" font-size="10.5" fill="#111827" font-family="inherit">${escapeHtml(xLabelText)}</text>`
    );

    if (v === null) {
      pieces.push(
        `<text x="${px.toFixed(1)}" y="${(zeroY - 6).toFixed(1)}" text-anchor="middle" font-size="10" fill="${GRAY}" font-family="inherit">n/a</text>`
      );
      continue;
    }

    const py = yOf(v);
    pieces.push(
      `<circle cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="4.5" fill="${NAVY}" stroke="#FFFFFF" stroke-width="1.5"/>`
    );
    const labelOffset = i % 2 === 0 ? -10 : 18;
    const clampedLabelY = Math.max(
      padTop + 10,
      Math.min(height - padBottom - 6, py + labelOffset)
    );
    pieces.push(
      `<text x="${px.toFixed(1)}" y="${clampedLabelY.toFixed(1)}" text-anchor="middle" font-size="10.5" font-weight="600" fill="${NAVY}" font-family="inherit">${escapeHtml(valueLabel(v))}</text>`
    );
  }

  return wrapSvg("line", width, height, title, desc, pieces.join(""));
}

export interface WaterfallStep {
  label: string;
  value: number;
}

export interface WaterfallChartParams {
  title: string;
  desc: string;
  startLabel: string;
  startValue: number;
  steps: WaterfallStep[];
  endLabel: string;
  endValue: number;
  valueLabel: (v: number) => string;
  axisLabel: string;
}

/**
 * Draw a waterfall bridge chart SVG without xmlns.
 * Enforces startValue + sum(steps) === endValue and throws WATERFALL_MISMATCH on discrepancy.
 */
export function waterfallChart(params: WaterfallChartParams): string {
  const {
    title,
    desc,
    startLabel,
    startValue,
    steps,
    endLabel,
    endValue,
    valueLabel,
    axisLabel,
  } = params;

  if (steps.length === 0) {
    throw new Error("NO_DATA: Biểu đồ thác nước không có bước trung gian.");
  }
  assertFiniteValue(startValue, "waterfallChart.startValue");
  assertFiniteValue(endValue, "waterfallChart.endValue");

  let stepSum = 0;
  for (let i = 0; i < steps.length; i++) {
    assertFiniteValue(steps[i].value, `waterfallChart.steps[${i}]`);
    stepSum += steps[i].value;
  }

  const computedEnd = startValue + stepSum;
  const tol = Math.max(
    1e-6,
    1e-9 * Math.max(Math.abs(startValue), Math.abs(endValue), 1)
  );
  if (Math.abs(computedEnd - endValue) > tol) {
    throw new Error(
      `WATERFALL_MISMATCH: Tổng startValue (${startValue}) + steps (${stepSum}) = ${computedEnd}, khác endValue (${endValue}).`
    );
  }

  interface BarSpan {
    label: string;
    from: number;
    to: number;
    displayValue: number;
    color: string;
  }

  const bars: BarSpan[] = [
    {
      label: startLabel,
      from: 0,
      to: startValue,
      displayValue: startValue,
      color: NAVY,
    },
  ];

  let running = startValue;
  for (const s of steps) {
    const next = running + s.value;
    bars.push({
      label: s.label,
      from: running,
      to: next,
      displayValue: s.value,
      color: s.value < 0 ? ORANGE : s.value > 0 ? GREEN : GRAY,
    });
    running = next;
  }

  bars.push({
    label: endLabel,
    from: 0,
    to: endValue,
    displayValue: endValue,
    color: NAVY,
  });

  const extremes = [0, startValue, endValue];
  for (const b of bars) {
    extremes.push(b.from, b.to);
  }
  const rawMin = Math.min(...extremes);
  const rawMax = Math.max(...extremes);
  const yMin = rawMin < 0 ? rawMin * 1.15 : 0;
  const yMax = rawMax > 0 ? rawMax * 1.15 : rawMin < 0 ? 0 : 1;
  const span = yMax - yMin > 0 ? yMax - yMin : 1;

  const width = 760;
  const height = 360;
  const padLeft = 78;
  const padRight = 24;
  const padTop = 52;
  const padBottom = 60;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const yOf = (val: number) => padTop + ((yMax - val) / span) * plotH;
  const zeroY = yOf(0);

  const pieces: string[] = [];
  pieces.push(
    `<text x="${padLeft}" y="20" font-size="11" fill="${GRAY}" font-family="inherit">${escapeHtml(axisLabel)}</text>`
  );
  pieces.push(
    renderLegend(
      [
        { name: "Đầu / Cuối kỳ", color: NAVY },
        { name: "Tăng (+)", color: GREEN },
        { name: "Giảm (-)", color: ORANGE },
      ],
      padLeft,
      38
    )
  );

  for (const t of buildTicks(yMin, yMax, 4)) {
    const ty = yOf(t).toFixed(1);
    const isZero = Math.abs(t) < 1e-12;
    pieces.push(
      `<line x1="${padLeft}" y1="${ty}" x2="${width - padRight}" y2="${ty}" stroke="${isZero ? "#9CA3AF" : GRID}" stroke-width="${isZero ? 1.2 : 1}"/>`
    );
    pieces.push(
      `<text x="${padLeft - 8}" y="${(Number(ty) + 4).toFixed(1)}" text-anchor="end" font-size="10.5" fill="${GRAY}" font-family="inherit">${escapeHtml(valueLabel(t))}</text>`
    );
  }

  const slot = plotW / bars.length;
  const barW = Math.min(64, slot * 0.62);

  for (let i = 0; i < bars.length; i++) {
    const b = bars[i];
    const cx = padLeft + slot * (i + 0.5);
    const bx = cx - barW / 2;
    const y1 = yOf(b.from);
    const y2 = yOf(b.to);
    const rectY = Math.min(y1, y2);
    const rectH = Math.max(2, Math.abs(y1 - y2));

    pieces.push(
      `<rect x="${bx.toFixed(1)}" y="${rectY.toFixed(1)}" width="${barW.toFixed(1)}" height="${rectH.toFixed(1)}" rx="3" fill="${b.color}"/>`
    );

    if (i < bars.length - 1) {
      const nextCx = padLeft + slot * (i + 1.5);
      const nextBx = nextCx - barW / 2;
      const connY = y2.toFixed(1);
      pieces.push(
        `<line x1="${(bx + barW).toFixed(1)}" y1="${connY}" x2="${nextBx.toFixed(1)}" y2="${connY}" stroke="${GRAY}" stroke-dasharray="3 3" stroke-width="1"/>`
      );
    }

    const labelY = b.displayValue >= 0 ? rectY - 6 : rectY + rectH + 13;
    const clampedLabelY = Math.max(
      padTop + 10,
      Math.min(height - padBottom - 4, labelY)
    );
    pieces.push(
      `<text x="${cx.toFixed(1)}" y="${clampedLabelY.toFixed(1)}" text-anchor="middle" font-size="10.5" font-weight="600" fill="#111827" font-family="inherit">${escapeHtml(valueLabel(b.displayValue))}</text>`
    );

    pieces.push(
      `<text x="${cx.toFixed(1)}" y="${height - 22}" text-anchor="middle" font-size="10.5" font-weight="600" fill="#111827" font-family="inherit">${escapeHtml(b.label)}</text>`
    );
  }

  pieces.push(
    `<line x1="${padLeft}" y1="${zeroY.toFixed(1)}" x2="${width - padRight}" y2="${zeroY.toFixed(1)}" stroke="#9CA3AF" stroke-width="1.2"/>`
  );

  return wrapSvg("wf", width, height, title, desc, pieces.join(""));
}

export interface HistogramBinInput {
  label: string;
  count: number;
}

export interface HistogramChartParams {
  title: string;
  desc: string;
  bins: HistogramBinInput[];
  axisLabel: string;
}

/**
 * Draw a histogram chart SVG without xmlns.
 */
export function histogramChart(params: HistogramChartParams): string {
  const { title, desc, bins, axisLabel } = params;
  if (bins.length === 0) {
    throw new Error("NO_DATA: Biểu đồ histogram không có dữ liệu.");
  }

  for (let i = 0; i < bins.length; i++) {
    assertFiniteValue(bins[i].count, `histogramChart[${i}]`);
  }

  const maxCount = Math.max(...bins.map((b) => b.count), 1);
  const yMax = maxCount * 1.15;

  const width = 800;
  const height = 350;
  const padLeft = 72;
  const padRight = 22;
  const padTop = 42;
  const padBottom = 68;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const yOf = (v: number) => padTop + ((yMax - v) / yMax) * plotH;
  const zeroY = yOf(0);

  const pieces: string[] = [];
  pieces.push(
    `<text x="${padLeft}" y="20" font-size="11" fill="${GRAY}" font-family="inherit">${escapeHtml(axisLabel)}</text>`
  );

  for (const t of buildTicks(0, yMax, 4)) {
    const ty = yOf(t).toFixed(1);
    const isZero = Math.abs(t) < 1e-12;
    pieces.push(
      `<line x1="${padLeft}" y1="${ty}" x2="${width - padRight}" y2="${ty}" stroke="${isZero ? "#9CA3AF" : GRID}" stroke-width="${isZero ? 1.2 : 1}"/>`
    );
    pieces.push(
      `<text x="${padLeft - 8}" y="${(Number(ty) + 4).toFixed(1)}" text-anchor="end" font-size="10.5" fill="${GRAY}" font-family="inherit">${escapeHtml(fmtInt(Math.round(t)))}</text>`
    );
  }

  const slot = plotW / bins.length;
  const barW = Math.max(16, slot * 0.84);

  for (let i = 0; i < bins.length; i++) {
    const b = bins[i];
    const cx = padLeft + slot * (i + 0.5);
    const bx = cx - barW / 2;
    const vy = yOf(b.count);
    const h = Math.max(b.count > 0 ? 1.5 : 0, zeroY - vy);

    pieces.push(
      `<rect x="${bx.toFixed(1)}" y="${vy.toFixed(1)}" width="${barW.toFixed(1)}" height="${h.toFixed(1)}" rx="2" fill="${BLUE}"/>`
    );
    pieces.push(
      `<text x="${cx.toFixed(1)}" y="${(vy - 6).toFixed(1)}" text-anchor="middle" font-size="10.5" font-weight="600" fill="${NAVY}" font-family="inherit">${escapeHtml(fmtInt(b.count))}</text>`
    );
    pieces.push(
      `<text x="${cx.toFixed(1)}" y="${height - 26}" text-anchor="middle" font-size="10" fill="#111827" font-family="inherit">${escapeHtml(b.label)}</text>`
    );
  }

  return wrapSvg("hist", width, height, title, desc, pieces.join(""));
}

export interface BoxPlotChartParams {
  title: string;
  desc: string;
  min: number | null;
  p25: number | null;
  median: number | null;
  p75: number | null;
  max: number | null;
  lowerFence: number | null;
  upperFence: number | null;
  nAboveUpperFence: number;
  valueLabel: (v: number) => string;
}

/**
 * Draw a horizontal Tukey box plot SVG on axis 0 .. upperFence * 1.15
 * without xmlns, showing median, Q1-Q3 box, capped whiskers, and out-of-range max note.
 */
export function boxPlotChart(params: BoxPlotChartParams): string {
  const {
    title,
    desc,
    min,
    p25,
    median,
    p75,
    max,
    lowerFence,
    upperFence,
    nAboveUpperFence,
    valueLabel,
  } = params;

  if (
    min === null ||
    p25 === null ||
    median === null ||
    p75 === null ||
    max === null ||
    lowerFence === null ||
    upperFence === null
  ) {
    throw new Error("NO_DATA: Biểu đồ hộp không có đủ thống kê phân vị.");
  }

  assertFiniteValue(min, "boxPlotChart.min");
  assertFiniteValue(p25, "boxPlotChart.p25");
  assertFiniteValue(median, "boxPlotChart.median");
  assertFiniteValue(p75, "boxPlotChart.p75");
  assertFiniteValue(max, "boxPlotChart.max");
  assertFiniteValue(lowerFence, "boxPlotChart.lowerFence");
  assertFiniteValue(upperFence, "boxPlotChart.upperFence");
  assertFiniteValue(nAboveUpperFence, "boxPlotChart.nAboveUpperFence");

  const axisMax =
    upperFence > 0 ? upperFence * 1.15 : Math.max(p75 * 1.15, max, 1);

  const width = 780;
  const height = 270;
  const padLeft = 40;
  const padRight = 36;
  const padTop = 44;
  const padBottom = 64;
  const plotW = width - padLeft - padRight;

  const clampX = (v: number) =>
    padLeft + (Math.max(0, Math.min(axisMax, v)) / axisMax) * plotW;

  const whiskerLow = Math.max(min, lowerFence);
  const whiskerHigh = Math.min(max, upperFence);

  const xMinW = clampX(whiskerLow);
  const xP25 = clampX(p25);
  const xMed = clampX(median);
  const xP75 = clampX(p75);
  const xMaxW = clampX(whiskerHigh);
  const xUpperFence = clampX(upperFence);

  const boxCenterY = 128;
  const boxH = 54;
  const boxTop = boxCenterY - boxH / 2;
  const boxBottom = boxCenterY + boxH / 2;

  const pieces: string[] = [];
  pieces.push(
    `<text x="${padLeft}" y="22" font-size="11" fill="${GRAY}" font-family="inherit">Trục 0 đến 1,15 × hàng rào trên (VNĐ mỗi giao dịch COMPLETED)</text>`
  );

  // Vertical grid ticks along [0, axisMax]
  for (const t of buildTicks(0, axisMax, 4)) {
    const tx = clampX(t).toFixed(1);
    pieces.push(
      `<line x1="${tx}" y1="${padTop}" x2="${tx}" y2="${height - padBottom}" stroke="${GRID}" stroke-width="1"/>`
    );
    pieces.push(
      `<text x="${tx}" y="${height - padBottom + 18}" text-anchor="middle" font-size="10.5" fill="${GRAY}" font-family="inherit">${escapeHtml(valueLabel(t))}</text>`
    );
  }

  // Axis baseline
  pieces.push(
    `<line x1="${padLeft}" y1="${height - padBottom}" x2="${width - padRight}" y2="${height - padBottom}" stroke="#9CA3AF" stroke-width="1.2"/>`
  );

  // Dashed upper fence marker
  pieces.push(
    `<line x1="${xUpperFence.toFixed(1)}" y1="${padTop}" x2="${xUpperFence.toFixed(1)}" y2="${height - padBottom}" stroke="${ORANGE}" stroke-dasharray="4 3" stroke-width="1.5"/>`
  );
  pieces.push(
    `<text x="${xUpperFence.toFixed(1)}" y="${padTop - 8}" text-anchor="middle" font-size="10.5" font-weight="600" fill="${ORANGE}" font-family="inherit">Hàng rào trên: ${escapeHtml(valueLabel(upperFence))}</text>`
  );

  // Whiskers
  pieces.push(
    `<line x1="${xMinW.toFixed(1)}" y1="${boxCenterY}" x2="${xP25.toFixed(1)}" y2="${boxCenterY}" stroke="${NAVY}" stroke-width="2"/>`
  );
  pieces.push(
    `<line x1="${xMinW.toFixed(1)}" y1="${boxCenterY - 14}" x2="${xMinW.toFixed(1)}" y2="${boxCenterY + 14}" stroke="${NAVY}" stroke-width="2"/>`
  );
  pieces.push(
    `<line x1="${xP75.toFixed(1)}" y1="${boxCenterY}" x2="${xMaxW.toFixed(1)}" y2="${boxCenterY}" stroke="${NAVY}" stroke-width="2"/>`
  );
  pieces.push(
    `<line x1="${xMaxW.toFixed(1)}" y1="${boxCenterY - 14}" x2="${xMaxW.toFixed(1)}" y2="${boxCenterY + 14}" stroke="${NAVY}" stroke-width="2"/>`
  );

  // P25..P75 Box
  const boxW = Math.max(2, xP75 - xP25);
  pieces.push(
    `<rect x="${xP25.toFixed(1)}" y="${boxTop.toFixed(1)}" width="${boxW.toFixed(1)}" height="${boxH}" rx="3" fill="${LIGHT}" fill-opacity="0.32" stroke="${BLUE}" stroke-width="2"/>`
  );

  // Median line & label
  pieces.push(
    `<line x1="${xMed.toFixed(1)}" y1="${boxTop.toFixed(1)}" x2="${xMed.toFixed(1)}" y2="${boxBottom.toFixed(1)}" stroke="${NAVY}" stroke-width="3"/>`
  );
  pieces.push(
    `<text x="${xMed.toFixed(1)}" y="${boxTop - 10}" text-anchor="middle" font-size="11" font-weight="700" fill="${NAVY}" font-family="inherit">Trung vị: ${escapeHtml(valueLabel(median))}</text>`
  );

  // Quartile labels below box
  pieces.push(
    `<text x="${xP25.toFixed(1)}" y="${boxBottom + 16}" text-anchor="end" font-size="10.5" fill="${BLUE}" font-family="inherit">P25: ${escapeHtml(valueLabel(p25))}</text>`
  );
  pieces.push(
    `<text x="${xP75.toFixed(1)}" y="${boxBottom + 16}" text-anchor="start" font-size="10.5" fill="${BLUE}" font-family="inherit">P75: ${escapeHtml(valueLabel(p75))}</text>`
  );
  pieces.push(
    `<text x="${xMinW.toFixed(1)}" y="${boxTop - 10}" text-anchor="start" font-size="10" fill="${GRAY}" font-family="inherit">Râu dưới: ${escapeHtml(valueLabel(whiskerLow))}</text>`
  );

  // Out-of-axis maximum note & outlier count
  const maxNote =
    max > axisMax
      ? `Ngoài trục: tối đa ${valueLabel(max)} | Vượt hàng rào trên: ${fmtInt(nAboveUpperFence)} giao dịch`
      : `tối đa ${valueLabel(max)} | Vượt hàng rào trên: ${fmtInt(nAboveUpperFence)} giao dịch`;
  pieces.push(
    `<text x="${width - padRight}" y="${height - 14}" text-anchor="end" font-size="11" font-weight="600" fill="${ORANGE}" font-family="inherit">${escapeHtml(maxNote)}</text>`
  );

  return wrapSvg("box", width, height, title, desc, pieces.join(""));
}
