import { z } from "zod";
import type { FinancialEvidence } from "~/lib/companyResearch/financialEnvelope";
import { galleryDatasets } from "~/lib/exploration/recipe";

import type { useAppStore } from "~/lib/state/app";

export const nativeCharts = {
  equity_fundamental_income_fmp_obb: [
    "equity/fundamental/income",
    "Income statement",
    "revenue",
  ],
  equity_fundamental_balance_fmp_obb: [
    "equity/fundamental/balance",
    "Balance sheet",
    "total_current_assets",
  ],
  equity_fundamental_cash_fmp_obb: [
    "equity/fundamental/cash",
    "Cash flow statement",
    "operating_cash_flow",
  ],
  equity_price_historical_fmp_obb: [
    "equity/price/historical",
    "Historical price",
    "close",
  ],
  equity_historical_market_cap_fmp_obb: [
    "equity/historical_market_cap",
    "Market capitalization",
    "market_cap",
  ],
} as const;
export function nativeChart(widget: string) {
  return Object.hasOwn(nativeCharts, widget)
    ? nativeCharts[widget as keyof typeof nativeCharts]
    : undefined;
}

export function priceDestination(
  items: ReturnType<typeof useAppStore.getState>["items"],
  symbol: string,
) {
  let best: { href: string; y: number } | undefined;
  for (const [id, item] of Object.entries(items ?? {})) {
    for (const target of item.data?.widgets ?? []) {
      if (
        !target.id ||
        target.disabled ||
        String(target.widgetId) !== "equity_price_historical_fmp_obb" ||
        target.storage?.params?.symbol !== symbol ||
        !target.innerTab
      )
        continue;
      const position = item.data?.gridLayout?.[target.innerTab]?.find(
        (cell) => cell.i === target.id,
      );
      if (target.isMinimized || (position?.h ?? 2) < 2) continue;
      const y = position?.y ?? Number.POSITIVE_INFINITY;
      if (!best || y < best.y)
        best = {
          y,
          href: `/app/${encodeURIComponent(id)}?tab=${encodeURIComponent(target.innerTab)}&price=${encodeURIComponent(target.id)}`,
        };
    }
  }
  return best?.href;
}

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
  const chart = nativeChart(widget);
  if (chart) {
    const meta =
      evidence.metadata?.status === "known" ? evidence.metadata.value : undefined;
    if (
      !meta ||
      meta.dataset !== chart[0] ||
      meta.provider !== "fmp" ||
      !evidence.acquiredAt ||
      meta.retrieved_at !== evidence.acquiredAt
    )
      return;
    const symbol = meta.effective_query.symbol;
    if (typeof symbol !== "string" || !symbol.trim()) return;
    if (!meta.dataset.startsWith("equity/fundamental/")) {
      const field = meta.fields[chart[2]];
      if (
        field?.observation_date_field !== "date" ||
        !evidence.originalRows.every(
          (row) =>
            (row.symbol === symbol ||
              (row.symbol === undefined && chart[2] === "close")) &&
            z.iso.date().safeParse(row.date).success,
        )
      )
        return;
      return {
        kind: "market" as const,
        meta,
        symbol,
        revision: evidence.acquiredAt,
        field: chart[2],
      };
    }
    const provenance = meta.statement_provenance?.rows;
    if (provenance?.length !== evidence.originalRows.length) return;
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
