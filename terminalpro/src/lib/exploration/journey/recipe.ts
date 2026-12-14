import isEqual from "lodash.isequal";
import { z } from "zod";
import { seriesKey } from "../alignment";
import { origin, source } from "../recipe";
import { fingerprint } from "../recipeFields";
import type { SourceRow } from "../selection";
import { fred, income, isNative, news, price, ratios } from "./mappings";
import { isSelectedChartRow, matchesEvidence } from "./recipeIdentity";
import {
  dataset,
  date,
  digest,
  focus,
  identifier,
  keys,
  label,
  listing,
  revision,
  snapshot,
  stableMonitorMark,
  subject,
  windowSchema,
} from "./recipeKeys";
import type {
  Inputs,
  JourneySaveContext,
  Result,
  SavedStep,
  SavedTree,
  Step,
  Tree,
} from "./types";

export const journeyByteLimit = 16_384;
const invalid = { ok: false, reason: "invalid" } as const;
const destination = z.enum([
  price,
  news,
  income,
  ratios,
  fred,
  "qopenbb_market_monitor",
  "equity_fundamental_balance_fmp_obb",
  "equity_fundamental_cash_fmp_obb",
  "equity_historical_market_cap_fmp_obb",
  "chart-editor",
  "research-chart",
  "dated-evidence",
]);
const inputs = z
  .strictObject({
    window: windowSchema.nullish(),
    cutoff: date.nullish(),
    benchmark: subject.nullish(),
    proxy: listing.nullish(),
    provider: z.enum(["fmp", "fred"]).nullish(),
    // Capture preserves observed frequency (e.g. Daily or annual) as well as native query codes.
    frequency: label.nullish(),
    interval: z.literal("1d").nullish(),
    adjustment: z.literal("splits_only").nullish(),
    basis: label.nullish(),
    unit: label.nullish(),
    currency: z
      .string()
      .regex(/^[A-Z]{3}$/)
      .nullish(),
    scale: z
      .string()
      .max(80)
      .regex(/^\d+(?:\.\d+)?$/)
      .nullish(),
    period: z
      .enum(["annual", "quarter", "fy", "q1", "q2", "q3", "q4", "ttm"])
      .nullish(),
    limit: z.int().positive().max(100000).nullish(),
    page: z.int().min(0).max(99).nullish(),
    ttm: z.literal("exclude").nullish(),
    aggregation_method: z.enum(["avg", "sum", "eop"]).nullish(),
    transform: z
      .enum(["lin", "chg", "ch1", "pch", "pc1", "pca", "cch", "cca", "log"])
      .nullish(),
    use_cache: z.boolean().nullish(),
  })
  .transform(
    (input): Inputs =>
      Object.fromEntries(
        Object.entries(input).filter(([, value]) => value !== undefined),
      ),
  );
const stamp = z.strictObject({
  source: z.enum(["fmp", "FMP", "fred", "FRED"]),
  dataset,
  revision: revision.nullable(),
  coverage: windowSchema,
  cutoff: date.nullable(),
  availableAsOf: date.nullable(),
  digest,
});
const stepSchema = z.strictObject({
  id: identifier,
  parentId: identifier.nullable(),
  preferredChildId: identifier.nullable(),
  destination,
  snapshot,
  subject,
  field: identifier,
  period: windowSchema,
  inputs,
  selectionKeys: keys,
  stamp,
  evidenceFrom: identifier.optional(),
  selectionOrigin: z.enum(["watchlist-row", "table-row", "mark", "range"]),
});
const schema = z.strictObject({
  version: z.literal(2),
  rootId: identifier,
  activeId: identifier,
  origin,
  source,
  steps: z.array(stepSchema).min(1).max(128),
});

function validSettings(step: SavedStep) {
  const { filters, comparison, selectedKeys } = step.snapshot;
  if (!step.selectionKeys.length && step.destination !== news) return false;
  const ids = new Set(step.selectionKeys);
  if (
    !selectedKeys.every(
      (key) => ids.has(key) || isSelectedChartRow(step, key, ids),
    )
  )
    return false;
  const instruments = [step.subject, comparison].flatMap((s) =>
    !s
      ? []
      : s.kind === "listing"
        ? [s.symbol, s.listingId]
        : [s.seriesKey, `fred:${s.seriesKey}`],
  );
  return filters.every(({ column, model }) => {
    if (model.filterType === "number")
      return !["period", "instrument"].includes(column);
    if (column === "period")
      return /^\d{4}(?:-\d\d(?:-\d\d)?)?$/.test(model.filter);
    return (
      column === "instrument" &&
      instruments.some((id) =>
        id.toLowerCase().includes(model.filter.toLowerCase()),
      )
    );
  });
}

function matchesOrigin(root: SavedStep, source: SavedTree["source"]) {
  const subject = root.subject;
  if (root.destination !== source.widget) return false;
  if (source.widget === "qopenbb_market_monitor") {
    const key =
      subject.kind === "listing"
        ? subject.listingId
        : `fred:${subject.seriesKey}`;
    return source.instrument === key;
  }
  if (source.widget === fred) {
    return (
      subject.kind === "series" &&
      root.field === subject.seriesKey &&
      source.symbol.split(",").includes(subject.seriesKey)
    );
  }
  return (
    subject.kind === "listing" &&
    source.symbol === subject.symbol &&
    source.field === root.field
  );
}

function verifiedStep(step: SavedStep, steps: Map<string, SavedStep>) {
  if (!step.evidenceFrom) return matchesEvidence(step);
  const parent = steps.get(step.evidenceFrom);
  return (
    !!parent &&
    parent.id === step.parentId &&
    !parent.evidenceFrom &&
    isNative(step.destination) &&
    !!step.inputs.cutoff &&
    isEqual(parent.stamp, step.stamp) &&
    isEqual(parent.selectionKeys, step.selectionKeys) &&
    isEqual(parent.period, step.period) &&
    parent.field === step.field &&
    (isEqual(parent.subject, step.subject) ||
      isEqual(step.inputs.proxy, step.subject))
  );
}
function validTree(tree: SavedTree) {
  const steps = new Map(tree.steps.map((s) => [s.id, s]));
  const root = steps.get(tree.rootId);
  if (
    !root ||
    root.parentId !== null ||
    !matchesOrigin(root, tree.source) ||
    steps.size !== tree.steps.length ||
    !steps.has(tree.activeId)
  )
    return false;
  const connected = new Set([root.id]);
  for (const step of steps.values()) {
    if (
      !validSettings(step) ||
      !verifiedStep(step, steps) ||
      (step.preferredChildId !== null &&
        steps.get(step.preferredChildId)?.parentId !== step.id)
    )
      return false;
    const visited = new Set<string>();
    let cursor: SavedStep | undefined = step;
    while (cursor && !connected.has(cursor.id)) {
      if (visited.has(cursor.id) || cursor.parentId === null) return false;
      visited.add(cursor.id);
      cursor = steps.get(cursor.parentId);
    }
    if (!cursor) return false;
    for (const id of visited) connected.add(id);
  }
  return true;
}

// Source-defined identifiers are bounded by their own grammars. Credential formats can
// also resemble a valid ID (for example a bearer token in a listing or a JWT in a row key).
const credential =
  /(?:\bBearer\s+|\bBasic\s+[A-Za-z0-9+/]{12,}|eyJ[\w-]{4,}\.[\w-]+\.[\w-]+|(?:gh[pousr]_|github_pat_|sk-(?:live[-_]|proj-)?)[\w-]{12,}|(?:api[_-]?key|session(?:[_-]?id)?|password|access[_-]?token)\s*[:=])/i;

export function decodeJourney(input: unknown): Result<SavedTree> {
  try {
    const json = JSON.stringify(input);
    if (
      !json ||
      json.length > journeyByteLimit ||
      credential.test(json) ||
      new TextEncoder().encode(json).length > journeyByteLimit
    )
      return invalid;
    const parsed = schema.safeParse(input);
    return parsed.success && validTree(parsed.data)
      ? { ok: true, value: parsed.data }
      : invalid;
  } catch {
    return invalid;
  }
}

function persistStep(step: Step, evidenceDigest: string | undefined) {
  const { selection, stamp } = step;
  const { source, dataset, revision, coverage, cutoff, availableAsOf } = stamp;
  const { subject, field, period, inputs } = selection;
  let target = step.snapshot.focus;
  if (target.kind === "mark") {
    const key = stableMonitorMark(target.key);
    if (key) target = { kind: "mark", key };
  }
  // Focus can land on transient result text. Only named controls and structured grid cells travel.
  if (target.kind === "control" && !focus.safeParse(target).success)
    target = { kind: "heading" };
  return {
    id: step.id,
    parentId: step.parentId,
    preferredChildId: step.preferredChildId,
    destination: step.destination,
    subject,
    field,
    period,
    inputs,
    selectionOrigin: selection.origin,
    selectionKeys: selection.rows.map((ref) => ref.rowId),
    stamp: {
      source,
      dataset,
      revision,
      coverage,
      cutoff,
      availableAsOf,
      digest: evidenceDigest,
    },
    snapshot: { ...step.snapshot, focus: target },
  };
}

export function encodeJourney(
  tree: Tree,
  context: JourneySaveContext,
): Result<SavedTree> {
  if (tree.steps.size > 128) return invalid;
  const steps: unknown[] = [];
  for (const [id, step] of tree.steps) {
    if (step.id !== id) return invalid;
    const evidenceFrom = context.holdings?.get(id);
    steps.push({
      ...persistStep(step, context.digests.get(id)),
      ...(evidenceFrom && { evidenceFrom }),
    });
  }
  return decodeJourney({
    version: 2,
    rootId: tree.rootId,
    activeId: tree.activeId,
    origin: context.origin,
    source: context.source,
    steps,
  });
}

export function journeyRowsDigest(rows: readonly SourceRow[]) {
  return fingerprint(
    rows
      .map(({ ref, amount }) =>
        JSON.stringify([
          seriesKey(ref),
          ref.period,
          ref.rowId,
          ref.releaseId ?? null,
          amount,
        ]),
      )
      .sort(),
  );
}

export function journeyNewsDigest(documents: {
  clipped: boolean;
  items: readonly Readonly<Record<string, unknown>>[];
}) {
  // Generation identifies the request, while publication order and document content identify the returned page.
  return fingerprint([
    String(documents.clipped),
    ...documents.items.map((item) =>
      JSON.stringify([
        item.ordinal,
        item.symbol,
        item.date,
        item.title,
        item.source ?? null,
        item.publisher ?? null,
        item.excerpt ?? null,
        item.symbols ?? null,
        item.content_status,
        item.url,
      ]),
    ),
  ]);
}
