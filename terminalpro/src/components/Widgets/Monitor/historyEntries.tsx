import isEqual from "lodash.isequal";
import {
  lazy,
  Suspense,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useState,
} from "react";
import type { ExploreFrame } from "~/components/General/Table/Chart/ExploreEntry";
import { JourneyEntryContext } from "~/components/General/Table/Chart/JourneyEntryContext";
import type { Capture } from "~/lib/exploration/journey/capture";
import type { RecipeSource } from "~/lib/exploration/recipe";
import type { MonitorRequest } from "~/lib/monitor/contract";
import { type Point, type Projection, historyPoints } from "./historyOptions";
import { monitorCapture } from "./journeyCapture";
import { monitorPlotExport } from "./plotExport";
import {
  instrumentLabel,
  monitorAccess,
  monitorOpening,
  replayMonitor,
} from "./Tables";
type EntryProps = {
  frame: ExploreFrame;
  source: Extract<RecipeSource, { widget: "qopenbb_market_monitor" }>;
  history: boolean;
  capture?: Capture;
  range?: Capture;
  request: MonitorRequest;
};
function captureReturn(mode?: "journey") {
  const button = document.activeElement;
  const surface = button?.closest(".monitor-surface");
  const offsets = Array.from(
    surface?.querySelectorAll<HTMLElement>(".monitor-table,.monitor-body") ?? [],
  );
  const positions = () =>
    offsets.map((node) => ({
      node,
      top: node.scrollTop,
      left: node.scrollLeft,
    }));
  const opening = positions();
  return () => {
    if (!(button instanceof HTMLElement) || !button.isConnected) return;
    const current = mode === "journey" ? positions() : opening;
    button.focus({ preventScroll: true });
    for (const { node, top, left } of current) {
      node.scrollTop = top;
      node.scrollLeft = left;
    }
    return true;
  };
}
const Entry = lazy(async () => {
  const { ExploreEntry, useReopenSource } = await import(
    "~/components/General/Table/Chart/ExploreEntry"
  );
  function HistoryEntry({ frame, source, request, capture, range }: EntryProps) {
    const journey = useContext(JourneyEntryContext);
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
      <>
        <ExploreEntry
          capture={capture}
          frame={frame}
          source={source}
          savedTarget={!!target}
          captureReturn={captureReturn}
        />
        {journey && range && !target && (
          <ExploreEntry
            label="Explore range"
            frame={frame}
            source={source}
            capture={range}
            captureReturn={captureReturn}
          />
        )}
      </>
    );
  }
  return {
    default: (props: EntryProps) =>
      props.history ? (
        <HistoryEntry {...props} />
      ) : (
        <ExploreEntry
          capture={props.capture}
          frame={props.frame}
          source={props.source}
          captureReturn={captureReturn}
        />
      ),
  };
});

export function useEntries(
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
      <Entry
        history={history}
        source={source}
        frame={frame}
        request={request}
        capture={monitorCapture(opening, request, history ? "mark" : "watchlist-row")}
        range={history ? monitorCapture(opening, request, "range") : undefined}
      />
    </Suspense>
  );
  return { history: entry(true), row: entry(false) };
}

export function useSharedRowEntry(
  projection: Projection,
  request: MonitorRequest,
  revision: string,
  enabled: boolean,
) {
  const point = useMemo(
    () =>
      enabled
        ? historyPoints(projection, request, revision).findLast(
            (p) => p.display.mark.instrument === request.selected,
          )
        : undefined,
    [enabled, projection, request, revision],
  );
  return useEntries(projection, point, request, revision, enabled).row;
}
