import isEqual from "lodash.isequal";
import { fetchWithToken } from "~/lib/api";
import { parseFinancialEvidence } from "~/lib/companyResearch/financialEnvelope";
import type { SavedStep } from "~/lib/exploration/journey/types";
import { createSelection } from "~/lib/exploration/selection";
import type { Source } from "~/lib/state/backendConnector";
import { cleanSearchParams, createWidgetEndpoint } from "~/lib/utils/widgetParams";
import { nativeChart, nativeEdition } from "../nativeEdition";
import { sourceRow } from "../nativeTableRows";

// Balance, cash flow and market cap can originate a journey without being transfer destinations.
export async function tableOrigin(
  source: Source,
  step: SavedStep,
  signal: AbortSignal,
) {
  const fail = () => Error("The saved table could not be verified.");
  const raw = source.widgets?.[step.destination];
  const chart = nativeChart(step.destination);
  if (
    !chart ||
    !raw ||
    raw.widgetId !== step.destination ||
    raw.type !== "table" ||
    raw.endpoint !== "/api/v1/" + chart[0] ||
    step.subject.kind !== "listing"
  )
    throw fail();
  const base = new URL(source.url, window.location.origin);
  if (
    !["https:", "http:"].includes(base.protocol) ||
    base.search ||
    base.hash ||
    base.username ||
    base.password
  )
    throw fail();
  const endpoint = createWidgetEndpoint(
    base.href.replace(/\/$/, "") + raw.endpoint,
    source.endpointHeaders ?? [],
  );
  if (!endpoint || Object.keys(endpoint.query ?? {}).length) throw fail();
  const { limit, period, window: range } = step.inputs;
  const query = Object.fromEntries(
    Object.entries({
      symbol: step.subject.symbol,
      ...(chart[0].includes("/fundamental/")
        ? { period, limit }
        : { start_date: range?.start, end_date: range?.end }),
    }).filter(([, v]) => v != null),
  );
  const url = cleanSearchParams(endpoint.url, { ...query, provider: "fmp" });
  const response = await fetchWithToken(
    url,
    { headers: endpoint.headers, cache: "no-store", redirect: "error" },
    signal,
  );
  if (!response.ok) throw fail();
  const evidence = parseFinancialEvidence(step.id, await response.json());
  const edition = nativeEdition(step.destination, evidence);
  if (!edition || edition.kind === "gallery") throw fail();
  const { provider, ...actual } = edition.meta.effective_query;
  const effective = Object.fromEntries(
    Object.entries(actual).filter(([, v]) => v != null),
  );
  if ((provider && provider !== "fmp") || !isEqual(effective, query)) throw fail();
  const rows = evidence.originalRows.flatMap(
    (row, i) => sourceRow(edition, row, i, step.field) ?? [],
  );
  const view = createSelection({
    revision: edition.revision,
    rows,
    rowIds: rows.map((r) => r.ref.rowId),
    bindings: [],
  });
  if (view.status !== "ready") throw fail();
  return view;
}
