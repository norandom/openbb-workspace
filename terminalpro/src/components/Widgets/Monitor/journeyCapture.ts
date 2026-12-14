import isEqual from "lodash.isequal";
import { captureRows, fredSubject } from "~/lib/exploration/journey/capture";
import type { Inputs, Subject } from "~/lib/exploration/journey/types";
import type { MonitorRequest } from "~/lib/monitor/contract";
import type { Observation } from "./recompute";
import type { monitorOpening } from "./Tables";

type Opening = NonNullable<ReturnType<typeof monitorOpening>>;
export type MonitorOrigin = "mark" | "watchlist-row" | "range";

function subjectOf(row?: Observation): Subject | undefined {
  if (!row) return;
  const c = row.candidate;
  if (row.provider !== c.provider) return;
  if (c.kind === "series" && c.provider === "fred" && c.key === `fred:${c.identifier}`)
    return fredSubject(c.identifier, row.institution);
  if (
    c.kind !== "listing" ||
    c.provider !== "fmp" ||
    c.identifier !== c.ticker ||
    typeof c.exchange !== "string" ||
    typeof c.currency !== "string" ||
    !c.key.startsWith(`fmp:${c.exchange}:${c.ticker}:${c.currency}:`)
  )
    return;
  return {
    kind: "listing",
    provider: "fmp",
    symbol: c.ticker,
    venue: c.exchange,
    listingId: c.key,
  };
}

function subjectFor(opening: Opening, id: string) {
  const rows = [...opening.originals.values()].filter((r) => r.candidate.key === id);
  const subject = subjectOf(rows[0]);
  return subject && rows.every((r) => isEqual(subject, subjectOf(r)))
    ? subject
    : undefined;
}

export function monitorCapture(
  opening: Opening,
  request: MonitorRequest,
  origin: MonitorOrigin,
) {
  const view = opening.selection;
  const inspection = view.inspect({
    kind: "inspect",
    revision: view.revision,
    markId: view.inspector.binding.markId,
  });
  if (inspection.status !== "ready") return;
  const instrument =
    origin === "mark" ? inspection.rows[0].ref.instrument : request.selected;
  if (
    !instrument ||
    (instrument !== request.selected && instrument !== request.comparison)
  )
    return;
  const subject = subjectFor(opening, instrument);
  if (!subject) return;
  let refs =
    origin === "mark"
      ? inspection.rows.map((r) => r.ref)
      : view.rows.filter((r) => r.ref.instrument === instrument).map((r) => r.ref);
  if (origin === "watchlist-row") {
    const end = refs
      .map((r) => r.period)
      .sort()
      .at(-1);
    refs = refs.filter((r) => r.period === end);
    if (refs.length !== 1) return;
  }
  if (refs.some((r) => r.instrument !== instrument)) return;
  const { start, end, cutoff } = request.window;
  const other = instrument === request.selected ? request.comparison : request.selected;
  const benchmark = other ? subjectFor(opening, other) : null;
  if (other && !benchmark) return;
  const inputs: Inputs = {
    window: { start, end },
    cutoff,
    benchmark,
    provider: subject.kind === "series" ? "fred" : "fmp",
    ...(subject.kind === "listing" &&
      refs[0]?.basis === "splits_only" && { adjustment: "splits_only" }),
    ...(subject.kind === "listing" &&
      refs[0]?.frequency?.toLowerCase() === "daily" && { interval: "1d" }),
  };
  return captureRows(
    origin,
    subject,
    refs,
    inputs,
    origin === "mark"
      ? { kind: "mark", key: inspection.binding.markId }
      : origin === "watchlist-row"
        ? { kind: "row", key: instrument }
        : { kind: "control", key: "history-range" },
  );
}
