import { useLayoutEffect, useMemo, useReducer, useState } from "react";
import { contextFromSaved, type MonitorRequest } from "~/lib/monitor/contract";
import { type GroupState, groups, liveSession } from "~/lib/monitor/session";
import { useAuthStore } from "~/lib/state/auth";
import { commoditiesView } from "./Commodities";
import { type Display, project, type Scale } from "./display";
import { equitiesView } from "./Equities";
import { verifiedGuide } from "./guide";
import { useHistory } from "./History";
import type { Navigation } from "./Host";
import { useInspector } from "./Inspector";
import { useOpenIssuer } from "./IssuerBoundary";
import { issues, useLiveControls } from "./LiveControls";
import { macroView } from "./Macro";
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
  useLayoutEffect(() => session.reconcile(contexts), [session, contexts]);
  return { session, context, panels: session.panels(contexts) };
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
  publications: Publication[],
  request: MonitorRequest,
  identity: string,
) {
  const [chosen, set] = useState<{
    display: Display;
    identity: string;
    context?: boolean;
  }>();
  const focus = publications.find(
    (p) => p.request.selected && p.request.selected === request.selected,
  );
  const history = useHistory(
    focus?.projection ?? empty,
    focus?.request ?? request,
    focus?.snapshot.revision ?? "",
    focus?.snapshot.calendars,
    (d) => set({ display: d, identity }),
    chosen?.identity === identity && !chosen.context ? chosen.display : undefined,
    true,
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
    inspected: owner ? pick : (move ?? last),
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
function compose(navigation: Navigation, inputs: ViewInput[], panels: GroupState[]) {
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
  if (market && !focus) {
    market.heading = null;
    market.detail = null;
  }
  return { eligible, rows, market: market && { ...market, rows } };
}

export function useLive(navigation: Navigation) {
  const { session, context, panels } = useSession(navigation);
  const { change, select, slot } = navigation;
  const scale = slot.active.view.scale;
  const publications = panels.flatMap((panel) => checked(panel, scale) ?? []);
  const selection = useSelection(
    publications,
    { ...context, generation: 0 },
    JSON.stringify([context, scale]),
  );
  const { focus, history, owner, inspected, inspect } = selection;
  const openIssuer = useOpenIssuer(focus?.request, focus?.snapshot);
  const inputs = publications.map((p) => ({
    ...p,
    change,
    select,
    openIssuer,
    inspect,
    inspected,
  }));
  const { market, rows, eligible } = compose(navigation, inputs, panels);
  const controls = useLiveControls({ navigation, session, panels, eligible });
  const inspector = useInspector(
    inspected,
    owner?.snapshot,
    owner?.request,
    session.export,
  );
  return {
    navigation: {
      ...navigation,
      select: (id: string) => {
        selection.reset();
        select(id);
      },
    },
    market,
    rows,
    history: history.history,
    rowExplore: history.rowExplore,
    source: selection.source,
    ...controls,
    ...inspector,
  };
}
