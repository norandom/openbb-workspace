import { z } from "zod";
import { savedMonitor } from "../../monitor/saved";
import { recipeChart } from "../recipe";

export const digest = z.string().regex(/^[a-f0-9]{64}$/);
export const identifier = z.string().regex(/^[A-Za-z0-9_^@+-][\w.^@+-]{0,127}$/);
export const date = z.iso.date().or(z.iso.datetime({ offset: true }));
export const windowSchema = z
  .strictObject({ start: date.nullable(), end: date.nullable() })
  .refine(({ start, end }) => !start || !end || Date.parse(start) <= Date.parse(end));
const provider = z.enum(["FMP", "fmp", "FRED", "fred"]);
export const dataset = z
  .string()
  .max(128)
  .regex(/^[\w.-]+(?:\/[\w.-]+)*$/);
export const label = z
  .string()
  .min(1)
  .max(256)
  .regex(/^[\p{L}\p{N} ()%.,'_+·&/–-]+$/u)
  .refine((v) => !v.includes("//"));
export const instrument = z
  .string()
  .max(160)
  .regex(/^[\w.^@+-]+(?::[\w.^@+-]+){0,5}$/);
export const revision = z.union([date, identifier]);
const ordinal = z.int().nonnegative();
const nativeRow = z.tuple([dataset, instrument, identifier, date, ordinal]);

function structured(schema: z.ZodType, limit: number) {
  return z
    .string()
    .max(limit)
    .refine((raw) => {
      if (!raw.startsWith("[") || raw.length > limit) return false;
      try {
        const parsed = JSON.parse(raw);
        return schema.safeParse(parsed).success && JSON.stringify(parsed) === raw;
      } catch {
        return false;
      }
    });
}

export const rowKey = z.union([instrument, structured(nativeRow, 512)]);
// FMP discovery returns a percent-escaped symbol and exchange. Monitor uses its
// venue-first key and older table fixtures also carry symbol-first qualification.
function sameListing(value: { listingId: string; venue: string; symbol: string }) {
  const { listingId, venue, symbol } = value;
  if (listingId.startsWith("["))
    return listingId === JSON.stringify(["fmp", venue, symbol]);
  if (!listingId.includes(":")) return true;
  const [provider, first, second, ...suffix] = listingId.split(":");
  if (provider !== "fmp") return false;
  if (first === "symbol")
    return (
      decodeURIComponent(second) === symbol &&
      suffix.length === 2 &&
      suffix[0] === "exchange" &&
      decodeURIComponent(suffix[1]) === venue
    );
  return (
    (first === venue && second === symbol) ||
    (!suffix.length && first === symbol && second === venue)
  );
}

export const listing = z
  .strictObject({
    kind: z.literal("listing"),
    provider: z.literal("fmp"),
    symbol: identifier,
    venue: label,
    listingId: z.union([
      instrument,
      z
        .string()
        .max(384)
        .regex(
          /^fmp:symbol:(?:[\w.-]|%[0-9A-F]{2})+:exchange:(?:[\w.-]|%[0-9A-F]{2})+$/,
        ),
      structured(z.tuple([z.literal("fmp"), label, identifier]), 384),
    ]),
  })
  .refine(sameListing);
export const subject = z.discriminatedUnion("kind", [
  listing,
  z.strictObject({
    kind: z.literal("series"),
    institution: label,
    dataset,
    seriesKey: z.string().regex(/^[A-Z0-9_]{1,24}$/),
  }),
]);

// These positions follow seriesKey(). Permit the structured column identity, never an arbitrary JSON value.
const series = structured(
  z.tuple([
    provider,
    dataset,
    instrument,
    identifier,
    label,
    label,
    identifier.nullable(),
    label,
    revision,
    label.nullable(),
    label.nullable(),
  ]),
  1500,
);
const column = z.union([identifier, series]);
const monitorMark = z.tuple([
  z.literal("monitor-mark"),
  savedMonitor.shape.views.def.items[0].shape.view.shape.context,
  instrument,
  date,
  identifier,
  digest,
  z.enum(["native", "million", "billion"]),
]);
const editorMark = z.union([
  z.tuple([z.literal("observation"), rowKey]),
  z.tuple([z.literal("pair"), rowKey, rowKey]),
  z.tuple([z.enum(["first", "last"]), z.array(rowKey).min(1).max(128)]),
  monitorMark,
]);
const gridCell = z.tuple([
  z.literal("gridcell"),
  label.or(identifier),
  ordinal,
  rowKey,
  column,
]);
const control = z.enum([
  "Add data",
  "history-range",
  "Measure",
  "Explore measure",
  "Explore selected observations",
  "Search related analyses",
  "Chart type",
  "Explore chart",
  "Open chart editor",
  "Search destinations",
  "Use reviewed observations",
  "Edit inputs",
  "Save as personal copy",
  "Related analyses",
  "Retry",
  "Apply",
  "Cancel",
  "Back",
  "Close",
  "Return to source",
]);

export const focus = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("heading") }),
  z.strictObject({ kind: z.literal("row"), key: rowKey }),
  z.strictObject({
    kind: z.literal("mark"),
    key: rowKey.or(structured(editorMark, 4096)),
  }),
  z.strictObject({
    kind: z.literal("control"),
    key: control.or(structured(gridCell, 3072)),
  }),
]);

// Monitor's runtime binding also includes an ephemeral generation and evaluation ID.
export function stableMonitorMark(key: string) {
  if (!key.startsWith("[") || key.length > 4096) return;
  try {
    const value = JSON.parse(key);
    if (!Array.isArray(value) || value.length !== 4) return;
    const [, , mark, scale] = value;
    const saved = [
      "monitor-mark",
      mark.scope,
      mark.instrument,
      mark.observed,
      mark.measure,
      mark.revision,
      scale,
    ];
    if (monitorMark.safeParse(saved).success) return JSON.stringify(saved);
  } catch {
    return;
  }
}

const scroll = z.number().finite().min(0).max(1e8);
export const keys = z.array(rowKey).max(1024).refine(unique);
export function unique<T>(xs: readonly T[]) {
  return new Set(xs).size === xs.length;
}
export const snapshot = z
  .strictObject({
    chart: recipeChart.shape.family.nullable(),
    axes: z.strictObject({ x: column.nullable(), y: z.array(column).max(32) }),
    comparison: subject.nullable(),
    filters: z.array(recipeChart.shape.filters.element.extend({ column })).max(32),
    selectedKeys: keys,
    window: windowSchema,
    scroll: z.strictObject({ top: scroll, left: scroll }),
    focus,
  })
  .refine(
    (s) =>
      unique([...(s.axes.x ? [s.axes.x] : []), ...s.axes.y]) &&
      unique(s.filters.map((f) => f.column)),
  );
