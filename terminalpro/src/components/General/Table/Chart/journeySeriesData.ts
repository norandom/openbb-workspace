import { alignSeries, seriesKey } from "~/lib/exploration/alignment";
import {
  reviseSelection,
  type SelectionView,
  type SourceRow,
} from "~/lib/exploration/selection";

export type JourneySeriesChoice = {
  key: string;
  label: string;
  reason?: string;
};

function statementRow(row: SourceRow) {
  const { rowId, period } = row.ref;
  if (!rowId.startsWith("[")) return period;
  try {
    const [dataset, instrument, , day, ordinal] = JSON.parse(rowId);
    return JSON.stringify([dataset, instrument, day, ordinal]);
  } catch {
    return rowId;
  }
}

function candidates(primary: SelectionView, receipt: SelectionView) {
  const first = primary.rows[0]?.ref;
  const sourceRows = new Set(primary.rows.map(statementRow));
  const groups = new Map<string, SourceRow[]>();
  if (!first) return groups;
  for (const row of receipt.rows) {
    const ref = row.ref;
    if (
      ref.source !== first.source ||
      ref.dataset !== first.dataset ||
      ref.instrument !== first.instrument ||
      ref.revision !== first.revision ||
      !sourceRows.has(statementRow(row)) ||
      ref.field === first.field
    )
      continue;
    const key = seriesKey(ref);
    const group = groups.get(key);
    if (group) group.push(row);
    else groups.set(key, [row]);
  }
  return groups;
}

export function compatibleSeries(
  primary: SelectionView,
  receipt: SelectionView,
) {
  const first = primary.rows[0]?.ref;
  const choices = new Map<
    string,
    { choice: JourneySeriesChoice; rows: SourceRow[] }
  >();
  if (!first) return choices;
  for (const [key, rows] of candidates(primary, receipt)) {
    const pair = alignSeries(
      [...primary.rows, ...rows],
      [seriesKey(first), key],
    );
    let reason: string | undefined;
    if (pair.status === "unavailable") reason = pair.reason;
    else if (!pair.sameScale)
      reason = "The units, currency, scale or reporting basis differ.";
    else if (!pair.matched) reason = "No matching observation dates.";
    const ref = rows[0].ref;
    choices.set(key, {
      choice: {
        key,
        label: [ref.field, ref.unit, ref.currency].filter(Boolean).join(" · "),
        reason,
      },
      rows,
    });
  }
  return choices;
}

// The original receipt remains the authority for extra rows. Never synthesize a
// missing observation, or use a saved column key as evidence of entitlement.
export function chartSeriesView(
  primary: SelectionView,
  receipt: SelectionView | undefined,
  axes: readonly string[],
) {
  if (!receipt || !axes.length) return primary;
  const groups = compatibleSeries(primary, receipt);
  const added = axes.flatMap((key) => {
    const group = groups.get(key);
    return group && !group.choice.reason ? group.rows : [];
  });
  if (!added.length) return primary;
  const rows = [...primary.rows, ...added];
  const view = reviseSelection(primary, {
    rows,
    rowIds: rows.map((row) => row.ref.rowId),
    bindings: [
      ...primary.bindings,
      ...added.map(({ ref }) => ({
        markId: ref.rowId,
        refs: [ref] as const,
        method: null,
      })),
    ],
  });
  return view.status === "ready" ? view : primary;
}
