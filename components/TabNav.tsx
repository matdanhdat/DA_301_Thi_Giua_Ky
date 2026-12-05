"use client";

import type { RunStatus, TabId } from "../lib/ui/types";

export interface TabDefinition {
  id: TabId;
  label: string;
}

export const APP_TABS: readonly TabDefinition[] = [
  { id: "overview", label: "Tổng quan" },
  { id: "data", label: "Dữ liệu" },
  { id: "quality", label: "Chất lượng" },
  { id: "eda", label: "EDA" },
  { id: "kpi", label: "KPI & Chẩn đoán" },
  { id: "agent", label: "Agent & Báo cáo" },
];

interface TabNavProps {
  activeTab: TabId;
  onSelectTab: (tab: TabId) => void;
  runStatus: RunStatus;
}

export function TabNav({ activeTab, onSelectTab, runStatus }: TabNavProps) {
  return (
    <div className="tab-nav-wrap">
      <nav className="tab-nav" role="tablist" aria-label="Điều hướng phân tích">
        {APP_TABS.map((tab) => {
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              aria-controls={`panel-${tab.id}`}
              id={`tab-${tab.id}`}
              className={`tab-btn${isActive ? " tab-btn--active" : ""}`}
              onClick={() => onSelectTab(tab.id)}
            >
              <span>{tab.label}</span>
              {tab.id === "data" && runStatus === "running" && (
                <span className="spinner spinner--light" aria-hidden="true" />
              )}
            </button>
          );
        })}
      </nav>
    </div>
  );
}
