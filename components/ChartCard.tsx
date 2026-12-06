"use client";

import type { ReactNode } from "react";
import { CHART_SOURCE_NOTE } from "./chartBuilders";

export interface ChartCardProps {
  code?: string;
  title: string;
  question: string;
  svgHtml: string | null;
  sourceNote?: string;
  detailsSummary?: string;
  detailsContent?: ReactNode;
  className?: string;
}

export function ChartCard({
  code,
  title,
  question,
  svgHtml,
  sourceNote,
  detailsSummary,
  detailsContent,
  className,
}: ChartCardProps) {
  return (
    <article
      className={className ? `card chart-card ${className}` : "card chart-card"}
    >
      <div className="chart-card-head">
        {code && <span className="chart-code-badge">{code}</span>}
        <h3 className="chart-card-title">{title}</h3>
      </div>

      <p className="chart-card-question">
        <strong>Câu hỏi phân tích:</strong> {question}
      </p>

      {svgHtml ? (
        <div
          className="chart-wrap chart-svg-scroll"
          // Safe: svgHtml is built exclusively by self-contained lib/report/svg helpers
          // that escape every dynamic value via escapeHtml(). No user HTML is rendered.
          dangerouslySetInnerHTML={{ __html: svgHtml }}
        />
      ) : (
        <div className="notice-banner notice-banner--info" role="status">
          Chưa có dữ liệu
        </div>
      )}

      {detailsContent && (
        <details className="chart-details">
          <summary>{detailsSummary ?? "Xem bảng số liệu"}</summary>
          <div className="chart-details-body">{detailsContent}</div>
        </details>
      )}

      <p className="chart-source-note">
        {sourceNote ?? CHART_SOURCE_NOTE}
      </p>
    </article>
  );
}
