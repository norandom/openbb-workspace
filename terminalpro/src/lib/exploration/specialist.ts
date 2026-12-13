import { z } from "zod";
import { type SpecialistSource, source } from "./recipe";
import { createSelection, type ObservationRef, type SourceRow } from "./selection";

export function evidenceLink(ref: Pick<ObservationRef, "revision" | "rowId">) {
  return `#monitor-evidence/${encodeURIComponent(ref.revision)}/${encodeURIComponent(ref.rowId)}`;
}

function complete({ ref, sourceLink }: SourceRow, context: SpecialistSource) {
  const {
    source,
    dataset,
    instrument,
    field,
    basis,
    unit,
    period,
    revision,
    rowId,
    scale,
  } = ref;
  if (
    ![
      source,
      dataset,
      instrument,
      field,
      basis,
      unit,
      period,
      revision,
      rowId,
      scale,
    ].every((v) => typeof v === "string" && v.trim())
  )
    return false;
  if (
    !z.iso.date().safeParse(period).success ||
    period < context.start ||
    period > context.end
  )
    return false;
  if (
    !context.widget.startsWith("qopenbb_gallery_") &&
    instrument !== context.symbol &&
    !context.peers?.includes(instrument)
  )
    return false;
  if (
    !/^\d+(?:\.\d+)?$/.test(scale) ||
    !(Number(scale) > 0) ||
    !Number.isFinite(Number(scale))
  )
    return false;
  if (sourceLink === evidenceLink(ref)) return true;
  try {
    const url = new URL(sourceLink);
    return url.protocol === "https:" && !url.username && !url.password;
  } catch {
    return false;
  }
}

export function specialistSelection(
  rows: readonly SourceRow[],
  context: SpecialistSource,
) {
  if (
    !rows.length ||
    !source.safeParse(context).success ||
    rows.some((row) => !complete(row, context))
  )
    return;
  const rowIds = rows.map(({ ref }) => ref.rowId);
  const revision = JSON.stringify([
    context,
    rows.map(({ ref }) => [ref.revision, ref.rowId]),
  ]);
  const view = createSelection({
    revision,
    rows,
    rowIds,
    bindings: rows.map(({ ref }) => ({
      markId: ref.rowId,
      refs: [ref] as const,
      method: null,
    })),
  });
  return view.status === "ready" ? view : undefined;
}
