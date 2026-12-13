import {
  type Failure,
  type MonitorContext,
  type MonitorRequest,
  request,
  type Snapshot,
  validatedSnapshot,
} from "./contract";
import { MonitorError, monitorTransport, type RefreshIntent } from "./transport";

type Evaluate = (
  req: MonitorRequest,
  signal: AbortSignal,
  refresh?: RefreshIntent,
) => Promise<unknown>;
export type PanelState = {
  status: "idle" | "loading" | "updating" | "ready" | "failed";
  prior: boolean;
  snapshot?: Snapshot;
  request?: MonitorRequest;
  error?: string;
  refreshFailures?: Failure[];
  lastSuccess?: number;
  intervalMs?: number;
  paused: boolean;
};

function lastAcquired(snapshot: Snapshot) {
  return snapshot.receipts.reduce<number | undefined>(
    (latest, receipt) =>
      Math.max(latest ?? Number.NEGATIVE_INFINITY, Date.parse(receipt.acquired)),
    undefined,
  );
}

function authorizedPrior(previous: Snapshot, refreshed: Snapshot) {
  // Retain a whole publication only when the new response confirms every displayed instrument.
  const access = refreshed.capabilities.filter((c) => c.dimension === "access");
  const previousAccess = new Map(
    previous.capabilities.flatMap((c) =>
      c.dimension === "access" && c.status === "available"
        ? [[c.instrument, c.evidence_revision] as const]
        : [],
    ),
  );
  const transient = new Set(["missing_data", "throttling", "timeout", "upstream"]);
  const historyFailures = refreshed.failures.filter((f) => f.scope === "history");
  return (
    previous.observations.length > 0 &&
    !refreshed.observations.length &&
    historyFailures.length > 0 &&
    historyFailures.every((f) => f.retryable && transient.has(f.code)) &&
    access.every(
      (c) =>
        c.status === "available" &&
        c.operations.includes("evaluate") &&
        c.evidence_revision === previousAccess.get(c.instrument),
    )
  );
}

export function authenticatedMonitor(
  onChange: (state: PanelState) => void,
  getToken: () => string | null | undefined,
) {
  const transport = monitorTransport(getToken);
  return createMonitorClient(onChange, transport.evaluate, getToken);
}

// Each panel owns an independent request and revision. Never merge rows across evaluations.
export function createMonitorClient(
  onChange: (state: PanelState) => void,
  evaluate: Evaluate,
  session?: () => string | null | undefined,
  allocate?: () => number,
) {
  let state: PanelState = { status: "idle", prior: false, paused: false };
  let generation = 0;
  let owner = session?.();
  let lastStarted = Number.NEGATIVE_INFINITY;
  let floor = 0;
  let current: { copy: string; context: MonitorContext; identity: string } | undefined;
  let work:
    | { controller: AbortController; promise: Promise<void>; refresh?: RefreshIntent }
    | undefined;
  let timer: ReturnType<typeof setInterval> | undefined;
  function publish(next: PanelState) {
    state = next;
    onChange(state);
  }
  function cancel() {
    work?.controller.abort();
    work = undefined;
    generation++;
  }
  function changedSession() {
    if (!session || owner === session()) return false;
    owner = session();
    clear();
    return true;
  }
  function clear() {
    cancel();
    current = undefined;
    lastStarted = Number.NEGATIVE_INFINITY;
    floor = 0;
    clearInterval(timer);
    publish({ status: "idle", prior: false, paused: false });
  }
  async function run(
    req: MonitorRequest,
    controller: AbortController,
    refresh?: RefreshIntent,
  ) {
    try {
      const raw = await evaluate(req, controller.signal, refresh);
      if (controller.signal.aborted) return;
      const snapshot = await validatedSnapshot(req, raw);
      if (
        controller.signal.aborted ||
        generation !== req.generation ||
        changedSession()
      )
        return;
      work = undefined;
      if (refresh && state.snapshot && authorizedPrior(state.snapshot, snapshot)) {
        publish({
          ...state,
          status: "failed",
          prior: true,
          refreshFailures: snapshot.failures,
        });
        return;
      }
      publish({
        ...state,
        status: "ready",
        snapshot,
        request: req,
        prior: false,
        lastSuccess: lastAcquired(snapshot),
      });
    } catch (error) {
      if (
        controller.signal.aborted ||
        generation !== req.generation ||
        changedSession()
      )
        return;
      work = undefined;
      const code =
        error instanceof MonitorError
          ? error.message
          : error instanceof TypeError
            ? "service_unavailable"
            : "invalid_response";
      publish({
        ...state,
        status: "failed",
        snapshot: undefined,
        prior: false,
        error: code,
      });
    }
  }
  function start(refresh?: RefreshIntent) {
    if (!current) return Promise.resolve();
    if (work) return work.promise;
    lastStarted = Date.now();
    generation = allocate?.() ?? generation + 1;
    const req = { ...current.context, generation };
    const controller = new AbortController();
    const done = Promise.withResolvers<void>();
    work = { controller, promise: done.promise, refresh };
    const snapshot = refresh ? state.snapshot : undefined;
    publish({
      status: snapshot ? "updating" : "loading",
      prior: !!snapshot,
      snapshot,
      request: snapshot ? state.request : req,
      lastSuccess: refresh ? state.lastSuccess : undefined,
      paused: state.paused,
      intervalMs: state.intervalMs,
    });
    if (!controller.signal.aborted) done.resolve(run(req, controller, refresh));
    else done.resolve();
    return done.promise;
  }
  function refresh(intent: RefreshIntent = "manual") {
    if (changedSession()) return Promise.resolve();
    if (work?.refresh) return work.promise;
    if (Date.now() - lastStarted < floor) return Promise.resolve();
    if (
      (state.refreshFailures ?? state.snapshot?.failures)?.some(
        (f) => f.retry_at && Date.parse(f.retry_at) > Date.now(),
      )
    )
      return Promise.resolve();
    if (work) cancel();
    return start(intent);
  }
  function load(copy: string, context: MonitorContext) {
    changedSession();
    const parsed = request.safeParse({ ...context, generation: 0 });
    if (!copy || !parsed.success) {
      clear();
      publish({ ...state, status: "failed", error: "invalid_request" });
      return Promise.resolve();
    }
    const identity = JSON.stringify(parsed.data);
    if (current?.copy === copy && current.identity === identity)
      return work?.promise ?? Promise.resolve();
    work?.controller.abort();
    work = undefined;
    current = { copy, context: parsed.data, identity };
    return start();
  }
  function retry(failure: Failure) {
    return failure.retryable &&
      (state.refreshFailures ?? state.snapshot?.failures)?.includes(failure)
      ? refresh()
      : Promise.resolve();
  }
  function tick() {
    if (!document.hidden && !work) void refresh("scheduled");
  }
  function schedule(requestedMs?: number, budgetFloorMs?: number) {
    if (changedSession()) return;
    clearInterval(timer);
    const valid = (ms: number | undefined): ms is number =>
      ms !== undefined && Number.isSafeInteger(ms) && ms > 0 && ms <= 2147483647;
    floor = valid(budgetFloorMs) ? budgetFloorMs : 0;
    const intervalMs =
      floor && valid(requestedMs) ? Math.max(floor, requestedMs) : undefined;
    if (intervalMs) timer = setInterval(tick, intervalMs);
    publish({ ...state, intervalMs, paused: false });
  }
  function pause() {
    if (changedSession()) return;
    clearInterval(timer);
    publish({ ...state, paused: !!state.intervalMs });
  }
  function resume() {
    if (changedSession()) return Promise.resolve();
    if (!state.paused || !state.intervalMs) return Promise.resolve();
    schedule(state.intervalMs, floor);
    return document.hidden ? Promise.resolve() : refresh("scheduled");
  }
  return {
    get state() {
      changedSession();
      return state;
    },
    load,
    refresh,
    retry,
    schedule,
    pause,
    resume,
    dispose: clear,
  };
}
