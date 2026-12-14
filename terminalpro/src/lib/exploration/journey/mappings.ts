import { z } from "zod";
import type { Definition, DestinationId } from "./types";

export const price = "equity_price_historical_fmp_obb";
export const news = "news_company_fmp_obb";
export const income = "equity_fundamental_income_fmp_obb";
export const ratios = "equity_fundamental_ratios_fmp_obb";
export const fred = "economy_fred_series_fred_obb";
export type NativeId =
  | typeof price
  | typeof news
  | typeof income
  | typeof ratios
  | typeof fred;
export type LocalId = Extract<
  DestinationId,
  "chart-editor" | "research-chart" | "dated-evidence"
>;
export type Grant = Pick<Definition, "available" | "discoverable">;
export type Parameter = Definition["parameters"][number];
const mappings = {
  [price]: [
    "equity/price/historical",
    ["symbol", "start_date", "end_date", "interval", "adjustment", "provider"],
  ],
  [news]: [
    "news/company",
    ["symbol", "start_date", "end_date", "page", "limit", "provider"],
  ],
  [income]: [
    "equity/fundamental/income",
    ["symbol", "period", "limit", "provider"],
  ],
  [ratios]: [
    "equity/fundamental/ratios",
    ["symbol", "period", "limit", "ttm", "provider"],
  ],
  [fred]: [
    "economy/fred_series",
    [
      "symbol",
      "start_date",
      "end_date",
      "frequency",
      "aggregation_method",
      "transform",
      "limit",
      "use_cache",
      "provider",
    ],
  ],
} as const;

export const isNative = (id: string): id is NativeId =>
  Object.hasOwn(mappings, id);
const value = z.union([z.string(), z.number(), z.boolean(), z.null()]);
const widget = z.object({
  widgetId: z.string(),
  name: z.string().min(1),
  endpoint: z.string(),
  type: z.string(),
  data: z.object({
    table: z.object({ columnsDefs: z.array(z.object({ field: z.string() })) }),
  }),
  params: z.array(
    z.object({
      paramName: z.string(),
      type: z.enum(["text", "number", "boolean", "date"]).optional(),
      optional: z.boolean().optional(),
      value: value,
      options: z.array(z.object({ value })).optional(),
    }),
  ),
});
export type InstalledDefinition = Definition & {
  readonly fields?: readonly string[];
};

export function normalizeDefinition(
  id: string,
  raw: unknown,
  revision: string,
  grant: Grant,
): InstalledDefinition | null {
  if (!isNative(id)) return null;
  const parsed = widget.safeParse(raw);
  if (!parsed.success) return null;
  const { widgetId, name, endpoint, type, data, params } = parsed.data;
  if (
    widgetId !== id ||
    endpoint !== `/api/v1/${mappings[id][0]}` ||
    type !== (id === news ? "company_documents" : "table")
  )
    return null;
  if (params.some((p) => !p.type && p.paramName !== "provider")) return null;
  return {
    id,
    title: name,
    revision,
    ...grant,
    fields: data.table.columnsDefs.map((c) => c.field),
    parameters: params.map((p) => ({
      name: p.paramName,
      type: p.type === "text" || !p.type ? "string" : p.type,
      required: p.optional === false,
      defaultValue: p.value,
      allowed: p.options?.length ? p.options.map((o) => o.value) : null,
    })),
  };
}

export function validDay(date: unknown): date is string {
  if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date))
    return false;
  const time = Date.parse(date);
  return (
    Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === date
  );
}

// Only choices whose financial semantics the transfer supports can enter a typed plan.
const controls: Record<string, readonly string[]> = {
  period: ["annual", "quarter", "fy", "q1", "q2", "q3", "q4", "ttm"],
  interval: ["1d"],
  adjustment: ["splits_only"],
  ttm: ["exclude"],
  frequency: [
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
  ],
  aggregation_method: ["avg", "sum", "eop"],
  transform: ["lin", "chg", "ch1", "pch", "pc1", "pca", "cch", "cca", "log"],
};
export function accepts(param: Parameter, v: unknown, id: NativeId) {
  if (v === null) return true;
  if (param.allowed && !param.allowed.includes(v as Parameter["defaultValue"]))
    return false;
  if (
    controls[param.name] &&
    (typeof v !== "string" || !controls[param.name].includes(v))
  )
    return false;
  if (
    param.name === "period" &&
    id === ratios &&
    !["annual", "quarter"].includes(String(v))
  )
    return false;
  if (param.name === "provider") return v === (id === fred ? "fred" : "fmp");
  if (param.type === "number") {
    const min = param.name === "page" ? 0 : 1;
    const max =
      param.name === "page"
        ? 99
        : id === news
          ? 50
          : id === ratios
            ? 1000
            : id === fred
              ? 100000
              : Infinity;
    return (
      typeof v === "number" && Number.isSafeInteger(v) && v >= min && v <= max
    );
  }
  return param.type === "date" ? validDay(v) : typeof v === param.type;
}

function controlType(name: string): Parameter["type"] {
  if (name.endsWith("_date")) return "date";
  if (name === "page" || name === "limit") return "number";
  return name === "use_cache" ? "boolean" : "string";
}

export function validDefinition(id: NativeId, def: Definition) {
  const names: readonly string[] = mappings[id][1];
  const actual = new Set(def.parameters.map((p) => p.name));
  return (
    !!def.revision &&
    def.parameters.length === names.length &&
    names.every((name) => actual.has(name)) &&
    def.parameters.every(
      (p) =>
        p.type === controlType(p.name) &&
        (!(p.name in controls) || !!p.allowed?.length) &&
        (p.allowed === null ||
          p.allowed.every((v) => accepts({ ...p, allowed: null }, v, id))) &&
        accepts(p, p.defaultValue, id) &&
        (p.name !== "provider" || p.defaultValue !== null),
    )
  );
}
