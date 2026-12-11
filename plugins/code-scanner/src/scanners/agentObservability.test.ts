import { test } from "node:test";
import assert from "node:assert/strict";
import type { PluginContext } from "@paperclipai/plugin-sdk";
import { runAgentObservability } from "./agentObservability.js";

const HOUR = 60 * 60 * 1000;

function ctxWith(agents: Array<Record<string, unknown>>): PluginContext {
  return {
    companies: { list: async () => [{ id: "c1", name: "Example Co" }] },
    agents: { list: async () => agents },
    logger: { warn: () => {}, info: () => {}, error: () => {}, debug: () => {} },
  } as unknown as PluginContext;
}

const longAgo = new Date(Date.now() - 72 * HOUR).toISOString();

test("an agent in the middle of a run is not flagged as stale", async () => {
  const findings = await runAgentObservability(
    ctxWith([{ id: "a1", name: "Busy", status: "running", lastHeartbeatAt: longAgo }]),
    { staleHoursThreshold: 24, includeIdleStatuses: false },
  );
  assert.deepEqual(findings, []);
});

test("an idle agent with an old heartbeat is flagged when idle statuses are included", async () => {
  const findings = await runAgentObservability(
    ctxWith([{ id: "a1", name: "Quiet", status: "idle", lastHeartbeatAt: longAgo }]),
    { staleHoursThreshold: 24, includeIdleStatuses: true },
  );
  assert.equal(findings.length, 1);
  assert.equal(findings[0].kind, "stale-heartbeat");
});

test("paused and error agents are still reported", async () => {
  const findings = await runAgentObservability(
    ctxWith([
      { id: "a1", name: "P", status: "paused", pauseReason: "manual", lastHeartbeatAt: longAgo },
      { id: "a2", name: "E", status: "error", lastHeartbeatAt: longAgo },
    ]),
    { staleHoursThreshold: 24, includeIdleStatuses: false },
  );
  assert.deepEqual(
    findings.map((f) => f.kind),
    ["paused", "error-status"],
  );
});
