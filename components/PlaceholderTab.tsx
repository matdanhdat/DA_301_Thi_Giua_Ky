"use client";

import { formatIntVi } from "../lib/ui/runner";
import type { RunState, TabId } from "../lib/ui/types";

interface PlaceholderTabProps {
  tabId: Exclude<TabId, "overview" | "data">;
  title: string;
  description: string;
  runState: RunState;
  onGoToData: () => void;
}

export function PlaceholderTab({
  tabId,
  title,
  description,
  runState,
  onGoToData,
}: PlaceholderTabProps) {
  const hasResult = runState.agent !== null;

  return (
    <section
      id={`panel-${tabId}`}
      role="tabpanel"
      aria-labelledby={`tab-${tabId}`}
    >
      <div className="card">
        <h2>{title}</h2>
        <p className="muted">{description}</p>

        {runState.status === "stopped" && runState.stopInfo ? (
          <div className="notice-banner notice-banner--warn">
            <p style={{ margin: "0 0 6px", fontWeight: 700 }}>
              Agent dừng tại chốt kiểm tra (
              <code>{runState.stopInfo.code}</code>)
            </p>
            <p style={{ margin: 0 }}>{runState.stopInfo.message}</p>
          </div>
        ) : !hasResult ? (
          <div className="notice-banner notice-banner--info">
            Chạy Agent ở tab Dữ liệu để xem kết quả.
          </div>
        ) : (
          <div className="notice-banner notice-banner--ok">
            <p style={{ margin: "0 0 6px", fontWeight: 700 }}>
              Đã có dữ liệu từ lượt chạy Agent (mã{" "}
              <code>{runState.agent?.runId}</code>)
            </p>
            <p style={{ margin: 0 }}>
              Trạng thái Agent: <strong>{runState.agent?.status}</strong>
              {runState.insights
                ? ` — Đã sẵn sàng ${formatIntVi(runState.insights.insights.length)} insight và ${formatIntVi(runState.insights.actions.length)} hành động (chi tiết trực quan hoàn thiện ở bước tiếp theo).`
                : " — Đang chờ kết quả insight rule-based hoàn tất."}
            </p>
          </div>
        )}

        <div className="btn-row">
          <button
            type="button"
            className="btn btn-secondary"
            onClick={onGoToData}
          >
            Đi tới tab Dữ liệu
          </button>
        </div>
      </div>
    </section>
  );
}
