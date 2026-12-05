import assert from "node:assert/strict";
import test from "node:test";
import { fmtAuto, fmtInt } from "../lib/format_vi";
import {
  BLUE,
  boxPlotChart,
  columnChart,
  escapeHtml,
  hBarChart,
  histogramChart,
  LIGHT,
  lineChart,
  NAVY,
  stackedBarChart,
  waterfallChart,
} from "../lib/report/svg";

function assertValidSvgStructure(svg: string, name: string): void {
  assert.ok(svg.startsWith("<svg "), `${name}: must start with <svg`);
  assert.ok(svg.includes('role="img"'), `${name}: must include role="img"`);
  assert.ok(!svg.includes("xmlns"), `${name}: must NOT include xmlns`);
  assert.ok(
    /<title id="[^"]+">[\s\S]+<\/title>/.test(svg),
    `${name}: must include <title id="...">`
  );
  assert.ok(
    /<desc id="[^"]+">[\s\S]+<\/desc>/.test(svg),
    `${name}: must include <desc id="...">`
  );
  assert.ok(
    !svg.toLowerCase().includes("http"),
    `${name}: must not contain http`
  );
  assert.ok(!svg.includes("NaN"), `${name}: must not contain NaN`);
  assert.ok(!svg.includes("undefined"), `${name}: must not contain undefined`);
}

test("(1) escapeHtml escapes &, <, >, \", and ' cleanly", () => {
  assert.equal(escapeHtml(`&<>"'`), "&amp;&lt;&gt;&quot;&#39;");
  assert.equal(
    escapeHtml(`<script>alert("x" & 'y')</script>`),
    "&lt;script&gt;alert(&quot;x&quot; &amp; &#39;y&#39;)&lt;/script&gt;"
  );
});

test("(2) all 7 chart helpers render valid SVG with role='img', <title>, no xmlns, no http/NaN/undefined", () => {
  const sCol = columnChart({
    title: "Cột kiểm thử",
    desc: "Mô tả cột",
    categories: ["A", "B"],
    series: [
      { name: "Q3", color: BLUE, values: [100, 200] },
      { name: "Q4", color: LIGHT, values: [150, 180] },
    ],
    valueLabel: fmtInt,
    axisLabel: "VNĐ",
  });
  assertValidSvgStructure(sCol, "columnChart");

  const sHbar = hBarChart({
    title: "Thanh ngang",
    desc: "Mô tả thanh ngang",
    categories: ["FRESH_MILK", "CHEESE"],
    series: [
      { name: "Q3", color: BLUE, values: [2.1, 1.9] },
      { name: "Q4", color: LIGHT, values: [1.3, 1.8] },
    ],
    valueLabel: (v) => String(v),
    axisLabel: "tỷ VNĐ",
  });
  assertValidSvgStructure(sHbar, "hBarChart");

  const sStack = stackedBarChart({
    title: "Cột chồng",
    desc: "Mô tả cột chồng",
    categories: ["Q3", "Q4"],
    segments: [
      { name: "DIRECT", color: NAVY, values: [2.7, 1.9] },
      { name: "GENERAL_TRADE", color: BLUE, values: [2.8, 2.5] },
    ],
    valueLabel: (v) => String(v),
    axisLabel: "tỷ VNĐ",
  });
  assertValidSvgStructure(sStack, "stackedBarChart");

  const sLine = lineChart({
    title: "Đường xu hướng",
    desc: "Mô tả đường",
    labels: ["2025-01", "2025-02", "2025-03"],
    values: [2.5, 2.6, 2.4],
    valueLabel: (v) => String(v),
    axisLabel: "tỷ VNĐ",
  });
  assertValidSvgStructure(sLine, "lineChart");

  const sWf = waterfallChart({
    title: "Thác nước",
    desc: "Mô tả thác nước",
    startLabel: "Q3",
    startValue: 100,
    steps: [
      { label: "Nhóm 1", value: -30 },
      { label: "Nhóm 2", value: 10 },
    ],
    endLabel: "Q4",
    endValue: 80,
    valueLabel: fmtInt,
    axisLabel: "VNĐ",
  });
  assertValidSvgStructure(sWf, "waterfallChart");

  const sHist = histogramChart({
    title: "Histogram",
    desc: "Mô tả histogram",
    bins: [
      { label: "[0, 250k)", count: 1322 },
      { label: "[250k, 500k)", count: 6053 },
    ],
    axisLabel: "Số giao dịch",
  });
  assertValidSvgStructure(sHist, "histogramChart");

  const sBox = boxPlotChart({
    title: "Box plot",
    desc: "Mô tả box plot",
    min: 33440,
    p25: 340860,
    median: 617500,
    p75: 1044767.5,
    max: 79744500,
    lowerFence: -715000,
    upperFence: 2100628.75,
    nAboveUpperFence: 2921,
    valueLabel: fmtAuto,
  });
  assertValidSvgStructure(sBox, "boxPlotChart");
});

test("(3) waterfallChart throws WATERFALL_MISMATCH when startValue + steps does not equal endValue", () => {
  assert.throws(
    () =>
      waterfallChart({
        title: "Lỗi thác nước",
        desc: "Lệch tổng",
        startLabel: "Q3",
        startValue: 100,
        steps: [
          { label: "A", value: -20 },
          { label: "B", value: 5 },
        ],
        endLabel: "Q4",
        endValue: 90,
        valueLabel: fmtInt,
        axisLabel: "VNĐ",
      }),
    /WATERFALL_MISMATCH/
  );
});

test("(4) empty data throws NO_DATA across all chart helpers", () => {
  assert.throws(
    () =>
      columnChart({
        title: "Empty col",
        desc: "Empty",
        categories: [],
        series: [{ name: "S", color: BLUE, values: [] }],
        valueLabel: fmtInt,
        axisLabel: "x",
      }),
    /NO_DATA/
  );
  assert.throws(
    () =>
      hBarChart({
        title: "Empty hbar",
        desc: "Empty",
        categories: ["A"],
        series: [],
        valueLabel: fmtInt,
        axisLabel: "x",
      }),
    /NO_DATA/
  );
  assert.throws(
    () =>
      stackedBarChart({
        title: "Empty stack",
        desc: "Empty",
        categories: [],
        segments: [{ name: "S", color: BLUE, values: [] }],
        valueLabel: fmtInt,
        axisLabel: "x",
      }),
    /NO_DATA/
  );
  assert.throws(
    () =>
      lineChart({
        title: "Empty line",
        desc: "Empty",
        labels: [],
        values: [],
        valueLabel: fmtInt,
        axisLabel: "x",
      }),
    /NO_DATA/
  );
  assert.throws(
    () =>
      waterfallChart({
        title: "Empty wf",
        desc: "Empty",
        startLabel: "Q3",
        startValue: 0,
        steps: [],
        endLabel: "Q4",
        endValue: 0,
        valueLabel: fmtInt,
        axisLabel: "x",
      }),
    /NO_DATA/
  );
  assert.throws(
    () =>
      histogramChart({
        title: "Empty hist",
        desc: "Empty",
        bins: [],
        axisLabel: "x",
      }),
    /NO_DATA/
  );
  assert.throws(
    () =>
      boxPlotChart({
        title: "Empty box",
        desc: "Empty",
        min: null,
        p25: null,
        median: null,
        p75: null,
        max: null,
        lowerFence: null,
        upperFence: null,
        nAboveUpperFence: 0,
        valueLabel: fmtAuto,
      }),
    /NO_DATA/
  );
});

test("(5) null series values render 'n/a' without emitting 'null'", () => {
  const svg = columnChart({
    title: "Cột có giá trị thiếu",
    desc: "Một điểm dữ liệu bị thiếu",
    categories: ["A", "B"],
    series: [{ name: "Q3", color: BLUE, values: [50, null] }],
    valueLabel: fmtInt,
    axisLabel: "VNĐ",
  });
  assert.ok(svg.includes(">n/a<"));
  assert.ok(!svg.includes("null"));
});

test("(6) boxPlotChart contains median label and out-of-range maximum note", () => {
  const svg = boxPlotChart({
    title: "Phân bố doanh thu",
    desc: "Hộp và râu",
    min: 33440,
    p25: 340860,
    median: 617500,
    p75: 1044767.5,
    max: 79744500,
    lowerFence: -715000,
    upperFence: 2100628.75,
    nAboveUpperFence: 2921,
    valueLabel: fmtAuto,
  });
  assert.ok(svg.includes("Trung vị: 617.500"));
  assert.ok(svg.includes("tối đa 79.744.500"));
  assert.ok(svg.includes("2.921"));
});

test("(7) identical inputs produce deterministic identical SVG output", () => {
  const params = {
    title: "Định lượng xác định",
    desc: "Không đổi qua các lần gọi",
    categories: ["Q3", "Q4"],
    series: [{ name: "S", color: BLUE, values: [120, 95] }],
    valueLabel: fmtInt,
    axisLabel: "VNĐ",
  };
  assert.equal(columnChart(params), columnChart(params));
});

test("(8) single-category grouped columnChart and hBarChart render both series bars without n/a", () => {
  const colSvg = columnChart({
    title: "Tổng doanh thu ghi nhận Q3 và Q4",
    desc: "Một danh mục với hai series",
    categories: ["Doanh thu ghi nhận"],
    series: [
      { name: "Q3 2025", color: BLUE, values: [8489471127] },
      { name: "Q4 2025", color: LIGHT, values: [7287347118] },
    ],
    valueLabel: fmtInt,
    axisLabel: "VNĐ",
  });
  assertValidSvgStructure(colSvg, "singleCategoryColumnChart");
  assert.ok(!colSvg.includes("n/a"));
  const colBarRects = colSvg.match(/<rect\b[^>]*\brx="3"[^>]*>/g) ?? [];
  assert.equal(colBarRects.length, 2);
  assert.ok(colBarRects.some((r) => r.includes(`fill="${BLUE}"`)));
  assert.ok(colBarRects.some((r) => r.includes(`fill="${LIGHT}"`)));
  assert.ok(colSvg.includes(`>${fmtInt(8489471127)}<`));
  assert.ok(colSvg.includes(`>${fmtInt(7287347118)}<`));

  const hbarSvg = hBarChart({
    title: "Thanh ngang một danh mục hai series",
    desc: "Một danh mục với hai series",
    categories: ["Doanh thu ghi nhận"],
    series: [
      { name: "Q3 2025", color: BLUE, values: [8489471127] },
      { name: "Q4 2025", color: LIGHT, values: [7287347118] },
    ],
    valueLabel: fmtInt,
    axisLabel: "VNĐ",
  });
  assertValidSvgStructure(hbarSvg, "singleCategoryHBarChart");
  assert.ok(!hbarSvg.includes("n/a"));
  const hbarBarRects = hbarSvg.match(/<rect\b[^>]*\brx="3"[^>]*>/g) ?? [];
  assert.equal(hbarBarRects.length, 2);
  assert.ok(hbarBarRects.some((r) => r.includes(`fill="${BLUE}"`)));
  assert.ok(hbarBarRects.some((r) => r.includes(`fill="${LIGHT}"`)));
  assert.ok(hbarSvg.includes(`>${fmtInt(8489471127)}<`));
  assert.ok(hbarSvg.includes(`>${fmtInt(7287347118)}<`));
});
