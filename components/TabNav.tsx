"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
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

function renderTabIcon(tabId: TabId): ReactNode {
  switch (tabId) {
    case "overview":
      return (
        <svg className="tab-icon" viewBox="0 0 20 20" fill="none" aria-hidden="true">
          <path
            d="M3 9.5L10 3.5L17 9.5V16.5C17 17.05 16.55 17.5 16 17.5H12.5V12.5H7.5V17.5H4C3.45 17.5 3 17.05 3 16.5V9.5Z"
            stroke="currentColor"
            strokeWidth="1.7"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    case "data":
      return (
        <svg className="tab-icon" viewBox="0 0 20 20" fill="none" aria-hidden="true">
          <ellipse cx="10" cy="5.5" rx="6" ry="2.5" stroke="currentColor" strokeWidth="1.7" />
          <path
            d="M4 5.5V10C4 11.38 6.69 12.5 10 12.5C13.31 12.5 16 11.38 16 10V5.5"
            stroke="currentColor"
            strokeWidth="1.7"
          />
          <path
            d="M4 10V14.5C4 15.88 6.69 17 10 17C13.31 17 16 15.88 16 14.5V10"
            stroke="currentColor"
            strokeWidth="1.7"
          />
        </svg>
      );
    case "quality":
      return (
        <svg className="tab-icon" viewBox="0 0 20 20" fill="none" aria-hidden="true">
          <path
            d="M10 2.5L16 5V9.5C16 13.4 13.45 16.45 10 17.5C6.55 16.45 4 13.4 4 9.5V5L10 2.5Z"
            stroke="currentColor"
            strokeWidth="1.7"
            strokeLinejoin="round"
          />
          <path
            d="M7.3 10.1L9.2 12L13 8.2"
            stroke="currentColor"
            strokeWidth="1.7"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    case "eda":
      return (
        <svg className="tab-icon" viewBox="0 0 20 20" fill="none" aria-hidden="true">
          <path
            d="M3.5 16.5H16.5M5.5 14V10M10 14V6M14.5 14V8"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
          />
        </svg>
      );
    case "kpi":
      return (
        <svg className="tab-icon" viewBox="0 0 20 20" fill="none" aria-hidden="true">
          <path
            d="M3.5 14.5L8 10L11 12.5L16.5 6.5"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M13 6.5H16.5V10"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    case "agent":
      return (
        <svg className="tab-icon" viewBox="0 0 20 20" fill="none" aria-hidden="true">
          <rect
            x="4"
            y="3"
            width="12"
            height="14"
            rx="2"
            stroke="currentColor"
            strokeWidth="1.7"
          />
          <path
            d="M7 7.5H13M7 10.5H13M7 13.5H10.5"
            stroke="currentColor"
            strokeWidth="1.7"
            strokeLinecap="round"
          />
        </svg>
      );
  }
}

interface TabNavProps {
  activeTab: TabId;
  onSelectTab: (tab: TabId) => void;
  runStatus: RunStatus;
}

export function TabNav({ activeTab, onSelectTab, runStatus }: TabNavProps) {
  const navWrapRef = useRef<HTMLDivElement | null>(null);
  const [canScrollRight, setCanScrollRight] = useState(false);

  useEffect(() => {
    const el = navWrapRef.current;
    if (!el) return;

    const updateScrollIndicator = () => {
      const remaining = el.scrollWidth - el.scrollLeft - el.clientWidth;
      setCanScrollRight(remaining > 6);
    };

    updateScrollIndicator();
    el.addEventListener("scroll", updateScrollIndicator, { passive: true });
    window.addEventListener("resize", updateScrollIndicator);
    return () => {
      el.removeEventListener("scroll", updateScrollIndicator);
      window.removeEventListener("resize", updateScrollIndicator);
    };
  }, []);

  useEffect(() => {
    const el = navWrapRef.current;
    if (!el) return;

    const remaining = el.scrollWidth - el.scrollLeft - el.clientWidth;
    setCanScrollRight(remaining > 6);

    if (el.scrollWidth <= el.clientWidth + 2) return;
    const activeBtn = el.querySelector<HTMLButtonElement>(`#tab-${activeTab}`);
    if (!activeBtn) return;

    const targetLeft = Math.max(
      0,
      activeBtn.offsetLeft - (el.clientWidth - activeBtn.clientWidth) / 2
    );
    const reducedMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    ).matches;
    if (typeof el.scrollTo === "function") {
      el.scrollTo({
        left: targetLeft,
        behavior: reducedMotion ? "auto" : "smooth",
      });
    } else {
      el.scrollLeft = targetLeft;
    }
  }, [activeTab]);

  return (
    <aside className="app-sidebar" aria-label="Điều hướng chính">
      <div className="sidebar-brand">
        <div className="css-logo" aria-label="Logo Sữa Đồng Xanh">
          <span className="css-logo-mark" aria-hidden="true">
            <span className="css-logo-drop" />
            <span className="css-logo-leaf" />
          </span>
          <span className="css-logo-text">
            <span className="css-logo-name">Sữa Đồng Xanh</span>
            <span className="css-logo-sub">Đồng Xanh Analytics</span>
          </span>
        </div>
      </div>

      <div
        className={`sidebar-nav-shell${
          canScrollRight ? " is-scrollable-right" : ""
        }`}
      >
        <div className="tab-nav-wrap" ref={navWrapRef}>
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
                  {renderTabIcon(tab.id)}
                  <span className="tab-btn-label">{tab.label}</span>
                  {tab.id === "data" && runStatus === "running" && (
                    <span className="spinner spinner--light tab-spinner" aria-hidden="true" />
                  )}
                </button>
              );
            })}
          </nav>
        </div>
        <span className="tab-scroll-fade-right" aria-hidden="true" />
      </div>

      <div className="sidebar-footer-note">Dữ liệu giả lập phục vụ thi</div>
    </aside>
  );
}
