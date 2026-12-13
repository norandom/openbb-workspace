import { z } from "zod";
import type { FinancialEvidence } from "~/lib/companyResearch/financialEnvelope";
import { galleryDatasets } from "~/lib/exploration/recipe";

const galleryMetadata = z.object({
  id: z.string().min(1),
  observationStart: z.iso.date(),
  observationEnd: z.iso.date(),
  sourceIds: z.array(z.string().min(1)).min(1),
  columns: z
    .array(
      z.object({
        field: z.string().min(1),
        unit: z.string().min(1),
        type: z.string().min(1),
      }),
    )
    .min(1),
  transformation: z.string().min(1),
});
export function nativeEdition(widget: string, evidence: FinancialEvidence) {
  if (evidence.rowsStatus !== "known" || !evidence.originalRows.length) return;
  if (widget === "equity_fundamental_income_fmp_obb") {
    const meta =
      evidence.metadata?.status === "known" ? evidence.metadata.value : undefined;
    if (
      !meta ||
      meta.dataset !== "equity/fundamental/income" ||
      meta.provider !== "fmp" ||
      !evidence.acquiredAt ||
      meta.retrieved_at !== evidence.acquiredAt
    )
      return;
    const symbol = meta.effective_query.symbol;
    const provenance = meta.statement_provenance?.rows;
    if (
      typeof symbol !== "string" ||
      !symbol.trim() ||
      provenance?.length !== evidence.originalRows.length
    )
      return;
    if (
      !evidence.originalRows.every(
        (row, i) =>
          row.symbol === symbol &&
          provenance[i]?.row_index === i &&
          !!row.period_ending &&
          provenance[i].period_end === row.period_ending,
      )
    )
      return;
    return {
      kind: "income" as const,
      meta,
      provenance,
      symbol,
      revision: evidence.acquiredAt,
    };
  }
  if (!Object.hasOwn(galleryDatasets, widget)) return;
  const parsed = z
    .object({ metadata: galleryMetadata })
    .safeParse(evidence.originalResponse);
  if (!parsed.success) return;
  const meta = parsed.data.metadata;
  if (
    meta.id !== galleryDatasets[widget as keyof typeof galleryDatasets] ||
    meta.observationStart > meta.observationEnd
  )
    return;
  return { kind: "gallery" as const, meta, revision: "fmp-historical-2025-01-v1" };
}
