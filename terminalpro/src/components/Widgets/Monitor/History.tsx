import isEqual from "lodash.isequal";
import {
  lazy,
  type ReactNode,
  Suspense,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { ExploreFrame } from "~/components/General/Table/Chart/ExploreEntry";
import { EChartsHost } from "~/components/General/Table/Chart/echarts/EChartsHost";
import type { RecipeSource } from "~/lib/exploration/recipe";
import type { MonitorRequest } from "~/lib/monitor/contract";
import {
  type Calendars,
  historyOptions,
  historyPoints,
  type Point,
  type Projection,
} from "./historyOptions";
import { monitorPlotExport } from "./plotExport";
import { unitOf } from "./recompute";
import {
  instrumentLabel,
  monitorAccess,
  monitorOpening,
  replayMonitor,
} from "./Tables";
import "./history.css";

type Props = { points: Point[]; current: Point; select: (id: string) => void };
function Sources({ points, current, select }: Props) {
  const active = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    const button = active.current;
    const body = button?.closest<HTMLElement>(".monitor-body");
    if (!body || !button) return;
    const row = button.getBoundingClientRect();
    const panel = body.getBoundingClientRect();
    if (row.top < panel.top) body.scrollTop += row.top - panel.top;
    else if (row.bottom > panel.bottom) body.scrollTop += row.bottom - panel.bottom;
  }, [current.id]);
  return (
    <table aria-label="Source observations" className="monitor-dates">
      <thead className="sr-only">
        <tr>
          {[
            "Observed",
            "Source amount",
            "Unit",
            "Instrument and field",
            "Plotted value if different",
          ].map((label) => (
            <th key={label} scope="col">
              {label}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {points
          .slice()
          .reverse()
          .map(({ id, display }) => {
            const row = display.sources.at(-1)!;
            const { instrument, observed } = display.mark;
            const selected = current.id === id;
            const label = instrumentLabel(instrument);
            const sameUnit = unitOf(row) === display.unit;
            const sameValue =
              sameUnit && row.scale === "1" && row.amount === display.label;
            return (
              <tr key={id} className="monitor-source-row" aria-current={selected}>
                <th scope="row">
                  <button
                    type="button"
                    ref={selected ? active : undefined}
                    data-instrument={instrument}
                    data-observed={observed}
                    aria-pressed={selected}
                    aria-label={display.tooltip}
                    onClick={() => select(id)}
                  >
                    {observed}
                  </button>
                </th>
                <td>
                  {row.amount}
                  {row.scale !== "1" && ` × ${row.scale}`}
                </td>
                <td>{unitOf(row)}</td>
                <td title={instrument}>
                  {label}
                  {label !== row.field && ` · ${row.field}`}
                </td>
                <td>
                  {!sameValue && display.label} {!sameUnit && display.unit}
                </td>
              </tr>
            );
          })}
      </tbody>
    </table>
  );
}

function Chart({
  points,
  current,
  select,
  calendars,
  entry,
}: Props & { calendars: Calendars; entry?: ReactNode }) {
  const [failed, setFailed] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const [dark, setDark] = useState(false);
  useLayoutEffect(() => {
    const read = () => setDark(!!root.current?.closest(".dark"));
    const observer = new MutationObserver(read);
    for (let el: HTMLElement | null = root.current; el; el = el.parentElement)
      observer.observe(el, { attributes: true, attributeFilter: ["class"] });
    read();
    return () => observer.disconnect();
  }, []);
  const revision = useRef(0);
  const { options, renderRevision } = useMemo(
    () => ({
      options: historyOptions(points, current.id, dark, calendars),
      renderRevision: ++revision.current,
    }),
    [points, current.id, dark, calendars],
  );
  const { display } = current;
  const row = display.sources.at(-1)!;
  const labels = [...new Set(points.map((p) => p.display.mark.instrument))];
  return (
    <div ref={root} className="monitor-history">
      <div aria-live="polite">
        <strong>
          {instrumentLabel(display.mark.instrument)} {display.label} {display.unit}
        </strong>
        <span>Inspected · {display.mark.observed}</span>
        {entry}
      </div>
      {(entry || labels.length > 1) && (
        <div>
          {labels.map((id, i) => {
            const o = points
              .find((p) => p.display.mark.instrument === id)!
              .display.sources.at(-1)!;
            return (
              <span key={id}>
                {i ? "┄" : "━"} {instrumentLabel(id)}{" "}
                {entry && [o.provider, o.institution, unitOf(o), o.basis].join(" · ")}
              </span>
            );
          })}
        </div>
      )}
      {failed || !options ? (
        <p role="alert">Chart unavailable. Select a dated source observation.</p>
      ) : (
        <EChartsHost
          className="monitor-chart"
          revision={renderRevision}
          options={options}
          onError={() => setFailed(true)}
          onDatumSelect={select}
        />
      )}
      <div className="monitor-timing">
        <span>
          Published · {typeof row.published === "string" ? row.published : "Unknown"}
        </span>
        <span>Acquired · {row.acquired}</span>
      </div>
    </div>
  );
}

type EntryProps = {
  frame: ExploreFrame;
  source: Extract<RecipeSource, { widget: "qopenbb_market_monitor" }>;
  history: boolean;
  request: MonitorRequest;
};
function captureReturn() {
  const button = document.activeElement;
  const surface = button?.closest(".monitor-surface");
  const offsets = Array.from(
    surface?.querySelectorAll<HTMLElement>(".monitor-table,.monitor-body") ?? [],
    (node) => ({ node, top: node.scrollTop, left: node.scrollLeft }),
  );
  return () => {
    if (button instanceof HTMLElement && button.isConnected)
      button.focus({ preventScroll: true });
    for (const { node, top, left } of offsets) {
      node.scrollTop = top;
      node.scrollLeft = left;
    }
  };
}
const Entry = lazy(async () => {
  const { ExploreEntry, useReopenSource } = await import(
    "~/components/General/Table/Chart/ExploreEntry"
  );
  function HistoryEntry({ frame, source, request }: EntryProps) {
    const saved = useReopenSource();
    const target =
      saved?.widget === source.widget && saved.role === source.role ? saved : undefined;
    const different = target && !isEqual(target, source) ? target : undefined;
    const [replay, set] = useState<{
      target: typeof different;
      parent: AbortSignal;
      frame?: ExploreFrame;
      error?: string;
    }>();
    const parent = frame.research.signal;
    useEffect(() => {
      if (!different) {
        set(undefined);
        return;
      }
      const scope = new AbortController();
      const clear = () => scope.abort();
      parent.addEventListener("abort", clear);
      if (!parent.aborted)
        replayMonitor(different, request, scope).then(
          (frame) => {
            if (!scope.signal.aborted) set({ target: different, parent, frame });
          },
          () => {
            if (!scope.signal.aborted)
              set({
                target: different,
                parent,
                error: "The saved observations are unavailable.",
              });
          },
        );
      return () => {
        parent.removeEventListener("abort", clear);
        clear();
      };
    }, [different, request, parent]);
    if (different) {
      if (replay?.target !== different || replay.parent !== parent)
        return <span role="status">Loading saved observations…</span>;
      if (!replay.frame || parent.aborted)
        return (
          <span role="alert">
            {replay.error ?? "The saved observations are unavailable."}
          </span>
        );
      return (
        <ExploreEntry
          frame={replay.frame}
          source={different}
          savedTarget
          captureReturn={captureReturn}
        />
      );
    }
    return (
      <ExploreEntry
        frame={frame}
        source={source}
        savedTarget={!!target}
        captureReturn={captureReturn}
      />
    );
  }
  return {
    default: (props: EntryProps) =>
      props.history ? (
        <HistoryEntry {...props} />
      ) : (
        <ExploreEntry
          frame={props.frame}
          source={props.source}
          captureReturn={captureReturn}
        />
      ),
  };
});

function useEntries(
  projection: Projection,
  current: Point | undefined,
  request: MonitorRequest,
  revision: string,
  enabled: boolean,
) {
  const opening = useMemo(
    () =>
      enabled && current
        ? monitorOpening(projection, current, request, revision)
        : undefined,
    [enabled, projection, current, request, revision],
  );
  const [grant, setGrant] = useState<{
    opening: NonNullable<typeof opening>;
    research: ExploreFrame["research"];
  }>();
  useLayoutEffect(() => {
    if (!opening) {
      setGrant(undefined);
      return;
    }
    const scope = new AbortController();
    setGrant({ opening, research: monitorAccess(opening, request.role, scope) });
    return () => scope.abort();
  }, [opening, request.role]);
  if (!opening || grant?.opening !== opening || !request.selected) return {};
  const { start, end, cutoff } = request.window;
  const source = {
    widget: "qopenbb_market_monitor" as const,
    role: request.role,
    instrument: request.selected,
    comparison: request.comparison,
    start,
    end,
    cutoff,
  };
  const frame = {
    title: `Explore ${instrumentLabel(request.selected)}`,
    cutoff,
    benchmark: request.comparison ?? undefined,
    selection: opening.selection,
    research: grant.research,
    exportPlotted: monitorPlotExport(opening, request, grant.research.signal),
  };
  const entry = (history: boolean) => (
    <Suspense fallback={null}>
      <Entry history={history} source={source} frame={frame} request={request} />
    </Suspense>
  );
  return { history: entry(true), row: entry(false) };
}

const noCalendars: Calendars = [];
export function useHistory(
  projection: Projection,
  request: MonitorRequest,
  revision: string,
  calendars: Calendars = noCalendars,
  onPick?: (display: Point["display"]) => void,
  controlled?: Point["display"],
  explore = false,
) {
  const points = useMemo(
    () => historyPoints(projection, request, revision),
    [projection, request, revision],
  );
  const [picked, pick] = useState<string>();
  const current =
    points.find((p) => (onPick ? p.display === controlled : p.id === picked)) ??
    points.findLast((p) => p.display.mark.instrument === request.selected);
  const active = useRef(points);
  useLayoutEffect(() => {
    active.current = points;
  }, [points]);
  function select(id: string) {
    const point = active.current.find((p) => p.id === id);
    if (point) {
      if (onPick) onPick(point.display);
      else pick(id);
    }
  }
  const entries = useEntries(projection, current, request, revision, explore);
  if (!current)
    return {
      points,
      history: <p>No checked history available.</p>,
      source: null,
      inspected: undefined,
    };
  const props = { points, current, select };
  return {
    points,
    rowExplore: entries.row,
    history: (
      <Chart entry={entries.history} calendars={calendars} key={revision} {...props} />
    ),
    source: <Sources {...props} />,
    inspected: current.display,
  };
}
