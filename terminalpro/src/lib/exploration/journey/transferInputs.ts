import isEqual from "lodash.isequal";
import {
  accepts,
  fred,
  income,
  news,
  price,
  ratios,
  validDay,
  type InstalledDefinition,
  type NativeId,
  type Parameter,
} from "./mappings";
import type {
  InputChange,
  Inputs,
  Plan,
  Result,
  Selection,
  Subject,
  Window,
} from "./types";

export function validSubject(subject: Subject) {
  if (subject.kind === "listing")
    return (
      subject.provider === "fmp" &&
      typeof subject.symbol === "string" &&
      /^[A-Za-z0-9._^@+-]{1,50}$/.test(subject.symbol) &&
      typeof subject.venue === "string" &&
      !!subject.venue.trim() &&
      typeof subject.listingId === "string" &&
      !!subject.listingId.trim()
    );
  return (
    subject.kind === "series" &&
    typeof subject.seriesKey === "string" &&
    typeof subject.institution === "string" &&
    !!subject.institution.trim() &&
    typeof subject.dataset === "string" &&
    !!subject.dataset.trim() &&
    /^[A-Z0-9_]{1,24}$/.test(subject.seriesKey)
  );
}

export function sourceInputs(input: Selection): Inputs {
  return {
    ...input.inputs,
    window:
      input.inputs.window === undefined ? input.period : input.inputs.window,
    cutoff: input.stamp.cutoff ?? input.inputs.cutoff ?? null,
  };
}

function changeList(
  source: Selection,
  after: Inputs,
  subject: Subject,
  field: string | null,
) {
  const before = {
    ...sourceInputs(source),
    subject: source.subject,
    field: source.field,
  };
  const proposed = { ...after, subject, field };
  const keys = new Set([
    ...Object.keys(before),
    ...Object.keys(proposed),
  ] as (keyof typeof before)[]);
  return Array.from(keys, (key) => {
    const a = before[key] ?? null,
      b = proposed[key] ?? null;
    const disposition = isEqual(a, b)
      ? "retained"
      : b === null
        ? "dropped"
        : a === null
          ? "defaulted"
          : "changed";
    return { key, before: a, after: b, disposition } as InputChange;
  });
}

function dateWindow(
  requested: Window | null | undefined,
  params: readonly Parameter[],
  id: NativeId,
): Result<Window> {
  const day = (name: string, selected: string | null | undefined) =>
    selected ?? params.find((p) => p.name === name)?.defaultValue ?? null;
  let start = day("start_date", requested?.start);
  const end = day("end_date", requested?.end);
  if (
    (start !== null && !validDay(start)) ||
    (end !== null && !validDay(end)) ||
    (start && end && start > end)
  )
    return { ok: false, reason: "invalid" };
  if (id === news && start && end) {
    // Company Documents accepts at most 31 inclusive publication dates.
    const earliest = new Date(Date.parse(end) - 30 * 86400000)
      .toISOString()
      .slice(0, 10);
    if (start < earliest) start = earliest;
  }
  return { ok: true, value: { start, end } };
}

type Control = Exclude<
  keyof Inputs,
  | "window"
  | "proxy"
  | "cutoff"
  | "benchmark"
  | "unit"
  | "scale"
  | "basis"
  | "currency"
>;

function previousValue(key: Control, source: Selection, id: NativeId) {
  if (key === "limit" && source.inputs.period && id !== income && id !== ratios)
    return undefined;
  if (
    key === "limit" &&
    (id === income || id === ratios) &&
    !source.inputs.period
  )
    return undefined;
  return source.inputs[key];
}

function resolveControls(
  id: NativeId,
  def: InstalledDefinition,
  source: Selection,
  edits: Inputs,
) {
  const values: Partial<Record<Control, Parameter["defaultValue"]>> = {};
  const missing: (keyof Inputs)[] = [];
  for (const p of def.parameters) {
    if (["symbol", "start_date", "end_date"].includes(p.name)) continue;
    const key = p.name as Control;
    const explicit = Object.hasOwn(edits, key);
    const selected = explicit ? edits[key] : previousValue(key, source, id);
    if (explicit && !accepts(p, selected, id)) return null;
    const effective =
      selected != null && accepts(p, selected, id) ? selected : p.defaultValue;
    if (
      effective === null &&
      (p.required || (key === "limit" && (id === income || id === ratios)))
    )
      missing.push(key);
    values[key] = effective;
  }
  return { values: values as Inputs, missing };
}

function selectedField(
  id: NativeId,
  definition: InstalledDefinition,
  source: Selection,
) {
  if (id === fred) return source.field;
  const fields = definition.fields ?? [];
  if (fields.includes(source.field) && source.subject.kind === "listing")
    return source.field;
  if (id === income && fields.includes("revenue")) return "revenue";
  if (id === price && fields.includes("close")) return "close";
  return null;
}

function measurement(
  source: Selection,
  id: NativeId,
  field: string | null,
  values: Inputs,
) {
  if (field !== source.field || !field) return {};
  const previous = source.inputs;
  const fiscal =
    (id === income || id === ratios) &&
    previous.period != null &&
    values.period === previous.period &&
    previous.ttm === values.ttm &&
    (id === income
      ? ["income", income, "equity.fundamental.income"]
      : ["ratios", ratios, "equity.fundamental.ratios"]
    ).includes(source.stamp.dataset);
  const prices =
    id === price &&
    ["prices", price, "equity.price.historical"].includes(
      source.stamp.dataset,
    ) &&
    previous.interval === values.interval &&
    previous.adjustment === values.adjustment;
  const sameSeries =
    id === fred &&
    source.subject.kind === "series" &&
    (previous.transform ?? null) === values.transform &&
    (previous.frequency ?? null) === values.frequency &&
    (previous.aggregation_method ?? "eop") === values.aggregation_method;
  if (!fiscal && !prices && !sameSeries) return {};
  return Object.fromEntries(
    ["basis", "currency", "unit", "scale"]
      .filter((k) => Object.hasOwn(previous, k))
      .map((k) => [k, previous[k as keyof Inputs]]),
  );
}

export function nativePlan(
  source: Selection,
  id: NativeId,
  def: InstalledDefinition,
  edits: Inputs,
  accessRevision: string,
): Result<Plan> {
  const usesDates = def.parameters.some((p) => p.name === "start_date");
  const needsProxy = id !== fred && source.subject.kind === "series";
  const editKeys = new Set([
    ...def.parameters
      .map((p) => p.name)
      .filter((name) => !["symbol", "start_date", "end_date"].includes(name)),
    ...(usesDates ? ["window"] : []),
    ...(needsProxy ? ["proxy"] : []),
  ]);
  if (Object.keys(edits).some((k) => !editKeys.has(k)))
    return { ok: false, reason: "invalid" };
  if (
    edits.proxy &&
    (edits.proxy.kind !== "listing" || !validSubject(edits.proxy))
  )
    return { ok: false, reason: "invalid" };
  const controls = resolveControls(id, def, source, edits);
  if (!controls) return { ok: false, reason: "incompatible" };
  const before = sourceInputs(source);
  const subject = needsProxy && edits.proxy ? edits.proxy : source.subject;
  if (needsProxy && !edits.proxy) controls.missing.push("proxy");
  const symbol =
    subject.kind === "listing" ? subject.symbol : subject.seriesKey;
  if (
    (!needsProxy || edits.proxy) &&
    !accepts(def.parameters.find((p) => p.name === "symbol")!, symbol, id)
  )
    return { ok: false, reason: "incompatible" };
  const field = selectedField(id, def, source);
  const inputs = {
    ...measurement(source, id, field, controls.values),
    ...controls.values,
    cutoff: before.cutoff ?? null,
  };
  if (needsProxy) Object.assign(inputs, { proxy: edits.proxy ?? null });
  if (usesDates) {
    const window = dateWindow(
      edits.window === undefined ? before.window : edits.window,
      def.parameters,
      id,
    );
    if (!window.ok) return window;
    Object.assign(inputs, { window: window.value });
    const { start, end } = window.value;
    if (
      (id === news && !!start !== !!end) ||
      def.parameters.some(
        (p) =>
          p.required &&
          ((p.name === "start_date" && !start) ||
            (p.name === "end_date" && !end)),
      )
    )
      controls.missing.push("window");
    if (
      def.parameters.some(
        (p) =>
          (p.name === "start_date" && !accepts(p, start, id)) ||
          (p.name === "end_date" && !accepts(p, end, id)),
      )
    )
      return { ok: false, reason: "incompatible" };
  }
  return {
    ok: true,
    value: {
      destination: id,
      source,
      subject,
      field,
      inputs,
      changes: changeList(source, inputs, subject, field),
      missing: controls.missing,
      acquisition: "request",
      definitionRevision: def.revision,
      accessRevision,
    },
  };
}

export function reusePlan(
  source: Selection,
  destination: Plan["destination"],
  accessRevision: string,
): Plan {
  const inputs = sourceInputs(source);
  return {
    source,
    destination,
    subject: source.subject,
    field: source.field,
    inputs,
    changes: changeList(source, inputs, source.subject, source.field),
    acquisition: "reuse",
    missing: [],
    definitionRevision: null,
    accessRevision,
  };
}
