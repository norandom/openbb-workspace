import { z } from "zod";

export const FRED_WIDGET = "economy_fred_series_fred_obb";
export const PERSONAL_WIDGET = "qopenbb_personal_investigation";

const day = z.iso.date();
const digest = z.string().regex(/^[a-f0-9]{64}$/);
const token = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/);
const monitorId = z
  .string()
  .regex(/^(?:fred|fmp):[A-Za-z0-9._^@+-]+(?::[A-Za-z0-9._^@+-]+){0,4}$/)
  .max(128);
const range = {
  start: day,
  end: day,
  cutoff: day.or(z.iso.datetime({ offset: true })),
};
export const source = z
  .discriminatedUnion("widget", [
    z.strictObject({
      widget: z.literal(FRED_WIDGET),
      symbol: z.string().regex(/^[A-Z0-9_]{1,24}(?:,[A-Z0-9_]{1,24}){0,15}$/),
      ...range,
      start: day.nullable(),
      end: day.nullable(),
      frequency: z
        .enum([
          "a",
          "q",
          "m",
          "w",
          "d",
          "wef",
          "weth",
          "wew",
          "wetu",
          "wem",
          "wesu",
          "wesa",
          "bwew",
          "bwem",
        ])
        .nullish(),
      aggregation_method: z.enum(["avg", "sum", "eop"]).nullish(),
      transform: z
        .enum(["lin", "chg", "ch1", "pch", "pc1", "pca", "cch", "cca", "log"])
        .nullish(),
      limit: z.int().positive().max(100000).optional(),
    }),
    z.strictObject({
      widget: z.literal("qopenbb_market_monitor"),
      role: z.enum(["macro", "equities", "commodities"]),
      instrument: monitorId,
      comparison: monitorId.nullable(),
      ...range,
    }),
  ])
  .refine((s) => !s.start || !s.end || s.start <= s.end);
export type RecipeSource = z.infer<typeof source>;

const origin = z.strictObject({
  dashboard: z.uuid(),
  tab: z.string().regex(/^[A-Za-z0-9 _-]{0,128}$/),
  widget: token,
});
const coverage = z.strictObject({
  digest,
  count: z.int().positive(),
  start: day,
  end: day,
});
const family = z.enum([
  "line",
  "area",
  "stackedArea",
  "normalizedArea",
  "groupedBar",
  "stackedBar",
  "normalizedBar",
  "groupedColumn",
  "stackedColumn",
  "normalizedColumn",
  "scatter",
  "bubble",
  "heatmap",
  "pie",
  "donut",
  "histogram",
  "boxPlot",
  "rangeBar",
  "rangeArea",
  "waterfall",
  "radarLine",
  "radarArea",
  "nightingale",
  "treemap",
  "sunburst",
  "sankey",
  "funnel",
  "pyramid",
  "columnLineCombo",
  "areaColumnCombo",
  "customCombo",
]);
const column = z.union([z.enum(["period", "instrument"]), digest]);
const filter = z.discriminatedUnion("filterType", [
  z.strictObject({
    filterType: z.literal("number"),
    type: z.enum([
      "equals",
      "notEqual",
      "lessThan",
      "lessThanOrEqual",
      "greaterThan",
      "greaterThanOrEqual",
      "inRange",
    ]),
    filter: z.number(),
    filterTo: z.number().nullish(),
  }),
  z.strictObject({
    filterType: z.literal("text"),
    type: z.enum([
      "equals",
      "notEqual",
      "contains",
      "notContains",
      "startsWith",
      "endsWith",
    ]),
    filter: z.string().regex(/^[A-Za-z0-9._:^@+-]{1,128}$/),
  }),
]);
export const recipeChart = z.strictObject({
  family,
  columns: z.array(column).min(1).max(32),
  filters: z.array(z.strictObject({ column, model: filter })).max(32),
});
export type RecipeChart = z.infer<typeof recipeChart>;
function validFilters(chart: RecipeChart, source: RecipeSource) {
  const instruments =
    source.widget === "economy_fred_series_fred_obb"
      ? source.symbol.split(",")
      : [source.instrument, source.comparison ?? ""];
  return chart.filters.every(({ column, model }) => {
    if (model.filterType === "number") return digest.safeParse(column).success;
    if (column === "period") return /^\d{4}(?:-\d\d(?:-\d\d)?)?$/.test(model.filter);
    return (
      column === "instrument" &&
      instruments.some((id) => id.toLowerCase().includes(model.filter.toLowerCase()))
    );
  });
}
const schema = z
  .strictObject({
    version: z.literal(1),
    origin,
    source,
    coverage,
    chart: recipeChart,
  })
  .refine(
    ({ chart, source }) =>
      validFilters(chart, source) &&
      new Set(chart.columns).size === chart.columns.length &&
      new Set(chart.filters.map((f) => f.column)).size === chart.filters.length,
  );
export type InvestigationRecipe = z.infer<typeof schema>;

export function readRecipe(input: unknown): InvestigationRecipe {
  if (input && typeof input === "object" && "version" in input && input.version !== 1)
    throw new Error(
      "Unsupported version of this investigation. The original copy is preserved.",
    );
  const result = schema.safeParse(input);
  if (!result.success)
    throw new Error("This investigation contains unsupported settings.");
  return result.data;
}
