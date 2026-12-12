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
function create(floor: string, verify = async () => "verified") {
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
  const contexts = groups(req);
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
