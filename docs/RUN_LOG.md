# Nhật ký chạy kiểm chứng (RUN LOG)

- Thời điểm chạy (UTC): `2026-12-05T00:55:42.736Z`
- Node: `v20.18.0`
- Commit nền (HEAD trước khi commit hồ sơ này): `d068378`

| Thời điểm kết thúc (UTC) | Bước | Kết quả | Số liệu chính | durationMs |
| --- | --- | --- | --- | --- |
| 2026-12-05T00:55:42.820Z | gate1(source_A.csv) | ok | rowCount=24000, errors=0 | 60.37 |
| 2026-12-05T00:55:42.880Z | gate1(source_B.csv) | ok | rowCount=24480, errors=0 | 60.03 |
| 2026-12-05T00:55:43.215Z | prepare(source_A + source_B) | ok | raw=48480, clean=45120, quarantine=2880, duplicates=480 | 334.95 |
| 2026-12-05T00:55:44.187Z | enrich(clean, events.csv) | ok | rows=45120, revenue=32418510810, grossProfit=9134611616 | 971.15 |
| 2026-12-05T00:55:44.460Z | buildQualityReport(gate2) | ok | gate2.ok=true, cleanRatio=0.930700, completedClean=39880 | 273.66 |
| 2026-12-05T00:55:48.380Z | GET /api/export (manifest + clean parts) | ok | status=200, cleanRows=45120, cleanParts=4 | 3920.09 |
| 2026-12-05T00:55:49.560Z | POST /api/analysis | ok | status=200, revenue2025=32418510810, returnRate2025=0.05248402195347953 | 1179.27 |
| 2026-12-05T00:55:49.746Z | replay(run1) | ok | cleanRows=46120, newKeys=1000, revenue=33164597665 | 184.76 |
| 2026-12-05T00:55:49.918Z | replay(run2) | ok | cleanRows=46120, keySetMatch=true, revenue=33164597665 | 172.05 |
| 2026-12-05T00:55:50.081Z | replay(secondLoad) | ok | cleanRows=46120, newKeys=0, duplicatesVsState=1050, revenue=33164597665 | 163.35 |
| 2026-12-05T00:55:50.757Z | verifyFromExport (independent KPI) | ok | rows=45120, mismatchRows=0, revenue2025=32418510810 | 277.3 |

Các bước khác ghi lúc kết thúc bước; ba dòng replay tính từ thời điểm bắt đầu thật của kịch bản (`2026-12-05T00:55:49.561Z`) cộng thời lượng đo được.
