import isEqual from "lodash.isequal";
import { createTransfer } from "~/lib/exploration/journey/transfer";
import { fred, isNative, validDefinition } from "~/lib/exploration/journey/mappings";
import { journeyNewsDigest, journeyRowsDigest } from "~/lib/exploration/journey/recipe";
import type {
  Inputs,
  SavedStep,
  SavedTree,
  Selection,
} from "~/lib/exploration/journey/types";
import type { SelectionView } from "~/lib/exploration/selection";
import { contextFromSaved, pin } from "~/lib/monitor/contract";
import { monitorSlot } from "~/lib/monitor/slot";
import { monitorTransport } from "~/lib/monitor/transport";
import { useAuthStore } from "~/lib/state/auth";
import { branchSource } from "./JourneyBranch";
import {
  checkedBinding,
  readDestination,
  type DestinationBinding,
} from "./journeyAcquisition";
import { freshOrigin, replayAccess } from "./journeyReplayAccess";
import type { DestinationReceipt } from "./journeyResponse";

export const unavailable = () => Error("This investigation step is unavailable.");
export function savedSelection(step: SavedStep): Selection {
  return {
    subject: step.subject,
    field: step.field,
    inputs: step.inputs,
    origin: step.selectionOrigin,
    period: step.period,
    rows: [],
    stamp: { ...step.stamp, rows: [] },
  };
}

export type ReplayEvidence = {
  digest: string;
  revision: string | null;
  view?: SelectionView;
  binding?: DestinationBinding;
  receipt?: DestinationReceipt;
};

export async function selectedEvidence(
  step: SavedStep,
  view: SelectionView,
  wholeField: boolean,
) {
  const keys = new Set(step.selectionKeys);
  const instrument =
    step.subject.kind === "series" ? step.subject.seriesKey : step.subject.symbol;
  const matching = view.rows.filter(
    ({ ref }) =>
      ref.field === step.field &&
      (ref.instrument === instrument ||
        (step.subject.kind === "listing"
          ? ref.instrument === step.subject.listingId
          : ref.instrument === `fred:${instrument}`)) &&
      (step.subject.kind === "listing" || ref.institution === step.subject.institution),
  );
  const rows = wholeField
    ? matching
    : matching.filter(({ ref }) => keys.has(ref.rowId));
  if (!rows.length) throw unavailable();
  const selected = branchSource(step.subject, step.inputs, view, rows);
  if (!selected) throw unavailable();
  return {
    digest: await journeyRowsDigest(rows),
    revision: selected.selection.stamp.revision,
    view: selected.view,
  };
}

export function listingMatches(
  subject: Extract<Selection["subject"], { kind: "listing" }>,
  current: {
    key: string;
    identifier: string;
    ticker: string;
    exchange: unknown;
    provider: string;
  },
) {
  if (
    current.provider !== "fmp" ||
    current.ticker !== subject.symbol ||
    current.exchange !== subject.venue
  )
    return false;
  const { listingId, symbol, venue } = subject;
  return [
    current.key,
    current.identifier,
    JSON.stringify(["fmp", venue, symbol]),
    `fmp:${venue}:${symbol}`,
    `fmp:${symbol}:${venue}`,
    `fmp:symbol:${encodeURIComponent(symbol)}:exchange:${encodeURIComponent(venue)}`,
  ].includes(listingId);
}

async function verifiedListing(step: SavedStep, signal: AbortSignal) {
  const { subject } = step;
  if (subject.kind !== "listing") return;
  const owner = useAuthStore.getState().user;
  const token = () =>
    useAuthStore.getState().user === owner ? owner?.token : undefined;
  const response = await monitorTransport(token).resolve(
    { ...pin, role: "equities", text: subject.symbol, limit: 50 },
    signal,
  );
  const matches = response.candidates.filter(
    (c) => c.kind === "listing" && listingMatches(subject, c),
  );
  if (!token() || matches.length !== 1) throw unavailable();
}

export async function sourceEvidence(
  recipe: SavedTree,
  step: SavedStep,
  scope: AbortController,
): Promise<ReplayEvidence> {
  const access = replayAccess(recipe, step.destination);
  if (!access || (step.id === recipe.rootId && !access.originAvailable))
    throw unavailable();
  const originData =
    step.id === recipe.rootId ? await freshOrigin(recipe, scope.signal) : undefined;
  if (step.id === recipe.rootId && !originData) throw unavailable();
  if (
    step.destination === "qopenbb_market_monitor" &&
    recipe.source.widget === step.destination
  ) {
    const slot = monitorSlot(originData, recipe.origin.tab);
    if (!slot || slot.active.widget_id !== recipe.origin.widget) throw unavailable();
    const parent = {
      ...contextFromSaved(slot.state, recipe.source.role),
      generation: 1,
    };
    const { replayMonitor } = await import("~/components/Widgets/Monitor/Tables");
    const frame = await replayMonitor(recipe.source, parent, scope);
    const current = await selectedEvidence(step, frame.selection, false);
    if (
      !(await frame.research.authorize(
        "dated-evidence",
        current.view.rows,
        scope.signal,
      ))
    )
      throw unavailable();
    return current;
  }
  if (
    step.id === recipe.rootId &&
    recipe.source.widget === "economy_fred_series_fred_obb" &&
    new URL(access.source.url, window.location.origin).href.replace(/\/$/, "") ===
      window.location.origin + "/data" &&
    !access.source.endpointHeaders?.length
  ) {
    const definition = access.context.catalog.find((d) => d.id === fred);
    if (!definition?.available || !validDefinition(fred, definition))
      throw unavailable();
    const { acquire, fredSelection } = await import("../fredExploration");
    const currentDefinition = () =>
      replayAccess(recipe, fred)?.context.catalog.find((d) => d.id === fred);
    if (!isEqual(currentDefinition(), definition)) throw unavailable();
    const evidence = await acquire(recipe.source, scope.signal);
    if (!isEqual(currentDefinition(), definition)) throw unavailable();
    const view = fredSelection(
      evidence,
      step.field,
      evidence.originalRows.map((_, i) => i),
    );
    if (!view) throw unavailable();
    return selectedEvidence(step, view, false);
  }
  if (step.id === recipe.rootId && !isNative(step.destination)) {
    await verifiedListing(step, scope.signal);
    const { tableOrigin } = await import("./journeyReplayTable");
    return selectedEvidence(
      step,
      await tableOrigin(access.source, step, scope.signal),
      false,
    );
  }
  if (!isNative(step.destination) || step.inputs.cutoff) throw unavailable();
  return nativeEvidence(recipe, step, access, scope);
}

async function nativeEvidence(
  recipe: SavedTree,
  step: SavedStep,
  access: NonNullable<ReturnType<typeof replayAccess>>,
  scope: AbortController,
) {
  await verifiedListing(step, scope.signal);
  const { context } = access;
  const source = savedSelection(step);
  const transfer = createTransfer(() => context);
  const choice = transfer
    .discover(source)
    .find((c) => c.destination === step.destination);
  const def = context.catalog.find((d) => d.id === step.destination);
  if (!choice || !def) throw unavailable();
  const names = def.parameters.map((p) => p.name);
  const edits: Inputs = Object.fromEntries(
    Object.entries(step.inputs).filter(
      ([k]) => names.includes(k) || (k === "window" && names.includes("start_date")),
    ),
  );
  const preview = transfer.preview(source, choice, edits);
  const confirmed = preview.ok && transfer.confirm(preview.value);
  if (!confirmed || !confirmed.ok) throw unavailable();
  const plan = confirmed.value;
  const read = () => {
    const live = replayAccess(recipe, step.destination);
    if (
      !live ||
      !isEqual(live.context, context) ||
      (step.id === recipe.rootId && !live.originAvailable)
    )
      return;
    return checkedBinding({ plan, opening: source, ...live, stepId: step.id });
  };
  const receipt = await readDestination(plan, read, scope.signal);
  const binding = read();
  if (!binding) throw unavailable();
  if (receipt.status === "documents")
    return {
      binding,
      receipt,
      digest: await journeyNewsDigest(receipt.documents),
      revision: receipt.revision,
    };
  if (receipt.status !== "numeric") throw unavailable();
  const current = await selectedEvidence(step, receipt.view, step.id !== recipe.rootId);
  return { ...current, binding, receipt };
}
