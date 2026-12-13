import { afterEach, expect, it, vi } from "vitest";
import { createMonitorClient } from "../../../src/lib/monitor/client";
import {
  contextFromSaved,
  type MonitorRequest,
  pin,
  requestDigest,
} from "../../../src/lib/monitor/contract";
import { savedMonitor } from "../../../src/lib/monitor/saved";

const context = {
  ...pin,
  role: "macro",
  members: ["A", "B"],
  active: ["A"],
  selected: "A",
  comparison: null,
  horizon: "previous",
  currency_mode: "same_currency",
  scope: "monitor",
  method_version: "v1",
  window: {
    start: "2025-01-01",
    end: "2025-06-30",
    cutoff: "2025-06-30T14:00:00+00:00",
    zone: "UTC",
  },
} satisfies Omit<MonitorRequest, "generation">;
async function response(req: MonitorRequest) {
  return {
    ...pin,
    generation: req.generation,
    request_digest: await requestDigest(req),
    revision: "b".repeat(64),
    evaluation_id: "e",
    method_version: "v1",
    capabilities: req.members.map((instrument) => ({
      instrument,
      status: "available",
      dimension: "access",
      operations: ["evaluate"],
      evidence_revision: "v",
    })),
    observations: [],
    receipts: [
      {
        key: "r",
        provider: "fred",
        operation: "history",
        acquired: new Date().toISOString(),
        content_sha256: "b".repeat(64),
      },
    ],
    calendars: [],
    cohorts: [],
    findings: [],
    failures: [],
  };
}
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});
it("matches server date serialization, including the UTC suffix", async () => {
  expect(await requestDigest({ ...context, generation: 5 })).toBe(
    "f4e8e674ce4ec815cd369498d6aa5291ea37745458cdf5b7e25996fd24caeea4",
  );
});
it("aborts old copies and clears before switching, including back navigation", async () => {
  const pending = Promise.withResolvers<void>();
  const evaluate = vi.fn(async (req: MonitorRequest, _signal: AbortSignal) =>
    response(req),
  );
  const client = createMonitorClient(() => {}, evaluate);
  await client.load("copy", context);
  evaluate.mockImplementationOnce(async (req) => {
    await pending.promise;
    return response(req);
  });
  const stale = client.load("other", context);
  expect(client.state.snapshot).toBeUndefined();
  await client.load("copy", context);
  expect(evaluate.mock.calls[1][1].aborted).toBe(true);
  pending.resolve();
  await stale;
  expect(client.state.snapshot?.generation).toBe(3);
  const changed = client.load("copy", { ...context, selected: "B" });
  expect(client.state.snapshot).toBeUndefined();
  await changed;
  client.dispose();
  expect(client.state.snapshot).toBeUndefined();
});
it("schedules only on opt-in and keeps original prior timestamps through skipped ticks", async () => {
  vi.useFakeTimers();
  vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  const pending = Promise.withResolvers<void>();
  const evaluate = vi.fn(response);
  const client = createMonitorClient(() => {}, evaluate);
  await client.load("copy", context);
  const then = Date.now();
  await vi.advanceTimersByTimeAsync(5000);
  expect(evaluate).toHaveBeenCalledTimes(1);
  evaluate.mockImplementationOnce(async (req) => {
    await pending.promise;
    return response(req);
  });
  client.schedule(1000, 2000);
  expect(client.state.intervalMs).toBe(2000);
  await vi.advanceTimersByTimeAsync(6000);
  expect(client.state).toMatchObject({
    status: "updating",
    prior: true,
    lastSuccess: then,
  });
  const joined = client.refresh();
  expect(evaluate).toHaveBeenCalledTimes(2);
  pending.resolve();
  await joined;
  expect(client.state.lastSuccess).toBe(Date.now());
  client.pause();
  await vi.advanceTimersByTimeAsync(5000);
  expect(evaluate).toHaveBeenCalledTimes(2);
  await client.resume();
  expect(evaluate).toHaveBeenCalledTimes(3);
  client.dispose();
});
it("rejects malformed, mismatched and stale envelopes", async () => {
  for (const patch of [
    { request_digest: "0".repeat(64) },
    { generation: 4 },
    { unexpected: true },
    { observations: [{}] },
    { guide_sha256: "0".repeat(64) },
  ]) {
    const client = createMonitorClient(
      () => {},
      async (req) => ({ ...(await response(req)), ...patch }),
    );
    await client.load("copy", context);
    expect(client.state.status).toBe("failed");
    expect(client.state.snapshot).toBeUndefined();
  }
});
it("keeps successful groups and respects scoped cooldown", async () => {
  vi.useFakeTimers();
  const evaluate = vi.fn(response);
  const issue = {
    scope: "history",
    code: "rate_limited",
    retryable: true,
    instruments: ["B"],
    retry_at: new Date(Date.now() + 5000).toISOString(),
  } as const;
  const client = createMonitorClient(
    () => {},
    async (req) => {
      const data = await evaluate(req);
      return req.generation === 1 ? { ...data, failures: [issue] } : data;
    },
  );
  await client.load("copy", context);
  expect(client.state.snapshot?.capabilities).toHaveLength(2);
  const failure = client.state.snapshot!.failures[0];
  await client.retry(failure);
  expect(evaluate).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(5000);
  await client.retry(failure);
  expect(client.state.snapshot?.failures).toEqual([]);
  expect(evaluate).toHaveBeenCalledTimes(2);
});

it.each([
  ["14:00:00.123Z", "ed4f3ba9a683386adee23a927271fadacf318d0c97680b632befa67fa95a90aa"],
  ["14:00:00.000Z", "f4e8e674ce4ec815cd369498d6aa5291ea37745458cdf5b7e25996fd24caeea4"],
  [
    "16:00:00.123+02:00",
    "44c79e4b5da65869674313419a722da99f59579d492b84661db182f682646bd0",
  ],
])("matches Pydantic digest for %s", async (time, expected) => {
  expect(
    await requestDigest({
      ...context,
      generation: 1,
      window: { ...context.window, cutoff: `2025-06-30T${time}` },
    }),
  ).toBe(expected);
});
it("skips hidden ticks, unknown budgets and overlapping resume within budget", async () => {
  vi.useFakeTimers();
  const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true);
  const evaluate = vi.fn(response);
  const client = createMonitorClient(() => {}, evaluate);
  await client.load("copy", context);
  client.schedule(1000);
  expect(client.state.intervalMs).toBeUndefined();
  client.schedule(1000, 1000);
  client.pause();
  hidden.mockReturnValue(false);
  await client.resume();
  expect(evaluate).toHaveBeenCalledTimes(1);
  hidden.mockReturnValue(true);
  await vi.advanceTimersByTimeAsync(5000);
  expect(evaluate).toHaveBeenCalledTimes(1);
  client.dispose();
});
it("withdraws prior data on session loss and ignores a late completion", async () => {
  let user: string | null = "alice";
  const pending = Promise.withResolvers<void>();
  const evaluate = vi.fn(response);
  const client = createMonitorClient(
    () => {},
    evaluate,
    () => user,
  );
  await client.load("copy", context);
  evaluate.mockImplementationOnce(async (req) => {
    await pending.promise;
    return response(req);
  });
  const stale = client.refresh();
  expect(client.state.prior).toBe(true);
  user = null;
  expect(client.state.snapshot).toBeUndefined();
  pending.resolve();
  await stale;
  expect(client.state.status).toBe("idle");
});

it("projects the shared cutoff onto each tab without acquiring filtered members or mutating saved order", () => {
  const view = {
    members: ["A", "B", "C", "D"],
    active: ["B"],
    selected: "A",
    comparison: "C",
    horizon: "window",
    currency_mode: "same_currency",
    filters: [],
    scale: "native",
    context: "monitor",
    scroll_anchor: "D",
    last_focus: null,
    desktop: { left_percent: 62, upper_percent: 62 },
  } as const;
  const saved = {
    schema_version: "monitor-v1",
    active_role: "macro",
    version: 1,
    window: context.window,
    views: [
      { role: "macro", tab_id: "m", widget_id: "mw", view },
      { role: "equities", tab_id: "e", widget_id: "ew", view },
      { role: "commodities", tab_id: "c", widget_id: "cw", view },
    ],
  } as const;
  const copy = savedMonitor.parse(saved);
  for (const role of ["equities", "macro", "commodities"] as const) {
    const result = contextFromSaved(copy, role);
    expect(result).toMatchObject({
      role,
      window: context.window,
      members: ["A", "B", "C"],
      active: ["B"],
      selected: "A",
      comparison: "C",
    });
  }
  expect(copy.views[0].view.members).toEqual(["A", "B", "C", "D"]);
});

for (const next of [null, "bob"]) {
  it.each([
    "schedule",
    "pause",
    "resume",
  ] as const)(`clears the callback before %s when alice changes to ${next}`, async (action) => {
    vi.useFakeTimers();
    let user: string | null = "alice";
    const changed = vi.fn();
    const pending = Promise.withResolvers<void>();
    const evaluate = vi.fn(async (req: MonitorRequest, _signal: AbortSignal) =>
      response(req),
    );
    const client = createMonitorClient(changed, evaluate, () => user);
    await client.load("copy", context);
    evaluate.mockImplementationOnce(async (req) => {
      await pending.promise;
      return response(req);
    });
    const stale = client.refresh();
    client.schedule(1000, 1000);
    if (action === "resume") client.pause();
    changed.mockClear();
    user = next;
    if (action === "schedule") client.schedule(2000, 1000);
    else await client[action]();
    expect(changed.mock.calls).toEqual([
      [{ status: "idle", prior: false, paused: false }],
    ]);
    expect(evaluate.mock.calls[1][1].aborted).toBe(true);
    pending.resolve();
    await stale;
    await vi.advanceTimersByTimeAsync(5000);
    expect(evaluate).toHaveBeenCalledTimes(2);
    expect(changed).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });
}
