import { expect, it } from "vitest";
import { readRecipe } from "~/lib/exploration/recipe";

const recipe = {
  version: 1,
  origin: {
    dashboard: "c920734a-09ff-426f-991f-11daf4c60724",
    tab: "Search",
    widget: "fred-widget",
  },
  source: {
    widget: "economy_fred_series_fred_obb",
    symbol: "RPI,PCE",
    start: "2024-01-01",
    end: "2024-03-01",
    cutoff: "2024-03-02T00:00:00Z",
  },
  coverage: {
    digest: "a".repeat(64),
    count: 2,
    start: "2024-02-01",
    end: "2024-03-01",
  },
  chart: { family: "line", columns: ["period", "a".repeat(64)], filters: [] },
};

it("accepts a versioned settings-only source recipe", () => {
  expect(readRecipe(recipe)).toEqual(recipe);
});
it("preserves unknown versions and rejects extra keys, URLs and row selectors", () => {
  expect(() => readRecipe({ ...recipe, version: 9 })).toThrow(/unsupported version/i);
  for (const bad of [
    { ...recipe, rows: [] },
    { ...recipe, source: { ...recipe.source, symbol: "https://invalid" } },
    { ...recipe, chart: { ...recipe.chart, columns: ["rowId"] } },
    {
      ...recipe,
      chart: {
        ...recipe.chart,
        filters: [{ column: "rowId", filter: { type: "equals", filter: "raw-id" } }],
      },
    },
  ])
    expect(() => readRecipe(bad)).toThrow();
});

it("rebinds saved series after an edition change and rejects missing fields", async () => {
  const { createSelection } = await import("~/lib/exploration/selection");
  const { seriesKey } = await import("~/lib/exploration/alignment");
  const { captureChart, restoreChart, recipeFields } = await import(
    "~/lib/exploration/recipeFields"
  );
  const { explorationFixtures } = await import("./fixtures");
  function project(revision: string, instrument?: string) {
    const rows = explorationFixtures.dated.rows.map((row) => ({
      ...row,
      ref: { ...row.ref, revision, instrument: instrument ?? row.ref.instrument },
    }));
    const result = createSelection({
      revision,
      rows,
      rowIds: rows.map((r) => r.ref.rowId),
      bindings: [],
    });
    if (result.status !== "ready") throw new Error(result.reason);
    return result;
  }
  const first = project("edition-a");
  const prior = await recipeFields(first);
  const key = seriesKey(first.rows[0].ref);
  const editor = {
    family: "scatter",
    columns: ["period", key],
    filters: { [key]: { filterType: "number", type: "greaterThan", filter: 1.84 } },
  };
  const chart = captureChart(editor, prior.ids);
  const saved = readRecipe({ ...recipe, chart, coverage: prior.coverage });
  const current = project("edition-b");
  const next = await recipeFields(current);
  const nextKey = seriesKey(current.rows[0].ref);
  expect(next.coverage.digest).not.toEqual(saved.coverage.digest);
  expect(JSON.stringify(saved)).not.toMatch(/yield:|source\.example|edition-a/);
  expect(restoreChart(saved, next.ids)).toEqual({
    ...editor,
    columns: ["period", nextKey],
    filters: { [nextKey]: editor.filters[key] },
  });
  const missing = await recipeFields(project("edition-c", "OTHER"));
  expect(() => restoreChart(saved, missing.ids)).toThrow(/missing/);
});

it("only saves instrument filter text from the requested instruments", () => {
  function filter(value: string) {
    return {
      ...recipe,
      chart: {
        ...recipe.chart,
        filters: [
          {
            column: "instrument",
            model: { filterType: "text", type: "contains", filter: value },
          },
        ],
      },
    };
  }
  expect(readRecipe(filter("PC")).chart.filters).toHaveLength(1);
  expect(() => readRecipe(filter("unrelated-secret"))).toThrow(/unsupported settings/);
  expect(() => readRecipe(filter("https://elsewhere"))).toThrow();
});

it.each([
  "equity_fundamental_income_fmp_obb",
  "equity_fundamental_balance_fmp_obb",
  "equity_fundamental_cash_fmp_obb",
  "equity_price_historical_fmp_obb",
  "equity_historical_market_cap_fmp_obb",
])("reopens the installed live source %s with its saved editor settings", (widget) => {
  const source = {
    ...recipe.source,
    widget,
    symbol: "MSFT",
    field: "selected",
    edition: "live",
  };
  const saved = { ...recipe, source };
  expect(readRecipe(saved)).toEqual(saved);
  expect(() =>
    readRecipe({ ...saved, source: { ...source, edition: "historical" } }),
  ).toThrow();
});
