import isEqual from "lodash.isequal";
import { alignSeries, seriesKey, unavailable } from "../alignment";
import { validDay } from "./mappings";
import type {
  ObservationRef,
  Result,
  SelectionView,
  Stamp,
  StampMetadata,
} from "./types";

export type EvidenceExpectation = Readonly<{
  source: string;
  dataset: string;
  instrument: string;
  field?: string;
  cutoff: string | null;
  previous?: Readonly<{
    stamp: StampMetadata | Stamp;
    selectionKeys: readonly string[];
  }>;
}>;
type Access = Readonly<{
  allowed: boolean;
  revision: string;
  currentAllowed: boolean;
}>;
type Missing = Readonly<{ status: "missing"; cause: "widget" | "empty" }>;
type Candidate = Readonly<{
  status: "ready";
  view: SelectionView;
  stamp: Stamp;
  selectionRevision: string;
}>;
export type EvidenceResponse =
  | Candidate
  | Missing
  | Readonly<{ status: "temporary"; recoverable: boolean }>
  | Readonly<{ status: "denied" }>;

type Review = Readonly<{
  kind: "replacement" | "separate-current";
  before: StampMetadata;
  after: StampMetadata;
}>;
type Ready = Readonly<{
  status: "ready";
  mode: "current" | "historical" | Review["kind"];
  stamp: Stamp;
  view: SelectionView;
}>;
type Decision =
  | Ready
  | { status: "request-current" }
  | (Missing & { retry: false })
  | { status: "changed"; review: Review }
  | { status: "cutoff"; review: Review | null }
  | { status: "temporary"; retry: boolean }
  | { status: "incompatible" | "invalid" | "denied"; retry: false };

function metadata(stamp: StampMetadata): StampMetadata {
  const { source, dataset, revision, coverage, cutoff, availableAsOf } = stamp;
  return {
    source,
    dataset,
    revision,
    coverage: { ...coverage },
    cutoff,
    availableAsOf,
  };
}

const clockTime =
  /^(T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.(\d{1,9}))?)?)(Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/;

// Keep availability and observation boundaries exact to nanoseconds. More precise input is unverifiable.
export function instant(value: string | null): bigint | undefined {
  if (!value || !validDay(value.slice(0, 10))) return;
  if (value.length === 10) return BigInt(Date.parse(value)) * 1_000_000n;
  const time = clockTime.exec(value.slice(10));
  if (!time) return;
  const wholeSecond = value.slice(0, 10) + time[1].split(".")[0] + time[3];
  const millis = Date.parse(wholeSecond);
  if (!Number.isFinite(millis)) return;
  return BigInt(millis) * 1_000_000n + BigInt((time[2] ?? "").padEnd(9, "0"));
}

function sameRows(
  left: readonly ObservationRef[],
  right: readonly ObservationRef[],
) {
  const index = new Map(right.map((ref) => [ref.rowId, ref]));
  return (
    index.size === right.length &&
    left.length === index.size &&
    new Set(left.map((ref) => ref.rowId)).size === left.length &&
    left.every((ref) => isEqual(ref, index.get(ref.rowId)))
  );
}

function validReceipt(stamp: Stamp, view: SelectionView) {
  const { source, dataset, revision, rows, coverage } = stamp;
  const { start, end } = coverage;
  if (
    !source ||
    !dataset ||
    !revision ||
    !rows.length ||
    !sameRows(
      rows,
      view.rows.map((row) => row.ref),
    )
  )
    return false;
  const first = instant(start);
  const last = instant(end);
  if (
    (start !== null && first === undefined) ||
    (end !== null && last === undefined)
  )
    return false;
  if (
    !rows.every((ref) => {
      const period = instant(ref.period);
      return (
        ref.source === source &&
        ref.dataset === dataset &&
        ref.revision === revision &&
        period !== undefined &&
        (first === undefined || first <= period) &&
        (last === undefined || period <= last)
      );
    })
  )
    return false;
  const sources = new Map(view.rows.map((row) => [row.ref.rowId, row]));
  return view.bindings.every((binding) => {
    const inspected = view.inspect({
      kind: "inspect",
      revision: view.revision,
      markId: binding.markId,
    });
    return (
      inspected.status === "ready" &&
      isEqual(binding, inspected.binding) &&
      isEqual(
        inspected.rows.map((row) => row.ref),
        binding.refs,
      ) &&
      inspected.rows.every((row) => isEqual(sources.get(row.ref.rowId), row))
    );
  });
}

// The two-argument contract has no independently acquired historical availability proof.
export function verifyEvidence(
  expected: Stamp,
  current: SelectionView,
  observed?: Stamp,
): Result<Stamp> {
  const periods = current.rows.map((row) => row.ref.period).sort();
  const first = current.rows[0]?.ref;
  if (!first) return { ok: false, reason: "missing" };
  const stamp = observed ?? {
    source: first.source,
    dataset: first.dataset,
    revision: first.revision,
    coverage: { start: periods[0], end: periods[periods.length - 1] },
    cutoff: null,
    availableAsOf: null,
    rows: current.rows.map((row) => row.ref),
  };
  if (!validReceipt(stamp, current)) return { ok: false, reason: "invalid" };
  if (!honorsCutoff(expected.cutoff, stamp))
    return { ok: false, reason: "cutoff" };
  return isEqual(metadata(expected), metadata(stamp)) &&
    sameRows(expected.rows, stamp.rows)
    ? { ok: true, value: stamp }
    : { ok: false, reason: "changed" };
}

function honorsCutoff(cutoff: string | null, actual: Stamp) {
  if (cutoff === null) return actual.cutoff === null;
  const requested = instant(cutoff);
  const available = instant(actual.availableAsOf);
  return (
    requested !== undefined &&
    available !== undefined &&
    instant(actual.cutoff) === requested &&
    available <= requested
  );
}

function unchanged(
  previous: NonNullable<EvidenceExpectation["previous"]>,
  actual: Stamp,
) {
  const ids = actual.rows.map((ref) => ref.rowId).sort();
  return (
    !!previous.stamp.revision &&
    isEqual(metadata(previous.stamp), metadata(actual)) &&
    isEqual([...previous.selectionKeys].sort(), ids) &&
    (!("rows" in previous.stamp) || sameRows(previous.stamp.rows, actual.rows))
  );
}

const receipts = new WeakMap<Review, unknown>();

function reviewed(
  kind: Review["kind"],
  expected: EvidenceExpectation,
  candidate: Candidate,
  access: Access,
  consent?: Review,
): Decision {
  const { stamp, view } = candidate;
  const receipt = {
    kind,
    expected,
    stamp,
    grant: access.revision,
    revision: view.revision,
    rows: view.rows,
    inspections: view.bindings.map((binding) =>
      view.inspect({
        kind: "inspect",
        revision: view.revision,
        markId: binding.markId,
      }),
    ),
  };
  if (consent && isEqual(receipts.get(consent), receipt)) {
    if (kind === "separate-current" && stamp.cutoff !== null)
      return { status: "request-current" };
    return { status: "ready", mode: kind, stamp, view };
  }
  const prior = expected.previous?.stamp ?? {
    ...stamp,
    cutoff: expected.cutoff,
  };
  const review = { kind, before: metadata(prior), after: metadata(stamp) };
  receipts.set(review, structuredClone(receipt));
  return kind === "replacement"
    ? { status: "changed", review }
    : { status: "cutoff", review };
}

export function classifyEvidence(
  expected: EvidenceExpectation,
  response: EvidenceResponse,
  access: Access,
  consent?: Review,
): Decision {
  if (!access.allowed || !access.revision || response.status === "denied")
    return { status: "denied", retry: false };
  if (response.status === "missing") return { ...response, retry: false };
  if (response.status === "temporary")
    return { status: "temporary", retry: response.recoverable };
  const { stamp, view } = response;
  if (!view.rows.length)
    return { status: "missing", cause: "empty", retry: false };
  if (
    !response.selectionRevision ||
    view.revision !== response.selectionRevision ||
    !validReceipt(stamp, view)
  )
    return { status: "invalid", retry: false };
  if (
    !expected.instrument ||
    stamp.rows.some(
      (ref) =>
        ref.instrument !== expected.instrument ||
        (expected.field !== undefined && ref.field !== expected.field),
    )
  )
    return { status: "incompatible", retry: false };
  const sameSource =
    stamp.source === expected.source && stamp.dataset === expected.dataset;
  if (!sameSource && !expected.previous)
    return { status: "incompatible", retry: false };
  if (!honorsCutoff(expected.cutoff, stamp)) {
    if (
      !expected.cutoff ||
      instant(expected.cutoff) === undefined ||
      !sameSource ||
      !access.currentAllowed
    )
      return { status: "cutoff", review: null };
    return reviewed("separate-current", expected, response, access, consent);
  }
  if (expected.previous && !unchanged(expected.previous, stamp))
    return reviewed("replacement", expected, response, access, consent);
  if (!sameSource) return { status: "incompatible", retry: false };
  return {
    status: "ready",
    mode: expected.cutoff ? "historical" : "current",
    stamp,
    view,
  };
}

export function compareEvidence(left: Ready, right: Ready) {
  if (
    [left, right].some((side) =>
      side.view.bindings.some((binding) => binding.method !== null),
    )
  )
    return unavailable(
      "A transformed comparison requires alignment of verified results and their contributing rows.",
    );
  if (instant(left.stamp.cutoff) !== instant(right.stamp.cutoff))
    return unavailable("Select evidence with matching historical cutoffs.");
  const rows = [...left.view.rows, ...right.view.rows];
  const keys = [left, right].map((side) => seriesKey(side.view.rows[0].ref));
  if (
    [left, right].some((side, index) =>
      side.view.rows.some((row) => seriesKey(row.ref) !== keys[index]),
    )
  )
    return unavailable("Select one series from each view.");
  return alignSeries(rows, keys, rows, true);
}
