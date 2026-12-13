import { useMemo, useRef, useState } from "react";
import type { MonitorContext, MonitorRequest, Snapshot } from "~/lib/monitor/contract";
import type { ChartWindow, RangeInputs } from "~/lib/monitor/explorationInputs";
import type { GroupState } from "~/lib/monitor/session";
import { Dialog } from "./Controls";
import { historyCalendars, type Point, type Projection } from "./historyOptions";
import { RangeControls } from "./RangeControls";

export function useChartWindow(context: MonitorContext, session: object) {
  const { window: shared, selected, comparison } = context;
  const identity = JSON.stringify([shared, context.role]);
  const [edit, set] = useState<{
    identity: string;
    session: object;
    window: ChartWindow;
  }>();
  if (edit && (edit.identity !== identity || edit.session !== session)) set(undefined);
  const window =
    edit?.identity === identity && edit.session === session ? edit.window : shared;
  const change = (next: ChartWindow) => set({ identity, session, window: next });
  if (!selected || (window.start === shared.start && window.end === shared.end))
    return { window: shared, change };
  const peer = comparison === selected ? null : comparison;
  const members = peer ? [selected, peer] : [selected];
  const chart: MonitorContext = {
    ...context,
    window,
    comparison: peer,
    scope: peer ? "comparison" : "history",
    members,
    active: members,
  };
  return { window, change, chart };
}

function measured(snapshot: Snapshot, request: MonitorRequest, points: Point[]) {
  if (!points.length) return;
  const plotted = new Set(points.map(({ display }) => display.sources.at(-1)!.key));
  const sources = snapshot.observations.filter((o) =>
    [request.selected, request.comparison].includes(o.candidate.key),
  );
  const excluded = sources.filter((o) => !plotted.has(o.key)).length;
  const ids = [...new Set(points.map((p) => p.display.mark.instrument))];
  const calendars = historyCalendars(points, ids, snapshot.calendars);
  const { start, end } = request.window;
  const calendarCovers = calendars.every((c) => c && c.start <= start && end <= c.end);
  const schedules = calendars.map((c) => new Set(c?.sessions));
  const scheduled = [...schedules[0]]
    .filter((d) => start <= d && d <= end && schedules.every((s) => s.has(d)))
    .sort();
  const days = new Set(points.map((p) => p.display.mark.observed.slice(0, 10)));
  const byInstrument = ids.map(
    (id) =>
      new Set(
        points
          .filter((p) => p.display.mark.instrument === id)
          .map((p) => p.display.mark.observed.slice(0, 10)),
      ),
  );
  const gaps = calendarCovers
    ? scheduled.filter((day) => byInstrument.some((d) => !d.has(day))).length
    : null;
  const [first] = days;
  const last = points.at(-1)!.display.mark.observed.slice(0, 10);
  const clipped =
    (calendars.some(Boolean) && !calendarCovers) ||
    first > (scheduled.at(0) ?? request.window.start) ||
    last < (scheduled.at(-1) ?? request.window.end);
  const comparisonMissing =
    request.comparison &&
    !points.some((p) => p.display.mark.instrument === request.comparison);
  const prior = sources.filter((o) => o.observed.slice(0, 10) < start).length;
  const limits = [
    prior
      ? `${prior} source ${prior === 1 ? "row precedes" : "rows precede"} the visible range.`
      : "",
    clipped || gaps ? "Partial coverage." : "",
    !calendarCovers ? "Calendar coverage unverified." : "",
    comparisonMissing ? "Comparison unavailable for the selected range." : "",
  ].filter(Boolean);
  return {
    coverage: { first, last, gaps, excluded },
    limits,
    clipped: !!clipped || !!gaps,
    comparisonMissing,
  };
}

export function useChartCoverage(
  points: Point[],
  panel?: GroupState,
  projection?: Projection,
) {
  const { snapshot, request } = panel ?? {};
  const result = useMemo(
    () => snapshot && request && measured(snapshot, request, points),
    [snapshot, request, points],
  );
  const limits = new Set(result?.limits);
  const error = panel?.error?.replaceAll("_", " ");
  if (error) limits.add(error);
  if (panel?.prior)
    limits.add(
      `Prior data · acquired ${panel.lastSuccess ? new Date(panel.lastSuccess).toISOString() : "unknown"}`,
    );
  const pending = panel?.status === "loading" || panel?.status === "updating";
  if (pending) limits.add("Checking chart range…");
  const failures = panel?.refreshFailures ?? panel?.snapshot?.failures ?? [];
  for (const f of failures)
    if (f.scope === "history" || f.scope === "comparison")
      limits.add(f.code.replaceAll("_", " "));
  const selected = panel?.request?.selected;
  const blocked = projection?.blocked.find(
    (b) =>
      b.mark.instrument === selected &&
      (b.mark.scope === "comparison" ||
        b.mark.measure.startsWith(`${panel?.request?.horizon}.`)),
  );
  const reason = blocked?.reason.replaceAll("_", " ");
  if (reason) {
    limits.delete(reason);
    if (reason === "unknown schedule") limits.delete("Calendar coverage unverified.");
    limits.add(`Calculation unavailable · ${reason}`);
  }
  // Counts and calendar details stay available in the dialog while the plot shows one limitation.
  const summary = [
    error,
    pending && "Checking…",
    reason === "unknown schedule" && "Calendar unverified",
    reason && `Calculation unavailable · ${reason}`,
    result?.comparisonMissing && "Comparison unavailable",
    result?.clipped && "Partial coverage",
    !result && panel?.status === "ready" && "Coverage unavailable",
    failures.find((f) => f.scope === "history")?.code.replaceAll("_", " "),
  ].find((message): message is string => !!message);
  return {
    summary,
    coverage: result?.coverage ?? null,
    limit: [...limits].join(" · ") || undefined,
  };
}

export function ChartRange(props: RangeInputs) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const close = () => {
    setOpen(false);
    trigger.current?.focus({ preventScroll: true });
  };
  return (
    <>
      <button
        className="monitor-range-trigger"
        type="button"
        ref={trigger}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(true)}
      >
        Chart range
      </button>
      {open && (
        <Dialog title="Chart range" close={close}>
          <RangeControls {...props} />
        </Dialog>
      )}
    </>
  );
}
