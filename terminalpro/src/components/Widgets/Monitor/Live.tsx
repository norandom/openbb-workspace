import { useLayoutEffect, useMemo, useReducer, useState } from "react";
import { contextFromSaved, type MonitorRequest } from "~/lib/monitor/contract";
import { type GroupState, groups, liveSession } from "~/lib/monitor/session";
import { useAuthStore } from "~/lib/state/auth";
import { ChartRange, useChartCoverage, useChartWindow } from "./ChartRange";
import { commoditiesView } from "./Commodities";
import { type Display, project, type Scale } from "./display";
import { equitiesView } from "./Equities";
import { verifiedGuide } from "./guide";
import { useSharedRowEntry } from "./historyEntries";
import { useHistory } from "./History";
import type { Navigation } from "./Host";
import { useInspector } from "./Inspector";
import { useOpenIssuer } from "./IssuerBoundary";
import { issues, useLiveControls } from "./LiveControls";
import { macroView } from "./Macro";
import { MonitorReporting } from "./ReportingAccess";
import { unitOf } from "./recompute";
import { SourceTable } from "./Tables";
import type { ViewInput } from "./view";

const getToken = () => useAuthStore.getState().user?.token;
function useSession({ copy, slot }: Navigation) {
  const user = useAuthStore((s) => s.user);
  const [, update] = useReducer((n) => n + 1, 0);
  const owner = user?.uuid;
  const token = user?.token;
  const session = useMemo(
    () =>
      liveSession(
        copy,
        () =>
          getToken() === token && useAuthStore.getState().user?.uuid === owner
            ? token
            : null,
        verifiedGuide,
        update,
      ),
    [copy, token, owner],
  );
  const context = contextFromSaved(slot.state, slot.active.role);
  const contexts = groups(context);
  useLayoutEffect(() => {
    void session.discover();
    return session.clear;
  }, [session]);
  const panels = session.panels(contexts);
  const range = useChartWindow(context, session);
  const primary = panels.find(
    (p) => p.context.selected && p.context.selected === context.selected,
  );
  // A refresh changes the acquisition generation for this instrument across every range.
  // Wait for that publication before evaluating the chart against the new evidence.
  const waiting =
    primary?.status === "loading" || primary?.status === "updating" || primary?.prior;
  const revoked = primary?.snapshot?.failures.some(
    (f) =>
      ["authentication", "entitlement"].includes(f.code) &&
      f.instruments.some((id) => range.chart?.members.includes(id)),
  );
  const derived = !waiting && !revoked ? range.chart : undefined;
  useLayoutEffect(
    () => session.reconcile(contexts, derived),
    [session, contexts, derived],
  );
  const chartPanel = derived ? session.panels([derived])[0] : undefined;
  return { session, context, panels, range, primary, chartPanel };
}
const empty = { levels: [], results: [], blocked: [] };
type Publication = Pick<ViewInput, "projection" | "snapshot" | "request">;
const cache = new WeakMap<GroupState["snapshot"] & object, Publication>();
function checked(p: GroupState, scale: Scale) {
  const { snapshot, request } = p;
  if (!snapshot || !request || (p.status !== "ready" && !p.prior)) return;
  let result = cache.get(snapshot);
  if (!result || result.projection.levels[0]?.scale !== scale) {
    result = { request, snapshot, projection: project(snapshot, scale, request) };
    cache.set(snapshot, result);
  }
  return result;
}
function useSelection(
  focus: Publication | undefined,
  publications: Publication[],
  request: MonitorRequest,
  identity: string,
  current: boolean,
) {
  const [chosen, set] = useState<{
    display: Display;
    identity: string;
    context?: boolean;
  }>();
  const history = useHistory(
    focus?.projection ?? empty,
    focus?.request ?? request,
    focus?.snapshot.revision ?? "",
    focus?.snapshot.calendars,
    (d) => set({ display: d, identity }),
    chosen?.identity === identity && !chosen.context ? chosen.display : undefined,
    current,
  );
  const last = history.inspected;
  const move = focus?.projection.results.find(
    ({ mark, sources }) =>
      mark.scope === "history" &&
      mark.instrument === request.selected &&
      mark.measure.startsWith(`${request.horizon}.`) &&
      sources.at(-1)?.key === last?.sources.at(-1)?.key,
  );
  const pick = chosen?.identity === identity ? chosen.display : undefined;
  const owner =
    pick &&
    publications.find((p) =>
      (pick.finding ? p.projection.results : p.projection.levels).includes(pick),
    );
  const inspect = (display: Display) => set({ display, identity, context: true });
  return {
    history,
    source:
      owner && chosen?.context ? (
        <>
          <button type="button" onClick={() => set(undefined)}>
            Back to history
          </button>
          <SourceTable
            sources={chosen.display.sources.map((o) => ({
              date: o.observed,
              value: o.amount,
              unit: unitOf(o),
              field: `${o.candidate.identifier} · ${o.field}`,
            }))}
          />
        </>
      ) : (
        history.source
      ),
    inspected: owner ? pick : last?.finding ? last : (move ?? last),
    owner: owner || focus,
    focus,
    inspect,
    reset: () => set(undefined),
  };
}
function pending(panel: GroupState, id: string) {
  const name = issues(panel, id) ?? "Unavailable";
  return {
    id,
    name,
    group: "",
    last: "—",
    unit: "—",
    previous: "—",
    window: "—",
    date: "—",
  };
}
function roleView(navigation: Navigation, inputs: ViewInput[]) {
  const { view, role } = navigation.slot.active;
  const focus = inputs.find((i) => i.request.selected === view.selected);
  const active = focus ?? inputs[0];
  const market =
    active &&
    (role === "macro"
      ? macroView(active, inputs)
      : role === "equities"
        ? equitiesView({ ...active, benchmarks: view.members }, undefined, inputs)
        : commoditiesView(active, inputs));
  if (market && !focus) {
    market.heading = null;
    market.detail = null;
  }
  return market;
}
function compose(navigation: Navigation, inputs: ViewInput[], panels: GroupState[]) {
  const { view } = navigation.slot.active;
  const market = roleView(navigation, inputs);
  const all = market?.rows ?? [];
  const rows = view.active.map((id) => {
    const panel = panels.find((p) => p.context.members.includes(id))!;
    const row = all.find((r) => r.id === id);
    if (!row) return pending(panel, id);
    const reason = issues(panel, id);
    return reason && row.last === "—" ? { ...row, name: reason } : row;
  });
  const eligible = rows.filter(
    (row) =>
      row.last !== "—" &&
      !inputs.some((i) =>
        i.snapshot.capabilities.some(
          (c) =>
            c.instrument === row.id &&
            c.dimension === "timing" &&
            c.status === "unavailable" &&
            /\bstale\b/.test(c.reason),
        ),
      ),
  ).length;
  return { eligible, rows, market: market && { ...market, rows } };
}

export function useLive(navigation: Navigation) {
  const { session, context, panels, range, primary, chartPanel } =
    useSession(navigation);
  const { change, select, slot } = navigation;
  const scale = slot.active.view.scale;
  const publications = panels.flatMap((panel) => checked(panel, scale) ?? []);
  const chart = chartPanel && checked(chartPanel, scale);
  const contextForHistory = range.chart ?? context;
  const historyPublication = range.chart
    ? chart
    : publications.find(
        (p) => p.request.selected && p.request.selected === context.selected,
      );
  const selection = useSelection(
    historyPublication,
    chart ? [...publications, chart] : publications,
    { ...contextForHistory, generation: 0 },
    JSON.stringify([contextForHistory, scale]),
    (chartPanel ?? primary)?.status === "ready",
  );
  const { focus, history, owner, inspected, inspect } = selection;
  const sharedSource = publications.find(
    (p) => p.request.selected === context.selected,
  );
  const sharedRow = useSharedRowEntry(
    sharedSource?.projection ?? empty,
    sharedSource?.request ?? selection.focus?.request ?? { ...context, generation: 0 },
    sharedSource?.snapshot.revision ?? "",
    !!range.chart && primary?.status === "ready",
  );
  const openIssuer = useOpenIssuer(focus?.request, focus?.snapshot);
  const input = (p: Publication) => ({
    ...p,
    change,
    select,
    openIssuer,
    inspect,
    inspected,
  });
  const shared = compose(navigation, publications.map(input), panels);
  const chartMarket = chart && roleView(navigation, [input(chart)]);
  const base = shared.market ?? chartMarket;
  const market =
    range.chart && base
      ? {
          ...base,
          heading: chartMarket?.heading,
          detail: chartMarket?.detail,
          context: shared.market?.context ?? (
            <p>No checked watchlist context available.</p>
          ),
        }
      : shared.market;
  const { rows, eligible } = shared;
  const state = chartPanel ?? primary;
  const details = useChartCoverage(history.points, state, focus?.projection);
  if (range.chart && !chartPanel && primary?.prior && primary.status === "failed") {
    details.summary = "Chart unavailable after refresh";
    details.limit = `${details.summary} · ${details.limit ?? "Retry the watchlist"}`;
  }
  const rangeControls = context.selected && (
    <ChartRange
      axis="date"
      shared={context.window}
      window={range.window}
      {...details}
      onChange={range.change}
      onApplyAll={(window) => change({ window })}
    />
  );
  const controls = useLiveControls({ navigation, session, panels, eligible });
  const inspector = useInspector(
    inspected,
    owner?.snapshot,
    owner?.request,
    session.export,
    slot.active.view.filters,
    [...panels, chartPanel].some(
      (p) => p?.snapshot === owner?.snapshot && p?.status === "ready",
    ),
  );
  return {
    navigation: {
      ...navigation,
      select: (id: string) => {
        selection.reset();
        select(id);
      },
    },
    market: market && { ...market, rows },
    rows,
    reporting: (
      <MonitorReporting
        copy={navigation.copy}
        role={context.role}
        instrument={context.selected ?? ""}
        window={range.window}
        snapshot={primary?.status === "ready" ? primary.snapshot : undefined}
        resolve={session.resolve}
      />
    ),
    chartWindow: range.window,
    evidenceWindow: owner?.request.window ?? range.window,
    rangeControls,
    history: (
      <>
        {range.chart && (
          <p className="monitor-range-note">
            Chart {range.window.start} – {range.window.end}
            {details.summary || !chart ? " · " : ""}
            {details.summary ?? (chart ? "" : "Checking…")}
          </p>
        )}
        {history.history}
      </>
    ),
    rowExplore: range.chart ? sharedRow : history.rowExplore,
    source: selection.source,
    ...controls,
    ...inspector,
  };
}
