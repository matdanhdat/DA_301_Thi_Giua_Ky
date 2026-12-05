# Nhật ký chạy kiểm chứng (RUN LOG)

- Thời điểm chạy (UTC): `2026-12-05T00:38:06.903Z`
- Node: `v20.18.0`
- Commit: `f81c698`

| Thời điểm (UTC) | Bước | Kết quả | Số liệu chính | durationMs |
| --- | --- | --- | --- | --- |
| 2026-12-05T00:38:06.990Z | gate1(source_A.csv) | ok | rowCount=24000, errors=0 | 63.53 |
| 2026-12-05T00:38:07.054Z | gate1(source_B.csv) | ok | rowCount=24480, errors=0 | 63.77 |
| 2026-12-05T00:38:07.420Z | prepare(source_A + source_B) | ok | raw=48480, clean=45120, quarantine=2880, duplicates=480 | 366.74 |
| 2026-12-05T00:38:08.385Z | enrich(clean, events.csv) | ok | rows=45120, revenue=32418510810, grossProfit=9134611616 | 964.36 |
| 2026-12-05T00:38:08.645Z | buildQualityReport(gate2) | ok | gate2.ok=true, cleanRatio=0.930700, completedClean=39880 | 260.56 |
| 2026-12-05T00:38:12.620Z | GET /api/export (manifest + clean parts) | ok | status=200, cleanRows=45120, cleanParts=4 | 3975.11 |
| 2026-12-05T00:38:13.588Z | POST /api/analysis | ok | status=200, revenue2025=32418510810, returnRate2025=0.05248402195347953 | 967.81 |
| 2026-12-05T00:38:14.168Z | replay(run1) | ok | cleanRows=46120, newKeys=1000, revenue=33164597665 | 181.51 |
| 2026-12-05T00:38:14.357Z | replay(run2) | ok | cleanRows=46120, keySetMatch=true, revenue=33164597665 | 189.53 |
| 2026-12-05T00:38:14.525Z | replay(secondLoad) | ok | cleanRows=46120, newKeys=0, duplicatesVsState=1050, revenue=33164597665 | 167.88 |
| 2026-12-05T00:38:14.799Z | verifyFromExport (independent KPI) | ok | rows=45120, mismatchRows=0, revenue2025=32418510810 | 273.82 |
