import isEqual from "lodash.isequal";
import { Fragment, type ReactNode } from "react";

import type { ExploreFrame } from "~/components/General/Table/Chart/ExploreEntry";
import type { RecipeSource } from "~/lib/exploration/recipe";
import type { ResearchAccess } from "~/lib/exploration/research";
import {
  createSelection,
  type SourceRow as EvidenceRow,
} from "~/lib/exploration/selection";
import { type MonitorRequest, pin } from "~/lib/monitor/contract";
import { exactListing } from "~/lib/monitor/intent";
import { monitorTransport } from "~/lib/monitor/transport";
import { project } from "./display";
import { verifiedGuide } from "./guide";
import {
  historyPoints,
  instrumentLabel,
  type Point,
  type Projection,
} from "./historyOptions";
import { monitorPlotExport } from "./plotExport";
import type { Observation } from "./recompute";

function sourceRow(o: Observation, revision: string): EvidenceRow | undefined {
  const { provider, key, kind } = o.candidate;
  if (provider !== "fred" && !(provider === "fmp" && kind === "listing")) return;
  return {
    ref: {
      source: provider,
      institution: o.institution,
      frequency: o.cadence,
      dataset: o.operation,
      instrument: key,
      field: o.field,
      period: o.observed,
      basis: o.basis,
      unit: o.unit,
      currency: typeof o.currency === "string" ? o.currency : null,
      scale: o.scale,
      revision,
      rowId: o.key,
    },
    amount: o.amount,
    sourceLink: `#monitor-evidence/${encodeURIComponent(revision)}/${encodeURIComponent(o.key)}`,
  };
}

export function monitorOpening(
  projection: Projection,
  current: Point,
  request: MonitorRequest,
  revision: string,
) {
  const { selected, comparison, window } = request;
  if (!selected || current.display.mark.revision !== revision) return;
  const rows: EvidenceRow[] = [];
  const originals = new Map<string, Observation>();
  for (const { mark, sources } of projection.levels) {
    if (mark.instrument !== selected && mark.instrument !== comparison) continue;
    const day = mark.observed.slice(0, 10);
    if (day < window.start || day > window.end) continue;
    const [o] = sources;
    if (mark.revision !== revision || originals.has(o.key)) return;
    const row = sourceRow(o, revision);
    if (!row) return;
    originals.set(o.key, o);
    rows.push(row);
  }
  const { display, id: markId } = current;
  if (display.sources.some((o) => !isEqual(o, originals.get(o.key)))) return;
  const ids = new Set(display.sources.map((o) => o.key));
  const index = new Map(rows.map((r) => [r.ref.rowId, r]));
  const inputs = [...ids].map((id) => index.get(id)!);
  const [first, ...rest] = inputs;
  if (!first) return;
  const finding = display.finding;
  const method = finding && { id: finding.method_id, digest: display.guide_sha256 };
  const exact =
    finding &&
    (typeof finding.value === "string"
      ? finding.value
      : `${finding.value.numerator}/${finding.value.denominator}`);
  const derivations =
    method && finding
      ? [
          {
            markId,
            method,
            methodLink: "/docs/market-monitor-methods.md",
            inputs,
            formula: finding.expression,
            substitution: `${display.substitution} · Exact result ${exact}`,
            result: typeof finding.value === "string" ? finding.value : display.label,
            check: "passed" as const,
          },
        ]
      : [];
  const view = createSelection({
    revision: JSON.stringify([revision, markId]),
    rows,
    rowIds: rows.map((r) => r.ref.rowId),
    bindings: [{ markId, refs: [first.ref, ...rest.map((r) => r.ref)], method }],
    derivations,
  });
  if (view.status !== "ready") return;
  const inspector = view.inspect({ kind: "inspect", revision: view.revision, markId });
  if (inspector.status !== "ready") return;
  return {
    selection: { ...view, inspector },
    originals,
    index,
    revision,
    scale: display.scale,
  };
}

export function monitorAccess(
  opening: NonNullable<ReturnType<typeof monitorOpening>>,
  role: MonitorRequest["role"],
  scope: AbortController,
): ResearchAccess {
  return {
    independent: branch => monitorAccess(opening, role, branch),
    signal: scope.signal,
    async authorize(_widget, rows, caller) {
      if (!rows.length || rows.some((r) => !isEqual(r, opening.index.get(r.ref.rowId))))
        return false;
      const signal = AbortSignal.any([scope.signal, caller]);
      if (signal.aborted) return false;
      const { useAuthStore } = await import("~/lib/state/auth");
      const owner = useAuthStore.getState().user;
      const token = () =>
        useAuthStore.getState().user === owner ? owner?.token : undefined;
      if (!token()) {
        scope.abort();
        return false;
      }
      const { resolve } = monitorTransport(token);
      const candidates = new Map(
        rows.map(({ ref }) => [
          ref.instrument,
          opening.originals.get(ref.rowId)!.candidate,
        ]),
      );
      for (const candidate of candidates.values()) {
        const result = await resolve(
          { ...pin, role, text: candidate.identifier, limit: 50 },
          signal,
        ).catch((error: Error) => {
          if (error.message === "access_denied") scope.abort();
          throw error;
        });
        if (signal.aborted) return false;
        const verified = candidate.kind === "listing"
          ? exactListing(candidate, result.candidates)
          : result.candidates.some((c) => isEqual(c, candidate));
        if (!token() || !verified) {
          scope.abort();
          return false;
        }
      }
      return true;
    },
  };
}

export async function replayMonitor(
  source: Extract<RecipeSource, { widget: "qopenbb_market_monitor" }>,
  parent: MonitorRequest,
  scope: AbortController,
): Promise<ExploreFrame> {
  const members = [
    ...new Set([source.instrument, ...(source.comparison ? [source.comparison] : [])]),
  ];
  const { start, end, cutoff } = source;
  const request: MonitorRequest = {
    ...parent,
    role: source.role,
    selected: source.instrument,
    comparison: source.comparison,
    scope: source.comparison ? "comparison" : "history",
    members,
    active: members,
    window: { ...parent.window, start, end, cutoff },
  };
  const { useAuthStore } = await import("~/lib/state/auth");
  const owner = useAuthStore.getState().user;
  const token = () =>
    useAuthStore.getState().user === owner ? owner?.token : undefined;
  const snapshot = await monitorTransport(token).evaluate(request, scope.signal);
  await verifiedGuide(snapshot.guide_sha256);
  scope.signal.throwIfAborted();
  const projection = project(snapshot, "native", request);
  const mark = historyPoints(projection, request, snapshot.revision).findLast(
    (p) => p.display.mark.instrument === source.instrument,
  );
  const opening = mark && monitorOpening(projection, mark, request, snapshot.revision);
  if (
    !token() ||
    !opening ||
    members.some((id) => !opening.selection.rows.some((r) => r.ref.instrument === id))
  )
    throw Error("The saved observations are unavailable.");
  return {
    title: `Explore ${instrumentLabel(source.instrument)}`,
    cutoff,
    benchmark: source.comparison ?? undefined,
    selection: opening.selection,
    research: monitorAccess(opening, request.role, scope),
    exportPlotted: monitorPlotExport(opening, request, scope.signal),
  };
}

export type MonitorRow = {
  id: string;
  group: string;
  name: string;
  unit: string;
  last: string;
  previous: string;
  window: string;
  date: string;
  trend?: readonly number[];
};

export type SourceRow = {
  date: string;
  value: string;
  unit: string;
  field: string;
};

export { instrumentLabel } from "./historyOptions";

function Trend({ values }: { values?: readonly number[] }) {
  if (!values || values.length < 2 || !values.every(Number.isFinite)) return <>—</>;
  const min = Math.min(...values);
  const range = Math.max(...values) - min;
  const points = values
    .map((n, i) =>
      [(i * 80) / (values.length - 1), range ? 18 - (16 * (n - min)) / range : 10].join(
        ",",
      ),
    )
    .join(" ");
  const label = values.join(", ");
  return (
    <svg role="img" aria-label={label} width="82" height="20" viewBox="-1 0 82 20">
      <title>{label}</title>
      <polyline points={points} fill="none" stroke="currentColor" strokeWidth="1.5" />
    </svg>
  );
}

function Delta({ value }: { value: string }) {
  const sign = /^[-−]/.test(value) ? "down" : value.startsWith("+") ? "up" : undefined;
  const [change, date] = value.split(" from ");
  return (
    <td data-move={/[1-9]/.test(change) ? sign : undefined}>
      {change}
      {date && <small> from {date}</small>}
    </td>
  );
}

export function Watchlist({
  rows,
  selected,
  onSelect,
  rowExplore,
}: {
  rows: readonly MonitorRow[];
  selected: string | null;
  rowExplore?: ReactNode;
  onSelect?: (id: string) => void;
}) {
  return (
    <div
      className="monitor-table"
      role="region"
      aria-label="Scroll watchlist"
      // biome-ignore lint/a11y/noNoninteractiveTabindex: Keyboard users need to scroll both axes independently of row actions.
      tabIndex={0}
    >
      <table aria-label="Watchlist">
        <thead>
          <tr>
            {[
              "ID",
              "Instrument",
              "Unit",
              "Last",
              "Δ Prev",
              "Window",
              "Trend",
              "Date",
            ].map((label) => (
              <th key={label} scope="col">
                {label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <Fragment key={row.id}>
              {row.group && rows[index - 1]?.group !== row.group && (
                <tr className="monitor-group">
                  <td colSpan={8}>{row.group}</td>
                </tr>
              )}
              <tr className="monitor-row" aria-current={row.id === selected}>
                <th scope="row" title={row.id}>
                  {onSelect ? (
                    <button
                      type="button"
                      data-row={row.id}
                      onClick={() => onSelect(row.id)}
                    >
                      {instrumentLabel(row.id)}
                    </button>
                  ) : (
                    instrumentLabel(row.id)
                  )}
                  {row.id === selected && row.last !== "—" && rowExplore}
                </th>
                <td title={row.name}>
                  <span>{row.name}</span>
                </td>
                <td>{row.unit}</td>
                <td>{row.last}</td>
                <Delta value={row.previous} />
                <Delta value={row.window} />
                <td>
                  {onSelect &&
                  row.trend &&
                  row.trend.length > 1 &&
                  row.trend.every(Number.isFinite) ? (
                    <button
                      type="button"
                      aria-label={`Inspect trend for ${instrumentLabel(row.id)}`}
                      onClick={() => onSelect(row.id)}
                    >
                      <Trend values={row.trend} />
                    </button>
                  ) : (
                    <Trend values={row.trend} />
                  )}
                </td>
                <td>{row.date}</td>
              </tr>
            </Fragment>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function SourceTable({ sources }: { sources: readonly SourceRow[] }) {
  return (
    <table aria-label="Source observations">
      <tbody>
        {sources.map(({ date, value, unit, field }) => (
          <tr key={JSON.stringify([date, field])} className="monitor-source-row">
            <th scope="row">{date}</th>
            <td>{value}</td>
            <td>{unit}</td>
            <td>{field}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
