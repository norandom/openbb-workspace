import isEqual from "lodash.isequal";
import type { ListingChoice } from "~/components/General/Table/NavBar/companySelection.contract";
import { FRED_WIDGET, type RecipeSource } from "../recipe";
import { createSelection, type ObservationRef, type SelectionView } from "../selection";
import { validDay } from "./mappings";
import { validSubject } from "./transferInputs";
import type { FocusTarget, Inputs, Listing, Selection, Subject } from "./types";

export type Capture = { selection: Selection; focus: FocusTarget };

export function captureRows(
  origin: Selection["origin"],
  subject: Subject,
  refs: readonly ObservationRef[],
  inputs: Inputs,
  focus: FocusTarget,
): Capture | undefined {
  const first = refs[0];
  if (
    !first ||
    !validSubject(subject) ||
    !first.revision ||
    !first.dataset ||
    !first.field
  )
    return;
  const uniform = [
    "source",
    "dataset",
    "instrument",
    "field",
    "basis",
    "unit",
    "currency",
    "scale",
    "revision",
    "frequency",
    "institution",
  ] as const;
  if (
    refs.some(
      (r) =>
        !validDay(r.period.slice(0, 10)) ||
        uniform.some((key) => r[key] !== first[key]),
    )
  )
    return;
  const dates = refs.map((r) => r.period).sort();
  const period = { start: dates[0], end: dates[dates.length - 1] };
  const stamp = {
    source: first.source,
    dataset: first.dataset,
    revision: first.revision,
    coverage: period,
    cutoff: inputs.cutoff ?? null,
    availableAsOf: null,
    rows: refs,
  };
  return {
    focus,
    selection: {
      origin,
      subject,
      field: first.field,
      rows: refs,
      period,
      stamp,
      inputs: {
        basis: first.basis,
        unit: first.unit,
        currency: first.currency,
        scale: first.scale,
        frequency: first.frequency ?? null,
        ...inputs,
      },
    },
  };
}

export function tableListing(
  choice: ListingChoice | null | undefined,
): Listing | undefined {
  const venue = choice?.exchangeShortName || choice?.exchange;
  if (!choice || !venue) return;
  return {
    kind: "listing",
    provider: choice.provider,
    symbol: choice.symbol,
    venue,
    listingId:
      choice.listingId || JSON.stringify([choice.provider, venue, choice.symbol]),
  };
}

export function fredSubject(key: string, institution?: string): Subject | undefined {
  if (!institution?.trim() || institution === "Originating institution unavailable")
    return;
  return { kind: "series", institution, dataset: "FRED", seriesKey: key };
}

export function captureTable(
  view: SelectionView,
  source: RecipeSource,
  field?: string,
  listing?: Listing,
  controls: Inputs = {},
): Capture | undefined {
  if (!field || source.widget === "qopenbb_market_monitor") return;
  const refs = view.rows.filter((r) => r.ref.field === field).map((r) => r.ref);
  const first = refs[0];
  if (!first) return;
  const fred = source.widget === FRED_WIDGET;
  const subject = fred ? fredSubject(field, first.institution) : listing;
  if (!subject || refs.some((r) => r.instrument !== (fred ? field : listing?.symbol)))
    return;
  if (
    fred &&
    (first.source !== "fred" ||
      first.dataset !== "economy.fred_series" ||
      !source.symbol.split(",").includes(field))
  )
    return;
  if (
    !fred &&
    (source.edition !== "live" ||
      source.symbol !== listing?.symbol ||
      source.field !== field ||
      first.source.toLowerCase() !== "fmp")
  )
    return;
  const inputs: Inputs = fred
    ? {
        provider: "fred",
        ...(source.frequency && { frequency: source.frequency }),
        aggregation_method: source.aggregation_method,
        transform: source.transform,
        limit: source.limit,
      }
    : { provider: "fmp", ...controls };
  return captureRows(
    refs.length === 1 ? "table-row" : "range",
    subject,
    refs,
    { window: { start: source.start, end: source.end }, ...inputs },
    { kind: "row", key: first.rowId },
  );
}

export function captureView(
  view: SelectionView,
  capture: Capture,
): SelectionView | undefined {
  const index = new Map(view.rows.map((r) => [r.ref.rowId, r.ref]));
  if (capture.selection.rows.some((ref) => !isEqual(ref, index.get(ref.rowId)))) return;
  const keys = capture.selection.rows.map((r) => r.rowId);
  const selected = new Set(keys);
  const inspector = capture.focus.kind === "mark" ? view.inspector : null;
  if (capture.focus.kind === "mark" && inspector?.binding.markId !== capture.focus.key)
    return;
  const scoped = createSelection({
    revision: view.revision,
    rows: view.rows,
    rowIds: keys,
    bindings: view.bindings.filter((binding) =>
      binding.refs.every((r) => selected.has(r.rowId)),
    ),
    derivations: inspector?.derivation ? [inspector.derivation] : [],
  });
  if (scoped.status !== "ready") return;
  if (!inspector) return scoped;
  const active = scoped.inspect({
    kind: "inspect",
    revision: scoped.revision,
    markId: inspector.binding.markId,
  });
  if (active.status === "ready") return { ...scoped, inspector: active };
}

export function nativeInputs(query: Record<string, unknown>): Inputs {
  const period = query.period;
  const fiscal =
    period === "annual" ||
    period === "quarter" ||
    period === "fy" ||
    period === "q1" ||
    period === "q2" ||
    period === "q3" ||
    period === "q4" ||
    period === "ttm";
  return {
    ...(fiscal && { period }),
    ...(typeof query.limit === "number" &&
      Number.isSafeInteger(query.limit) &&
      query.limit > 0 && { limit: query.limit }),
    ...(typeof query.interval === "string" && { interval: query.interval }),
    ...(typeof query.adjustment === "string" && { adjustment: query.adjustment }),
    window: {
      start: validDay(query.start_date) ? query.start_date : null,
      end: validDay(query.end_date) ? query.end_date : null,
    },
  };
}
