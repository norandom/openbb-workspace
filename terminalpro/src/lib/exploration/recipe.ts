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
const symbol = z.string().regex(/^[A-Za-z0-9._^@+-]{1,48}$/);
// Only registered gallery projections can be replayed against the fixed edition.
export const galleryDatasets = {
  qopenbb_gallery_groupedColumn: "monthly-returns",
  qopenbb_gallery_groupedBar: "monthly-returns",
  qopenbb_gallery_stackedColumn: "revenue-components",
  qopenbb_gallery_normalizedColumn: "revenue-components",
  qopenbb_gallery_stackedBar: "revenue-components",
  qopenbb_gallery_normalizedBar: "revenue-components",
  qopenbb_gallery_stackedLine: "revenue-components",
  qopenbb_gallery_normalizedLine: "revenue-components",
  qopenbb_gallery_stackedArea: "revenue-components",
  qopenbb_gallery_normalizedArea: "revenue-components",
  qopenbb_gallery_pie: "latest-revenue-components",
  qopenbb_gallery_donut: "latest-revenue-components",
  qopenbb_gallery_line: "january-prices",
  qopenbb_gallery_area: "january-prices",
  qopenbb_gallery_scatter: "january-relationships",
  qopenbb_gallery_bubble: "january-relationships",
  qopenbb_gallery_radarLine: "seasonal-revenue",
  qopenbb_gallery_radarArea: "seasonal-revenue",
  qopenbb_gallery_nightingale: "revenue-components",
  qopenbb_gallery_radialColumn: "seasonal-revenue",
  qopenbb_gallery_radialBar: "seasonal-revenue",
  qopenbb_gallery_boxPlot: "daily-returns",
  qopenbb_gallery_histogram: "daily-returns",
  qopenbb_gallery_rangeBar: "daily-returns",
  qopenbb_gallery_rangeArea: "daily-returns",
  qopenbb_gallery_treemap: "revenue-hierarchy",
  qopenbb_gallery_sunburst: "revenue-hierarchy",
  qopenbb_gallery_heatmap: "monthly-returns",
  qopenbb_gallery_sankey: "revenue-flow",
  qopenbb_gallery_waterfall: "income-bridge",
  qopenbb_gallery_funnel: "income-levels",
  qopenbb_gallery_coneFunnel: "income-levels",
  qopenbb_gallery_pyramid: "income-levels",
  qopenbb_gallery_columnLineCombo: "income-combinations",
  qopenbb_gallery_areaColumnCombo: "income-combinations",
  qopenbb_gallery_customCombo: "income-combinations",
} as const;
const galleryWidgets = Object.keys(galleryDatasets) as (keyof typeof galleryDatasets)[];
const specialist = z.strictObject({
  widget: z.enum([
    "issuer_annual_review",
    "company_research",
    "events_documents_story",
    "equity_fundamental_income_fmp_obb",
    "equity_fundamental_balance_fmp_obb",
    "equity_fundamental_cash_fmp_obb",
    "equity_price_historical_fmp_obb",
    "equity_historical_market_cap_fmp_obb",
    ...galleryWidgets,
  ]),
  symbol,
  field: z.string().regex(/^[A-Za-z0-9_.-]{1,96}$/),
  edition: z.enum(["historical", "live"]),
  peers: z.array(symbol).min(1).max(64).optional(),
  ...range,
});
export type SpecialistSource = z.infer<typeof specialist>;

function permittedSource(s: SpecialistSource) {
  if (s.widget.startsWith("qopenbb_gallery_") && s.edition !== "historical")
    return false;
  if (s.widget.startsWith("equity_") && s.edition !== "live") return false;
  return (
    !s.peers ||
    (s.widget === "company_research" && new Set(s.peers).size === s.peers.length)
  );
}
export const source = z
  .discriminatedUnion("widget", [
    specialist,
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
  .refine((s) => !("edition" in s) || permittedSource(s))
  .refine((s) => !s.start || !s.end || s.start <= s.end);
export type RecipeSource = z.infer<typeof source>;

export const origin = z.strictObject({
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
    "edition" in source
      ? [source.symbol, ...(source.peers ?? [])]
      : source.widget === "economy_fred_series_fred_obb"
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
