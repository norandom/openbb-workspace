import { afterEach, expect, it, vi } from "vitest";
import { pin, requestDigest } from "~/lib/monitor/contract";
import { groups, liveSession } from "~/lib/monitor/session";
import { example, req } from "./example";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});
it("groups the stock cohort with the benchmark and preserves independent indices", () => {
  const members = ["A", "B", "fmp:X:F:USD:fund", "fmp:X:I:USD:index"];
  const panels = groups({ ...req, members, active: members, comparison: members[2] });
  expect(panels.map((p) => p.members)).toEqual([members.slice(0, 3), [members[3]]]);
  expect(panels[0].comparison).toBe(members[2]);
  expect(panels[1].comparison).toBeNull();
});
function create(floor: string, verify = async () => "verified", context = req) {
  const send = vi.fn(async (url: string, options: RequestInit) => {
    if (url.endsWith("capabilities"))
      return Response.json(
        {
          ...pin,
          operations: ["resolve", "evaluate", "export"],
          schemas_sha256:
            "eca26c8a32911e00961a2dcb41389bd66c6984f0a782fdb84b7334d01974133b",
        },
        { headers: { "X-QOpenBB-Refresh-Floor-Ms": floor } },
      );
    const r = JSON.parse(String(options.body));
    return Response.json({
      ...example(),
      generation: r.generation,
      request_digest: await requestDigest(r),
    });
  });
  vi.stubGlobal("fetch", send);
  const session = liveSession(
    "copy",
    () => "token",
    verify,
    () => {},
  );
  const contexts = groups(context);
  return { session, send, contexts, read: () => session.panels(contexts)[0] };
}
it("honors the authenticated deployment floor, pause, revalidation and disposal", async () => {
  vi.useFakeTimers();
  const { session, send, contexts, read } = create("120000");
  await session.discover();
  session.reconcile(contexts);
  await vi.waitFor(() => expect(read().status).toBe("ready"));
  expect(session.cadence.interval).toBeUndefined();
  session.schedule(60000);
  expect(session.cadence.interval).toBe(120000);
  session.toggle();
  await vi.advanceTimersByTimeAsync(180000);
  expect(send).toHaveBeenCalledTimes(2);
  session.toggle();
  expect(send).toHaveBeenCalledTimes(3);
  session.clear();
  await vi.advanceTimersByTimeAsync(180000);
  expect(send).toHaveBeenCalledTimes(3);
});
it("blocks publication on guide mismatch and scheduling on invalid budgets", async () => {
  const { session, contexts, read } = create("2147483648", async () => {
    throw new Error();
  });
  await session.discover();
  session.schedule(60000);
  expect(session.cadence.interval).toBeUndefined();
  session.reconcile(contexts);
  await vi.waitFor(() => expect(read().error).toBe("method_mismatch"));
  expect(read().snapshot).toBeUndefined();
  session.clear();
});
it("allocates a later generation when a context is replaced and restored", async () => {
  const { session, contexts, read } = create("60000");
  session.reconcile(contexts);
  await vi.waitFor(() => expect(read().status).toBe("ready"));
  const first = read().request!.generation;
  session.reconcile([]);
  session.reconcile(contexts);
  await vi.waitFor(() => expect(read().status).toBe("ready"));
  expect(read().request!.generation).toBeGreaterThan(first);
  session.clear();
});

it("keeps background groups on the watchlist when inspecting gas history", () => {
  const members = ["fred:DCOILWTICO", "fred:DHHNGSP", "fmp:X:GLD:USD:fund"];
  const panels = groups({
    ...req,
    role: "commodities",
    members,
    active: members,
    selected: members[1],
  });
  expect(panels.map((p) => p.scope)).toEqual(["monitor", "history", "monitor"]);
});

it("requests a comparison only for a group containing two distinct operands", () => {
  const members = ["A", "B", "fmp:X:I:USD:index"];
  const context = { ...req, members, active: members, scope: "comparison" as const };
  expect(groups({ ...context, comparison: "B" }).map((p) => p.scope)).toEqual([
    "comparison",
    "monitor",
  ]);
  for (const comparison of [null, "A"])
    expect(groups({ ...context, comparison }).every((p) => p.scope === "monitor")).toBe(
      true,
    );
});

it("keeps remount ordinary and transports due manual and scheduled refresh outside the financial body", async () => {
  vi.useFakeTimers();
  const { session, send, contexts, read } = create("2000");
  session.reconcile(contexts);
  await vi.waitFor(() => expect(read().status).toBe("ready"));
  await session.discover();
  read().retry();
  const evaluations = () => send.mock.calls.filter(([url]) => url.endsWith("evaluate"));
  expect(evaluations()).toHaveLength(1);
  await vi.advanceTimersByTimeAsync(2000);
  read().retry();
  await vi.waitFor(() => expect(read().status).toBe("ready"));
  session.schedule(1000);
  await vi.advanceTimersByTimeAsync(2000);
  await vi.waitFor(() => expect(read().status).toBe("ready"));
  session.schedule();
  session.reconcile([]);
  session.reconcile(contexts);
  await vi.waitFor(() => expect(read().status).toBe("ready"));
  const calls = evaluations().map(([, init]) => init);
  expect(
    calls.map((init) => new Headers(init.headers).get("X-QOpenBB-Refresh")),
  ).toEqual([null, "manual", "scheduled", null]);
  expect(calls.map(({ body }) => JSON.parse(String(body)))).toEqual(
    calls.map((_, i) => ({ ...contexts[0], generation: i + 1 })),
  );
  expect(read().lastSuccess).toBe(Date.parse(example().receipts[0].acquired));
  session.clear();
});

it.each([
  "revoked",
  "revised",
] as const)("retains dated Macro data through a timeout and withdraws it when access is %s", async (change) => {
  const { session, send, contexts, read } = create("", undefined, {
    ...req,
    role: "macro",
    scope: "monitor",
  });
  session.reconcile(contexts);
  await vi.waitFor(() => expect(read().status).toBe("ready"));
  const original = read().snapshot;
  const stamp = read().lastSuccess;
  function failed(outcome: "same" | "revoked" | "revised") {
    send.mockImplementationOnce(async (_url, init) => {
      const current = JSON.parse(String(init.body));
      const data = example();
      const authorized = outcome !== "revoked";
      const code = authorized ? "timeout" : "entitlement";
      return Response.json({
        ...data,
        generation: current.generation,
        request_digest: await requestDigest(current),
        observations: [],
        findings: [],
        receipts: [],
        failures: [
          { scope: "history", code, instruments: ["A"], retryable: authorized },
          {
            scope: "curve",
            code: "unsupported_feed",
            instruments: ["A"],
            retryable: false,
          },
          {
            scope: "calendar",
            code: "unsupported_feed",
            instruments: ["A"],
            retryable: false,
          },
        ],
        capabilities: authorized
          ? data.capabilities.flatMap((c) =>
              c.dimension === "access" && c.status === "available"
                ? [
                    {
                      ...c,
                      evidence_revision:
                        outcome === "revised" ? "f".repeat(64) : c.evidence_revision,
                    },
                  ]
                : [],
            )
          : [
              {
                instrument: "A",
                dimension: "access",
                status: "unavailable",
                reason: code,
              },
            ],
      });
    });
  }
  failed("same");
  read().retry();
  await vi.waitFor(() => expect(read().status).toBe("failed"));
  expect(read().prior).toBe(true);
  expect(read().snapshot).toBe(original);
  expect(read().lastSuccess).toBe(stamp);
  expect(read().refreshFailures?.[0].code).toBe("timeout");
  failed(change);
  read().retry();
  await vi.waitFor(() => expect(read().status).toBe("ready"));
  expect(read().prior).toBe(false);
  expect(read().snapshot?.observations).toEqual([]);
  expect(read().lastSuccess).toBeUndefined();
  session.clear();
});

it("supersedes a pending ordinary navigation read with an intentional manual refresh", async () => {
  const { session, send, contexts, read } = create("");
  const first = Promise.withResolvers<Response>();
  send.mockImplementationOnce(() => first.promise);
  session.reconcile(contexts);
  read().retry();
  await vi.waitFor(() => expect(read().status).toBe("ready"));
  expect(send.mock.calls[0][1].signal?.aborted).toBe(true);
  expect(new Headers(send.mock.calls[1][1].headers).get("X-QOpenBB-Refresh")).toBe(
    "manual",
  );
  first.resolve(Response.json({}));
  expect(read().request?.generation).toBe(2);
  session.clear();
});

it("stops a running schedule if renewed budget discovery is unavailable", async () => {
  vi.useFakeTimers();
  const { session, send, contexts, read } = create("2000");
  await session.discover();
  session.reconcile(contexts);
  await vi.waitFor(() => expect(read().status).toBe("ready"));
  session.schedule(2000);
  send.mockResolvedValueOnce(new Response(null, { status: 503 }));
  await session.discover();
  expect(session.cadence.interval).toBeUndefined();
  await vi.advanceTimersByTimeAsync(5000);
  expect(send.mock.calls.filter(([url]) => url.endsWith("evaluate"))).toHaveLength(1);
  session.clear();
});
