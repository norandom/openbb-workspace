import { seriesKey } from "./alignment";
import { type InvestigationRecipe, type RecipeChart, recipeChart } from "./recipe";
import type { SelectionView } from "./selection";

export async function fingerprint(value: unknown) {
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  const result = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(result), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
}

export async function recipeFields(view: SelectionView) {
  const identities = new Map<string, string>();
  const editions: string[] = [];
  const dates: string[] = [];
  for (const { ref, amount } of view.rows) {
    const key = seriesKey(ref);
    if (!identities.has(key)) identities.set(key, seriesKey({ ...ref, revision: "" }));
    editions.push(JSON.stringify([key, ref.period, ref.rowId, amount]));
    dates.push(ref.period);
  }
  dates.sort();
  const ids = await Promise.all(
    [...identities].map(
      async ([raw, identity]) => [raw, await fingerprint(identity)] as const,
    ),
  );
  ids.push(["period", "period"], ["instrument", "instrument"]);
  const coverage = {
    digest: await fingerprint(editions.sort()),
    count: dates.length,
    start: dates[0],
    end: dates.at(-1)!,
  };
  return { ids: new Map(ids), coverage };
}

export type EditorCapture = {
  family: RecipeChart["family"];
  columns: string[];
  filters: Record<string, unknown>;
};

export function captureChart(
  { family, columns, filters }: Omit<EditorCapture, "family"> & { family: string },
  ids: Map<string, string>,
): RecipeChart {
  const mapped = {
    family,
    columns: columns.map((key) => ids.get(key)),
    filters: Object.entries(filters).map(([key, model]) => ({
      column: ids.get(key),
      model,
    })),
  };
  const result = recipeChart.safeParse(mapped);
  if (!result.success)
    throw new Error(
      "This chart or filter cannot be saved. Use a dated period filter or a numeric series filter.",
    );
  return result.data;
}

export function restoreChart(
  recipe: InvestigationRecipe,
  ids: Map<string, string>,
): EditorCapture {
  const names = new Map([...ids].map(([key, id]) => [id, key]));
  function resolve(id: string) {
    const key = names.get(id);
    if (!key || [...ids.values()].filter((value) => value === id).length !== 1)
      throw new Error("A saved field is missing or ambiguous in the current coverage.");
    return key;
  }
  return {
    family: recipe.chart.family,
    columns: recipe.chart.columns.map(resolve),
    filters: Object.fromEntries(
      recipe.chart.filters.map(({ column, model }) => [resolve(column), model]),
    ),
  };
}
