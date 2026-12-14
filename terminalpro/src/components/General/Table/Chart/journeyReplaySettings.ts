import { seriesKey } from "~/lib/exploration/alignment";
import type { Snapshot } from "~/lib/exploration/journey/types";
import type { SelectionView } from "~/lib/exploration/selection";

function coordinates(key: string): unknown[] | undefined {
  if (!key.startsWith("[")) return;
  try {
    const value: unknown = JSON.parse(key);
    if (Array.isArray(value)) return value;
  } catch {
    // Focus can move onto a transient control between visits.
  }
}
function seriesIdentity(key: string) {
  const fields = coordinates(key);
  if (fields?.length !== 11) return;
  // seriesKey includes edition in position 8. Every other financial dimension must match.
  return JSON.stringify([...fields.slice(0, 8), ...fields.slice(9)]);
}

export function replaySettings(
  snapshot: Snapshot,
  view: SelectionView,
): Snapshot | undefined {
  const keys = new Set(view.rows.map((r) => seriesKey(r.ref)));
  const byIdentity = new Map<string | undefined, string[]>();
  for (const key of keys) {
    const id = seriesIdentity(key);
    byIdentity.set(id, [...(byIdentity.get(id) ?? []), key]);
  }
  let missing = false;
  function column(key: string) {
    const id = seriesIdentity(key);
    if (!id || keys.has(key)) return key;
    const matches = byIdentity.get(id);
    if (matches?.length === 1) return matches[0];
    missing = true;
    return key;
  }
  const axes = {
    x: snapshot.axes.x && column(snapshot.axes.x),
    y: snapshot.axes.y.map(column),
  };
  const filters = snapshot.filters.map((f) => ({ ...f, column: column(f.column) }));
  if (missing) return;
  let focus = snapshot.focus;
  if (focus.kind === "control" && focus.key.startsWith("[")) {
    const cell = coordinates(focus.key);
    if (cell?.[0] === "gridcell" && typeof cell[4] === "string") {
      cell[4] = column(cell[4]);
      focus = missing
        ? { kind: "heading" }
        : { kind: "control", key: JSON.stringify(cell) };
    }
  }
  return { ...snapshot, axes, filters, focus };
}
