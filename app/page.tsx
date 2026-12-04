"use client";

import { useState } from "react";

export default function HomePage() {
  const [result, setResult] = useState<string>("");
  const [loading, setLoading] = useState<boolean>(false);

  async function handleCheckApi() {
    setLoading(true);
    try {
      const response = await fetch("/api/health", { cache: "no-store" });
      const data = await response.json();
      setResult(JSON.stringify(data, null, 2));
    } catch (error) {
      setResult(
        JSON.stringify(
          {
            error: error instanceof Error ? error.message : "Unknown error",
          },
          null,
          2
        )
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <main>
      <p>Agent Đề 03 - khung OK</p>
      <button type="button" onClick={handleCheckApi} disabled={loading}>
        {loading ? "Đang kiểm tra..." : "Kiểm tra API"}
      </button>
      {result && <pre>{result}</pre>}
    </main>
  );
}
