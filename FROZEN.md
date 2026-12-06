Module 00: các file app/page.tsx, app/api/health/route.ts, data_de03/*. Module sau KHÔNG được sửa các file này trừ khi được yêu cầu rõ.

Module 01: lib/csv.ts, lib/gate1.ts, app/api/gate1/route.ts, tests/*. Module sau KHÔNG được sửa trừ khi được yêu cầu rõ.

Module 01B: next.config.ts dùng key /api/** để đóng gói data_de03 cho mọi API. Module sau KHÔNG đổi key này; API mới tự được đóng gói.

Module 02: lib/columns.ts, lib/dimensions.ts, lib/prepare.ts, app/api/prepare/route.ts, tests/prepare.test.ts. Module sau KHÔNG được sửa trừ khi được yêu cầu rõ.

Module 03: lib/money.ts, lib/events.ts, lib/enrich.ts, app/api/enrich/route.ts, tests/money.test.ts, tests/enrich.test.ts. Module sau KHÔNG được sửa trừ khi được yêu cầu rõ.

Module 03B: lib/enrich.ts và lib/events.ts đã vá (ngoại lệ một lần), thêm tests/enrich_guard.test.ts. Module sau KHÔNG được sửa trừ khi được yêu cầu rõ.

Module 04: lib/pipeline.ts, lib/quality.ts, lib/gate2.ts, lib/export.ts, app/api/quality/route.ts, app/api/export/route.ts, tests/quality.test.ts, tests/export.test.ts. Module sau KHÔNG được sửa trừ khi được yêu cầu rõ.

Module 05: lib/targets.ts, lib/kpi.ts, lib/decompose.ts, lib/returns.ts, app/api/analysis/route.ts, tests/analysis.test.ts. Module sau KHÔNG được sửa trừ khi được yêu cầu rõ.

Module 06: lib/stats.ts, lib/attribution.ts, app/api/returns-attribution/route.ts, tests/stats.test.ts, tests/attribution.test.ts. Module sau KHÔNG được sửa trừ khi được yêu cầu rõ.

Module 07: lib/eda.ts, app/api/eda/route.ts, tests/eda.test.ts. Module sau KHÔNG được sửa trừ khi được yêu cầu rõ.

Module 08: lib/replay.ts, app/api/replay/route.ts, tests/replay.test.ts. Module sau KHÔNG được sửa trừ khi được yêu cầu rõ.

Module 09: lib/replay.ts chỉ thêm từ khóa export cho decimalsEqualExact (không đổi logic), thêm verify/independent_kpi.ts, scripts/evidence.ts, tests/replay_guard.test.ts, tests/independent.test.ts, docs/TEST_EVIDENCE.md, docs/RUN_LOG.md. Module sau KHÔNG được sửa trừ khi được yêu cầu rõ.

Module 09B: scripts/evidence.ts, docs/TEST_EVIDENCE.md và docs/RUN_LOG.md đã sửa nội dung hồ sơ cho đúng sự thật (ngoại lệ một lần). Module sau KHÔNG được sửa trừ khi được yêu cầu rõ.

Module 10: lib/pipeline_input.ts, lib/skills/definitions.ts, lib/agent.ts, app/api/agent/run/route.ts, app/api/agent/skills/route.ts, app/api/agent/export/route.ts, scripts/gen_skill_docs.ts, skills/*.md, docs/AGENT_ARCHITECTURE.md, tests/skills.test.ts, tests/agent.test.ts. Module sau KHÔNG được sửa trừ khi được yêu cầu rõ.

Module 11: lib/format_vi.ts, lib/drivers.ts, lib/explain.ts, lib/insights.ts, lib/insights_run.ts, app/api/insights/route.ts, tests/drivers.test.ts, tests/insights.test.ts. Module sau KHÔNG được sửa trừ khi được yêu cầu rõ.

Module 12: lib/ai/fact_sheet.ts, lib/ai/validate.ts, lib/ai/gemini.ts, lib/ai/ai_insight.ts, app/api/insights/ai/route.ts, app/api/ai/status/route.ts, app/api/ai/ping/route.ts, tests/ai_validate.test.ts, tests/ai_insight.test.ts. Module sau KHÔNG được sửa trừ khi được yêu cầu rõ.

Module 13: lib/report/svg.ts, lib/report/bundle.ts, lib/report/checks.ts, lib/report/html.ts, app/api/report/route.ts, scripts/gen_sample_report.ts, docs/BAO_CAO_MAU.html, tests/report_svg.test.ts, tests/report.test.ts. Module sau KHÔNG được sửa trừ khi được yêu cầu rõ.

Module 14a: lib/ui/request.ts, lib/ui/upload.ts, lib/ui/csv_merge.ts, lib/ui/fetch_json.ts, lib/ui/index.ts, tests/ui_logic.test.ts. Module sau KHÔNG được sửa trừ khi được yêu cầu rõ.

Module 14b: lib/ui/limits.ts, lib/ui/types.ts, lib/ui/runner.ts, app/layout.tsx, app/globals.css, app/page.tsx, app/error.tsx, app/not-found.tsx, components/TabNav.tsx, components/OverviewTab.tsx, components/DataTab.tsx, components/PlaceholderTab.tsx, tests/ui_flow.test.ts (và cập nhật lib/ui/upload.ts, lib/ui/index.ts, tests/ui_logic.test.ts). Module sau KHÔNG được sửa trừ khi được yêu cầu rõ.

Module 14c: lib/ui/fetch_text.ts, lib/ui/format.ts, lib/ui/csv_export.ts, components/QualityTab.tsx, components/EdaTab.tsx, components/KpiDiagnosisTab.tsx, components/AgentReportTab.tsx, tests/ui_downloads.test.ts, scripts/e2e_ui.ts (và cập nhật lib/ui/types.ts, lib/ui/index.ts, app/globals.css, app/page.tsx, package.json, .gitignore). Module sau KHÔNG được sửa trừ khi được yêu cầu rõ.

Module 14d: components/StopNoticeBanner.tsx, docs/HUONG_DAN_SU_DUNG.md (và cập nhật components/DataTab.tsx, components/QualityTab.tsx, components/EdaTab.tsx, components/KpiDiagnosisTab.tsx, components/AgentReportTab.tsx, components/PlaceholderTab.tsx, scripts/e2e_ui.ts). Module sau KHÔNG được sửa trừ khi được yêu cầu rõ.

Module 15: làm đẹp giao diện (cập nhật app/globals.css, app/layout.tsx, app/page.tsx, components/TabNav.tsx, components/OverviewTab.tsx, components/DataTab.tsx, components/StopNoticeBanner.tsx, components/KpiDiagnosisTab.tsx, components/QualityTab.tsx, components/EdaTab.tsx, components/AgentReportTab.tsx). Module sau KHÔNG được sửa trừ khi được yêu cầu rõ.

Module 16: thêm biểu đồ SVG vào giao diện và sửa bố cục (thêm components/ChartCard.tsx, components/chartBuilders.ts, tests/ui_charts.test.ts, scripts/e2e_charts.ts; cập nhật components/KpiDiagnosisTab.tsx, components/EdaTab.tsx, components/DataTab.tsx, app/globals.css, package.json, FROZEN.md). Module sau KHÔNG được sửa trừ khi được yêu cầu rõ.

Module 17: làm đẹp vòng 2 (cập nhật components/OverviewTab.tsx, components/KpiDiagnosisTab.tsx, components/chartBuilders.ts, components/AgentReportTab.tsx, components/TabNav.tsx, components/QualityTab.tsx, components/EdaTab.tsx, app/page.tsx, app/globals.css, package.json, FROZEN.md; thêm tests/ui_visual.test.ts, scripts/e2e_visual.ts). Module sau KHÔNG được sửa trừ khi được yêu cầu rõ.
