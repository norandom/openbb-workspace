import type { GridApi } from "ag-grid-community";
import type { SourceRow } from "~/lib/exploration/selection";
import { evidenceLink } from "~/lib/exploration/specialist";
import type { nativeEdition } from "./nativeEdition";

type Edition = NonNullable<ReturnType<typeof nativeEdition>>;
type Row = Record<string, unknown>;

export function fieldNames(edition: Edition) {
  if (edition.kind === "market") return [edition.field];
  if (edition.kind === "income")
    return Object.entries(edition.meta.fields ?? {})
      .filter(([, v]) => v.unit && v.scale)
      .map(([field]) => field);
  return edition.meta.columns.filter((c) => c.type === "number").map((c) => c.field);
}

function incomeIdentity(
  edition: Extract<Edition, { kind: "income" }>,
  row: Row,
  i: number,
  field: string,
) {
  const meta = edition.meta.fields[field];
  const statement = edition.provenance[i];
  const currency = meta.currency_field ? row[meta.currency_field] : meta.currency;
  if (
    !meta.unit ||
    !meta.scale ||
    (statement.flow_coverage === "unknown" && !statement.requested_frequency) ||
    (meta.currency_field && typeof currency !== "string")
  )
    return;
  return {
    instrument: edition.symbol,
    dataset: edition.meta.dataset,
    period: statement.period_end,
    // A requested period never qualifies a flow for alignment or annualization.
    basis:
      edition.meta.dataset === "equity/fundamental/balance"
        ? "Balance at period end"
        : statement.flow_coverage === "unknown"
          ? `${statement.requested_frequency} requested · flow coverage unknown`
          : statement.flow_coverage,
    ...(statement.flow_coverage === "unknown"
      ? {}
      : { frequency: statement.flow_coverage }),
    unit: meta.unit,
    currency: typeof currency === "string" ? currency : null,
    scale: String(meta.scale),
    ordinal: statement.source_ordinal,
  };
}

function marketIdentity(
  edition: Extract<Edition, { kind: "market" }>,
  row: Row,
  i: number,
  field: string,
) {
  const meta = edition.meta.fields[field];
  if (
    field !== edition.field ||
    !meta?.unit ||
    !meta.scale ||
    typeof row.date !== "string"
  )
    return;
  const currency = meta.currency_field ? row[meta.currency_field] : meta.currency;
  if (meta.currency_field && typeof currency !== "string") return;
  return {
    instrument: edition.symbol,
    dataset: edition.meta.dataset,
    period: row.date,
    basis: [meta.definition, ...(!currency ? ["currency unknown"] : [])].join(" · "),
    ...(meta.effective_frequency ? { frequency: meta.effective_frequency } : {}),
    unit: meta.unit,
    currency: typeof currency === "string" ? currency : null,
    scale: String(meta.scale),
    ordinal: i,
  };
}

function galleryIdentity(
  edition: Extract<Edition, { kind: "gallery" }>,
  row: Row,
  i: number,
  field: string,
) {
  const { id, sourceIds, columns, transformation, observationStart, observationEnd } =
    edition.meta;
  const price = id === "january-prices";
  const instrument = price ? field : row.symbol;
  const unit = columns.find((c) => c.field === field)?.unit;
  if (!price && (id !== "daily-returns" || field !== "dailyReturnPct")) return;
  if (
    unit !== (price ? "USD/share" : "percent") ||
    typeof instrument !== "string" ||
    !sourceIds.includes(`fmp-prices-${instrument}`)
  )
    return;
  if (
    typeof row.date !== "string" ||
    row.date < observationStart ||
    row.date > observationEnd
  )
    return;
  return {
    instrument,
    dataset: id,
    period: row.date,
    basis: transformation,
    unit,
    currency: price ? "USD" : null,
    scale: "1",
    ordinal: i,
    frequency: "Daily",
  };
}
export function sourceRow(
  edition: Edition,
  row: Row,
  i: number,
  field: string,
): SourceRow | undefined {
  const amount = row[field];
  if (typeof amount !== "number" && typeof amount !== "string") return;
  const identity =
    edition.kind === "income"
      ? incomeIdentity(edition, row, i, field)
      : edition.kind === "market"
        ? marketIdentity(edition, row, i, field)
        : galleryIdentity(edition, row, i, field);
  if (!identity) return;
  const { ordinal, period, ...attrs } = identity;
  if (!period) return;
  const rowId = JSON.stringify([
    attrs.dataset,
    attrs.instrument,
    field,
    period,
    ordinal,
  ]);
  const ref = {
    ...attrs,
    period,
    field,
    rowId,
    source: "FMP",
    revision: edition.revision,
  };
  return { ref, amount: String(amount), sourceLink: evidenceLink(ref) };
}

export function visibleIndices(api: GridApi, rows: readonly Row[], field: string) {
  const result: number[] = [];
  const selected = api.getSelectedNodes().length > 0;
  let matched = true;
  api.forEachNodeAfterFilterAndSort((node) => {
    if (selected && !node.isSelected()) return;
    const i = node.sourceRowIndex;
    const original = rows[i];
    const date = original && ("period_ending" in original ? "period_ending" : "date");
    if (
      !date ||
      !node.data ||
      original[date] !== node.data[date] ||
      original[field] !== node.data[field] ||
      original.symbol !== node.data.symbol
    )
      matched = false;
    result.push(i);
  });
  return matched ? result : [];
}

export function comparisonMeasures(
  edition: Edition,
  original: readonly Row[],
  primary: readonly SourceRow[],
  fields: string[],
  indices: number[],
) {
  if (edition.kind !== "income") return primary;
  const first = primary[0].ref;
  const result = [...primary];
  for (const field of fields) {
    if (field === first.field) continue;
    const series = indices.map((i) => sourceRow(edition, original[i], i, field));
    if (
      series.every(
        (row): row is SourceRow =>
          !!row &&
          row.ref.unit === first.unit &&
          row.ref.scale === first.scale &&
          row.ref.currency === first.currency &&
          row.ref.basis === first.basis,
      )
    )
      result.push(...series);
  }
  return result;
}

export function selectNative(
  edition: Edition,
  original: readonly Row[],
  rows: (SourceRow | undefined)[],
  fields: string[],
  indices: number[],
  saved?: { symbol: string; start: string; end: string },
) {
  const included = rows.filter(
    (row): row is SourceRow =>
      !!row &&
      (!saved ||
        (row.ref.instrument === saved.symbol &&
          row.ref.period >= saved.start &&
          row.ref.period <= saved.end)),
  );
  const chosen = indices.filter(
    (i) =>
      !saved ||
      (String(original[i].period_ending) >= saved.start &&
        String(original[i].period_ending) <= saved.end),
  );
  const measures = !included.length
    ? []
    : comparisonMeasures(edition, original, included, fields, chosen);
  return { included, measures };
}

export function incompatible(included: SourceRow[]) {
  return included.some(
    ({ ref }) =>
      ref.instrument !== included[0].ref.instrument ||
      ref.basis !== included[0].ref.basis ||
      ref.currency !== included[0].ref.currency,
  );
}
