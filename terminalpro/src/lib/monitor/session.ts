import { createMonitorClient, type PanelState } from "./client";
import type { MonitorContext } from "./contract";
import { MonitorError, monitorTransport } from "./transport";

// A comparison joins both input groups. Never split the members of a breadth
// calculation or infer that two opaque contract keys are independent.
function dependency(context: MonitorContext, id: string) {
  if (context.role === "macro") return context.scope === "curve" ? "curve" : id;
  if (context.role === "commodities" && id.startsWith("fred:")) return id;
  if (id.endsWith(":fund")) return "funds";
  if (id.endsWith(":index")) return "indices";
  return "universe";
}
export function groups(context: MonitorContext) {
  const { members, active, selected, comparison } = context;
  const pair = new Set(
    selected && comparison
      ? [dependency(context, selected), dependency(context, comparison)]
      : [],
  );
  const buckets = new Map<string, string[]>();
  for (const id of members) {
    const group = dependency(context, id);
    const name = pair.has(group) ? "pair" : group;
    const ids = buckets.get(name) ?? [];
    ids.push(id);
    buckets.set(name, ids);
  }
  return [...buckets.values()].map((ids) => {
    const includes = (id: string) => ids.includes(id);
    const focus = selected && includes(selected) ? selected : null;
    const peer = focus && comparison && includes(comparison) ? comparison : null;
    // The listener requires a selection for history and two distinct operands
    // for comparison. Unrelated groups still supply ordinary watchlist rows.
    const needsFocus = context.scope === "history" || context.scope === "comparison";
    const incomplete =
      !focus || (context.scope === "comparison" && (!peer || peer === focus));
    return {
      ...context,
      scope: needsFocus && incomplete ? ("monitor" as const) : context.scope,
      members: ids,
      active: active.filter(includes),
      selected: focus,
      comparison: peer,
    };
  });
}
export type GroupState = PanelState & {
  context: MonitorContext;
  retry: () => void;
};
type Client = ReturnType<typeof createMonitorClient>;
type Entry = { client: Client; state: PanelState; derived: boolean };
export function liveSession(
  copy: string,
  token: () => string | null | undefined,
  verify: (digest: string) => Promise<string>,
  update: () => void,
) {
  const owner = token();
  const transport = monitorTransport(token);
  const entries = new Map<string, Entry>();
  let interval: number | undefined;
  let paused = false;
  let floor: number | undefined;
  let discovery: AbortController | undefined;
  let denied = false;
  let generation = 0;
  // A grant refusal in either window retires earlier publications of that instrument.
  const deniedAt = new Map<string, number>();
  function recordDenials(state: PanelState) {
    if (state.status !== "ready" || !state.snapshot) return;
    for (const cap of state.snapshot.capabilities) {
      if (
        cap.dimension === "access" &&
        cap.status === "unavailable" &&
        ["authentication", "entitlement", "access_denied"].includes(cap.reason)
      )
        deniedAt.set(
          cap.instrument,
          Math.max(state.snapshot.generation, deniedAt.get(cap.instrument) ?? 0),
        );
    }
  }
  async function evaluate(...args: Parameters<typeof transport.evaluate>) {
    const result = await transport.evaluate(...args);
    try {
      await verify(result.guide_sha256);
    } catch {
      throw new MonitorError("method_mismatch");
    }
    return result;
  }
  function revoke() {
    denied = true;
    clear();
    update();
  }
  const guarded = (err: unknown) => {
    if (err instanceof MonitorError && err.message === "access_denied") revoke();
    throw err;
  };
  function configure(client: Client) {
    client.schedule(interval, floor);
    if (paused) client.pause();
  }
  function attach(key: string, context: MonitorContext, derived: boolean) {
    const client = createMonitorClient(
      (state) => {
        const entry = entries.get(key);
        if (!entry || entry.client !== client) return;
        if (state.error === "access_denied") return revoke();
        recordDenials(state);
        entry.state = state;
        update();
      },
      evaluate,
      token,
      () => ++generation,
    );
    entries.set(key, { client, state: client.state, derived });
    if (!derived) configure(client);
    void client.load(copy, context);
  }
  function reconcile(contexts: MonitorContext[], derived?: MonitorContext) {
    if (denied) return;
    const needed = new Map(contexts.map((c) => [JSON.stringify(c), c]));
    if (derived) needed.set(JSON.stringify(derived), derived);
    for (const [key, { client }] of entries)
      if (!needed.has(key)) {
        entries.delete(key);
        client.dispose();
      }
    for (const [key, context] of needed)
      if (!entries.has(key)) attach(key, context, context === derived);
  }
  function clear() {
    discovery?.abort();
    deniedAt.clear();
    for (const [key, { client }] of entries) {
      entries.delete(key);
      client.dispose();
    }
  }
  async function discover() {
    discovery?.abort();
    const work = new AbortController();
    discovery = work;
    let ms: number | undefined;
    try {
      ms = await transport.refreshFloor(work.signal);
    } catch (err) {
      if (
        !work.signal.aborted &&
        err instanceof MonitorError &&
        err.message === "access_denied"
      )
        return revoke();
    }
    if (work.signal.aborted) return;
    floor = ms;
    if (!floor) interval = undefined;
    else if (interval) interval = Math.max(interval, floor);
    for (const { client, derived } of entries.values()) if (!derived) configure(client);
    update();
  }
  function panels(contexts: MonitorContext[]): GroupState[] {
    const authorized = !!owner && owner === token() && !denied;
    return contexts.map((context) => {
      const entry = authorized ? entries.get(JSON.stringify(context)) : undefined;
      const retry = () => void entry?.client.refresh();
      const state: PanelState = entry?.state ?? {
        status: authorized ? "loading" : "failed",
        error: authorized ? undefined : "access_denied",
        paused: false,
        prior: false,
      };
      const snapshot = state.snapshot;
      if (
        snapshot?.capabilities.some(
          (c) =>
            c.dimension === "access" &&
            c.status === "available" &&
            (deniedAt.get(c.instrument) ?? -1) >= snapshot.generation,
        )
      )
        return {
          status: "failed" as const,
          error: "entitlement",
          paused: state.paused,
          prior: false,
          context,
          retry,
        };
      return { ...state, context, retry };
    });
  }
  function schedule(ms?: number) {
    interval = floor && ms ? Math.max(floor, ms) : undefined;
    paused = false;
    for (const { client, derived } of entries.values()) if (!derived) configure(client);
    update();
  }
  function toggle() {
    paused = !paused;
    for (const { client, derived } of entries.values()) {
      if (derived) continue;
      if (paused) client.pause();
      else void client.resume();
    }
    update();
  }
  return {
    panels,
    reconcile,
    discover,
    clear,
    schedule,
    toggle,
    get cadence() {
      return { floor, interval, paused, denied };
    },
    resolve: (...args: Parameters<typeof transport.resolve>) =>
      transport.resolve(...args).catch(guarded),
    export: (...args: Parameters<typeof transport.export>) =>
      transport.export(...args).catch(guarded),
  };
}
export type Session = ReturnType<typeof liveSession>;
