import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { POST as agentRunPost } from "../app/api/agent/run/route";
import { POST as insightsPost } from "../app/api/insights/route";
import {
  buildInputKey,
  createInitialRunState,
  executeRunAllFlow,
  formatBytesVi,
  formatIntVi,
  isCheckpointStopCode,
  type RunState,
} from "../lib/ui";

async function withMockFetch(
  mockFn: typeof fetch,
  run: () => Promise<void>
): Promise<void> {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = mockFn;
  try {
    await run();
  } finally {
    globalThis.fetch = originalFetch;
  }
}

test("1. executeRunAllFlow runs agent -> insights sequentially (never calls /api/report) and transitions to done", async () => {
  const calledUrls: string[] = [];
  const stateHistory: RunState[] = [];

  await withMockFetch(
    async (input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      calledUrls.push(url);
      const req = new Request(`http://localhost${url}`, {
        method: init?.method ?? "POST",
        headers: init?.headers,
        body: init?.body as string,
      });
      if (url === "/api/agent/run") {
        return agentRunPost(req);
      }
      if (url === "/api/insights") {
        return insightsPost(req);
      }
      throw new Error(`Unexpected URL: ${url}`);
    },
    async () => {
      const finalState = await executeRunAllFlow({
        source: "builtin",
        files: [],
        previousState: createInitialRunState("builtin"),
        onStateChange: (s) => stateHistory.push(s),
      });

      assert.ok(finalState);
      assert.deepEqual(calledUrls, ["/api/agent/run", "/api/insights"]);
      assert.equal(finalState.status, "done");
      assert.equal(finalState.stepProgress.agent, "done");
      assert.equal(finalState.stepProgress.insights, "done");
      assert.ok(finalState.agent);
      assert.ok(finalState.insights);
      assert.equal(finalState.timings.agentMs !== null, true);
      assert.equal(finalState.timings.insightsMs !== null, true);
      assert.equal(finalState.timings.totalMs !== null, true);
      assert.equal(stateHistory.length, 3);
      assert.equal(stateHistory[0].status, "running");
      assert.equal(stateHistory[0].currentStep, "agent");
      assert.equal(stateHistory[1].status, "running");
      assert.equal(stateHistory[1].currentStep, "insights");
      assert.equal(stateHistory[2].status, "done");

      // Re-running with identical input while done does NOT call API unless force=true
      const skipped = await executeRunAllFlow({
        source: "builtin",
        files: [],
        previousState: finalState,
        force: false,
        onStateChange: () => {
          throw new Error("Should not emit state change on duplicate done run");
        },
      });
      assert.equal(skipped, finalState);
      assert.deepEqual(calledUrls, ["/api/agent/run", "/api/insights"]);

      // force=true ("Chạy lại") re-runs cleanly
      const rerun = await executeRunAllFlow({
        source: "builtin",
        files: [],
        previousState: finalState,
        force: true,
        onStateChange: () => undefined,
      });
      assert.equal(rerun?.status, "done");
      assert.deepEqual(calledUrls, [
        "/api/agent/run",
        "/api/insights",
        "/api/agent/run",
        "/api/insights",
      ]);
    }
  );
});

test("2. executeRunAllFlow handles invalid upload files locally without calling any API", async () => {
  let fetchCalls = 0;
  let validationMsg: string | null = null;

  await withMockFetch(
    async () => {
      fetchCalls += 1;
      return new Response("{}");
    },
    async () => {
      const res = await executeRunAllFlow({
        source: "upload",
        files: [{ name: "bad space.csv", size: 10, text: "a,b\n1,2\n" }],
        previousState: createInitialRunState("upload"),
        onStateChange: () => {
          throw new Error("Should not transition to running when invalid");
        },
        onValidationError: (msg) => {
          validationMsg = msg;
        },
      });

      assert.equal(res, null);
      assert.equal(fetchCalls, 0);
      assert.ok(validationMsg);
      assert.ok((validationMsg as string).includes("bad space.csv"));
    }
  );
});

test("3. executeRunAllFlow runs real upload source_A.csv + source_B.csv to done", async () => {
  const dataDir = path.join(process.cwd(), "data_de03");
  const textA = fs.readFileSync(path.join(dataDir, "source_A.csv"), "utf8");
  const textB = fs.readFileSync(path.join(dataDir, "source_B.csv"), "utf8");
  const encoder = new TextEncoder();

  const calledUrls: string[] = [];
  await withMockFetch(
    async (input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      calledUrls.push(url);
      const req = new Request(`http://localhost${url}`, {
        method: init?.method ?? "POST",
        headers: init?.headers,
        body: init?.body as string,
      });
      return url === "/api/agent/run" ? agentRunPost(req) : insightsPost(req);
    },
    async () => {
      const state = await executeRunAllFlow({
        source: "upload",
        files: [
          { name: "source_A.csv", size: encoder.encode(textA).length, text: textA },
          { name: "source_B.csv", size: encoder.encode(textB).length, text: textB },
        ],
        previousState: createInitialRunState("upload"),
        onStateChange: () => undefined,
      });

      assert.ok(state);
      assert.equal(state.status, "done");
      assert.deepEqual(calledUrls, ["/api/agent/run", "/api/insights"]);
      assert.equal(state.agent?.source, "upload");
      assert.equal(state.insights?.source, "upload");
    }
  );
});

test("4. executeRunAllFlow treats Gate 1/2 422 stop as valid stopped state and skips insights", async () => {
  const calledUrls: string[] = [];

  await withMockFetch(
    async (input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      calledUrls.push(url);
      const req = new Request(`http://localhost${url}`, {
        method: init?.method ?? "POST",
        headers: init?.headers,
        body: init?.body as string,
      });
      return agentRunPost(req);
    },
    async () => {
      const state = await executeRunAllFlow({
        source: "upload",
        files: [
          {
            name: "too_few.csv",
            size: 120,
            text: "record_id,record_date,branch_id,product_id,dealer_id,channel,quantity,unit_price,unit_cost,discount_rate,status,lead_days\nD1,2025-07-01,U001,P001,C00001,DIRECT,1,1000,500,0,COMPLETED,1\n",
          },
        ],
        previousState: createInitialRunState("upload"),
        onStateChange: () => undefined,
      });

      assert.ok(state);
      assert.deepEqual(calledUrls, ["/api/agent/run"]);
      assert.equal(state.status, "stopped");
      assert.equal(state.stepProgress.agent, "stopped");
      assert.equal(state.stepProgress.insights, "skipped");
      assert.ok(state.stopInfo);
      assert.equal(state.stopInfo.code, "GATE2_BLOCKED");
    }
  );
});

test("5. executeRunAllFlow preserves Agent result if step 2 (insights) fails", async () => {
  await withMockFetch(
    async (input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url === "/api/agent/run") {
        const req = new Request(`http://localhost${url}`, {
          method: init?.method ?? "POST",
          headers: init?.headers,
          body: init?.body as string,
        });
        return agentRunPost(req);
      }
      return new Response("<html>504 Gateway Time-out</html>", { status: 504 });
    },
    async () => {
      const state = await executeRunAllFlow({
        source: "builtin",
        files: [],
        previousState: createInitialRunState("builtin"),
        onStateChange: () => undefined,
      });

      assert.ok(state);
      assert.equal(state.status, "error");
      assert.equal(state.stepProgress.agent, "done");
      assert.equal(state.stepProgress.insights, "error");
      assert.ok(state.agent);
      assert.equal(state.insights, null);
      assert.equal(state.errorInfo?.step, "insights");
      assert.equal(state.errorInfo?.code, "GATEWAY_TIMEOUT");
    }
  );
});

test("6. runner utilities (buildInputKey, isCheckpointStopCode, formatBytesVi, formatIntVi) work accurately", () => {
  assert.equal(buildInputKey("builtin", []), "builtin");
  const k1 = buildInputKey("upload", [{ name: "a.csv", size: 5, text: "hello" }]);
  const k2 = buildInputKey("upload", [{ name: "a.csv", size: 5, text: "world" }]);
  assert.notEqual(k1, k2);

  assert.equal(isCheckpointStopCode("GATE1_FAILED"), true);
  assert.equal(isCheckpointStopCode("GATE2_BLOCKED"), true);
  assert.equal(isCheckpointStopCode("TIMEOUT"), false);
  assert.equal(isCheckpointStopCode("PAYLOAD_TOO_LARGE"), false);

  assert.equal(formatBytesVi(500), "500 byte");
  assert.equal(formatBytesVi(2048), "2,0 KB");
  assert.equal(formatIntVi(4200000), "4.200.000");
  assert.equal(formatIntVi(null), "Chưa có dữ liệu");
});
