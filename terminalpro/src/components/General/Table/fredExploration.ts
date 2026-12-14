import { useLayoutEffect, useMemo, useState } from "react";
import { z } from "zod";
import { getOwnedDashboards } from "~/api/dashboard.api";
import { useWidgetContext } from "~/components/Widget.context";
import { currentSessionFetch } from "~/lib/api";
import {
  type EvidenceLifecycle,
  type FinancialEvidence,
  type FinancialMetadata,
  parseFinancialEvidence,
} from "~/lib/companyResearch/financialEnvelope";
import { useTabContext } from "~/lib/contexts/TabContext";
import {
  FRED_WIDGET,
  type RecipeSource,
  source as sourceSchema,
} from "~/lib/exploration/recipe";
import type { ResearchAccess } from "~/lib/exploration/research";
import { createSelection, type SourceRow } from "~/lib/exploration/selection";
import { useAuthStore } from "~/lib/state/auth";
import { usePermissionsStore } from "~/lib/state/permissions";
import type { SharedItem } from "~/lib/state/sharedApp";

export { FRED_WIDGET };
export type FredSource = Extract<RecipeSource, { widget: typeof FRED_WIDGET }>;

// Reviewed attributions for the installed series. Each series page links its
// originating release. FRED is the distributor and may also be the producer.
const board = "Board of Governors of the Federal Reserve System (US)";
const stLouis = "Federal Reserve Bank of St. Louis";
const bea = "U.S. Bureau of Economic Analysis";
const agencies = new Map(
  Object.entries({
    RSAFS: "U.S. Census Bureau",
    RPI: bea,
    PCE: bea,
    DFII10: board,
    DTWEXBGS: board,
    T10Y2Y: stLouis,
    T10YIE: stLouis,
    STLFSI4: stLouis,
    NFCI: "Federal Reserve Bank of Chicago",
    DCOILWTICO: "U.S. Energy Information Administration",
    DHHNGSP: "U.S. Energy Information Administration",
  }),
);
export function fredSource(meta: FinancialMetadata): FredSource | undefined {
  if (meta.dataset !== "economy.fred_series" || meta.provider !== "fred") return;
  const q = meta.effective_query;
  const parsed = sourceSchema.safeParse({
    widget: FRED_WIDGET,
    symbol: q.symbol,
    start: q.start_date ?? null,
    end: q.end_date ?? null,
    cutoff: meta.retrieved_at,
    frequency: q.frequency,
    aggregation_method: q.aggregation_method,
    transform: q.transform,
    limit: q.limit,
  });
  if (!parsed.success || parsed.data.widget !== FRED_WIDGET) return;
  const fields = parsed.data.symbol.split(",");
  if (
    new Set(fields).size !== fields.length ||
    fields.length !== Object.keys(meta.fields).length ||
    fields.some((f) => !Object.hasOwn(meta.fields, f))
  )
    return;
  return parsed.data;
}

function institution(evidence: FinancialEvidence, field: string) {
  const envelope = evidence.originalResponse as {
    extra?: { results_metadata?: Record<string, { institution?: unknown }> };
  };
  const given = envelope?.extra?.results_metadata?.[field]?.institution;
  return typeof given === "string" && given.trim()
    ? given.trim()
    : (agencies.get(field) ?? "Originating institution unavailable");
}

function observations(
  evidence: FinancialEvidence,
  meta: FinancialMetadata,
  field: string,
  indices: Set<number>,
) {
  const info = meta.fields[field];
  const frequency = info.effective_frequency ?? info.source_frequency;
  if (!frequency || !info.unit || (info.source && info.source !== "fred")) return;
  const dates = new Set<string>();
  const rows: SourceRow[] = [];
  const ids: string[] = [];
  const basis = [
    info.seasonal_adjustment,
    info.requested_transform ?? "level",
    info.aggregation,
  ]
    .filter(Boolean)
    .join(" · ");
  const revision = meta.retrieved_at;
  const agency = institution(evidence, field);
  for (const [index, row] of evidence.originalRows.entries()) {
    const value = row[field];
    if (value == null) continue;
    const period = row.date;
    if (
      typeof period !== "string" ||
      !z.iso.date().safeParse(period).success ||
      dates.has(period)
    )
      return;
    if (typeof value !== "string" && typeof value !== "number") return;
    dates.add(period);
    const rowId = `fred:${field}:${period}:${index}`;
    const ref = {
      source: "fred",
      dataset: meta.dataset,
      field,
      instrument: field,
      period,
      rowId,
      basis,
      frequency,
      institution: agency,
      revision,
      unit: info.unit,
      currency: info.currency ?? null,
      scale: String(info.scale ?? 1),
    };
    rows.push({
      ref,
      amount: String(value),
      sourceLink: `#monitor-evidence/${encodeURIComponent(revision)}/${encodeURIComponent(rowId)}`,
    });
    if (indices.has(index)) ids.push(rowId);
  }
  return { rows, ids };
}

export function fredSelection(
  evidence: FinancialEvidence,
  field: string,
  indices: readonly number[],
) {
  if (evidence.metadata.status !== "known" || evidence.rowsStatus !== "known") return;
  const meta = evidence.metadata.value;
  const query = fredSource(meta);
  if (!query || !Object.hasOwn(meta.fields, field)) return;
  const selected = new Set(indices);
  if (
    selected.size !== indices.length ||
    indices.some(
      (i) => !Number.isInteger(i) || i < 0 || i >= evidence.originalRows.length,
    )
  )
    return;
  const fields = [field, ...query.symbol.split(",").filter((f) => f !== field)];
  const rows: SourceRow[] = [];
  const rowIds: string[] = [];
  for (const key of fields) {
    const series = observations(evidence, meta, key, selected);
    if (!series || (key === field && !series.ids.length)) return;
    rows.push(...series.rows);
    rowIds.push(...series.ids);
  }
  const included = new Set(rowIds);
  const bindings = rows
    .filter((r) => included.has(r.ref.rowId))
    .map(({ ref }) => ({ markId: ref.rowId, refs: [ref] as const, method: null }));
  const view = createSelection({ rows, rowIds, bindings, revision: meta.retrieved_at });
  return view.status === "ready" ? view : undefined;
}

// The series endpoint defaults to end-of-period aggregation and a 100000-row
// limit. A new retrieval time changes coverage, not the requested measure.
function matchesRequest(saved: FredSource, metadata: FinancialMetadata) {
  const actual = fredSource(metadata);
  if (!actual) return false;
  return (
    saved.symbol === actual.symbol &&
    saved.start === actual.start &&
    saved.end === actual.end &&
    (saved.limit ?? 100000) === (actual.limit ?? 100000) &&
    (saved.frequency ?? null) === (actual.frequency ?? null) &&
    (saved.aggregation_method ?? "eop") === (actual.aggregation_method ?? "eop") &&
    (saved.transform ?? "lin") === (actual.transform ?? "lin") &&
    Object.values(metadata.fields).every(
      (field) =>
        (field.requested_transform ?? "lin") === (saved.transform ?? "lin") &&
        (!saved.frequency || field.aggregation === (saved.aggregation_method ?? "eop")),
    )
  );
}

export async function acquire(saved: FredSource, signal: AbortSignal) {
  const session = currentSessionFetch();
  if (!session) throw Error();
  const url = new URL("/data/api/v1/economy/fred_series", window.location.origin);
  const { symbol, start, end, limit, frequency, aggregation_method, transform } = saved;
  for (const [key, val] of Object.entries({
    symbol,
    provider: "fred",
    start_date: start,
    end_date: end,
    limit,
    frequency,
    aggregation_method,
    transform,
  })) {
    if (val != null) url.searchParams.set(key, String(val));
  }
  const response = await session.fetch(url, signal);
  if (!response.ok) throw Error();
  const evidence = parseFinancialEvidence(url.search, await response.json());
  if (
    !session.isCurrent() ||
    evidence.metadata.status !== "known" ||
    !matchesRequest(saved, evidence.metadata.value)
  )
    throw Error();
  return evidence;
}

function useFresh(saved: FredSource | undefined, allowed: string | undefined) {
  const [result, set] = useState<{
    saved: FredSource;
    evidence?: FinancialEvidence;
    error?: string;
  }>();
  useLayoutEffect(() => {
    set(undefined);
    if (!saved || !allowed) return;
    const scope = new AbortController();
    acquire(saved, scope.signal)
      .then((evidence) => {
        if (!scope.signal.aborted) set({ saved, evidence });
      })
      .catch(() => {
        if (!scope.signal.aborted)
          set({ saved, error: "The saved FRED series could not be verified." });
      });
    return () => scope.abort();
  }, [saved, allowed]);
  return result?.saved === saved ? result : undefined;
}

function useGrant(evidence: FinancialEvidence | undefined) {
  const { tabId } = useTabContext();
  const { uuid } = useWidgetContext();
  const user = useAuthStore((s) => s.user);
  const [grant, set] = useState<{
    evidence: FinancialEvidence;
    access: ResearchAccess;
  }>();
  useLayoutEffect(() => {
    set(undefined);
    if (!evidence || !user?.token) return;
    const scope = new AbortController();
    const access = (scope:AbortController):ResearchAccess => ({
      independent:access,
      signal: scope.signal,
      authorize: async (_, rows, signal) => {
        if (
          signal.aborted ||
          scope.signal.aborted ||
          !rows.length ||
          rows.some((r) => r.ref.revision !== evidence.acquiredAt)
        )
          return false;
        const response = (await getOwnedDashboards()) as unknown as {
          owned?: Record<string, SharedItem>;
        };
        const widgets = response?.owned?.[tabId]?.content?.data?.widgets;
        return (
          !scope.signal.aborted &&
          !signal.aborted &&
          user === useAuthStore.getState().user &&
          !!widgets?.some((w) => w.id === uuid && String(w.widgetId) === FRED_WIDGET)
        );
      },
    });
    set({ evidence, access:access(scope) });
    return () => scope.abort();
  }, [evidence, user, tabId, uuid]);
  return grant?.evidence === evidence ? grant?.access : undefined;
}

export function useFredAcquisition(
  saved: FredSource | undefined,
  lifecycle: EvidenceLifecycle,
) {
  const { widget } = useWidgetContext();
  const signedIn = useAuthStore((s) => s.user?.token);
  const permitted = usePermissionsStore(
    (s) => !widget.isSharedWidget || s.hasAccess(widget.sourceId!, FRED_WIDGET),
  );
  const allowed = !!signedIn && permitted && String(widget.widgetId) === FRED_WIDGET;
  const fresh = useFresh(saved, allowed ? signedIn : undefined);
  const evidence = allowed
    ? saved
      ? fresh?.evidence
      : lifecycle.status === "success"
        ? lifecycle.evidence
        : undefined
    : undefined;
  const research = useGrant(evidence);
  return useMemo(
    () => ({ evidence, research, error: fresh?.error }),
    [evidence, research, fresh?.error],
  );
}
