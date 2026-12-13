import { useEffect, useMemo, useRef, useState } from "react";
import { useWidgetContext } from "~/components/Widget.context";
import { useJsonData } from "~/lib/api";
import {
  createEventsDocumentsReader,
  type EventsDocumentsAccess,
} from "~/lib/eventsDocuments/reader";
import type { ReportingTopic } from "~/lib/monitor/explorationInputs";
import { useShallowBackendConnectorStore } from "~/lib/state/backendConnector";
import { createWidgetEndpoint } from "~/lib/utils/widgetParams";
import type { CompanyDocumentRow } from "./CompanyDocuments";
import { documentQuery, reportingArticles, reportingPlan } from "./documentQuery";

export function useCompanyDocuments() {
  const { widget } = useWidgetContext();
  let prepared: ReturnType<typeof documentQuery> | undefined;
  let validationError: string | undefined;
  try {
    prepared = documentQuery(widget);
  } catch (error) {
    validationError =
      error instanceof Error ? error.message : "Invalid document query.";
  }
  const params = prepared?.params ?? {};
  const configuredHeaders = useShallowBackendConnectorStore((state) =>
    widget.sourceId
      ? state.getApiSourceById?.(widget.sourceId)?.endpointHeaders
      : undefined,
  );
  const endpoint = createWidgetEndpoint(
    widget.endpoint ?? { url: "", method: "GET" },
    configuredHeaders ?? widget.endpointHeaders ?? [],
  );
  const url = endpoint?.url ?? "";
  const identity = JSON.stringify([widget.id, widget.sourceId, url, params]);
  const generation = useRef({ identity, version: 0 });
  if (generation.current.identity !== identity) {
    generation.current = { identity, version: generation.current.version + 1 };
  }
  const contextKey = JSON.stringify([identity, generation.current.version]);
  const query = useJsonData<{ results: CompanyDocumentRow[] }>(
    {
      url,
      endpointHeaders: endpoint?.headers,
      params,
      queryKey: ["company-documents", contextKey],
    },
    {
      enabled: !!prepared && !!url,
      retry: false,
      refetchInterval: false,
      refetchOnWindowFocus: false,
      refetchOnReconnect: false,
      staleTime: Number.POSITIVE_INFINITY,
      gcTime: 0,
      placeholderData: undefined,
    },
  );
  const refresh = useRef({ value: widget.refreshQuery, contextKey });
  useEffect(() => {
    const previous = refresh.current;
    refresh.current = { value: widget.refreshQuery, contextKey };
    if (previous.value === widget.refreshQuery || previous.contextKey !== contextKey)
      return;
    if (prepared && url) void query.refetch();
  }, [widget.refreshQuery, query.refetch, prepared, contextKey, url]);
  return {
    ...query,
    contextKey,
    kind: prepared?.kind ?? "news",
    validationError,
    rows: prepared && Array.isArray(query.data?.results) ? query.data.results : [],
  };
}

type NewsStatus = "unavailable" | "loading" | "ready" | "empty" | "denied" | "failure";
const noArticles: ReturnType<typeof reportingArticles> = {
  rows: [],
  unverifiedRows: [],
  ambiguousCount: 0,
  hasNextPage: false,
};

function prepareReporting(key: string) {
  try {
    return { plan: reportingPlan(JSON.parse(key)), invalid: false };
  } catch {
    return { plan: null, invalid: true };
  }
}

export function useReportingNews(topic: ReportingTopic, access: EventsDocumentsAccess) {
  const key = JSON.stringify(topic);
  const { plan, invalid } = useMemo(() => prepareReporting(key), [key]);
  const [attempt, setAttempt] = useState(0);
  const [completed, setCompleted] = useState<{
    plan: typeof plan;
    access: EventsDocumentsAccess;
    attempt: number;
    status: NewsStatus;
    articles: typeof noArticles;
  }>();
  useEffect(() => {
    if (!plan) return;
    const abort = new AbortController();
    const publish = (status: NewsStatus, articles = noArticles) => {
      if (!abort.signal.aborted)
        setCompleted({ plan, access, attempt, status, articles });
    };
    void createEventsDocumentsReader(access)(plan.scope, abort.signal)
      .then((receipt) => {
        if (abort.signal.aborted) return;
        if (receipt.status === "failure") {
          publish(
            ["authentication", "entitlement", "permission_denied"].includes(
              receipt.code,
            )
              ? "denied"
              : "failure",
          );
          return;
        }
        const articles = reportingArticles(receipt, plan);
        publish(articles.rows.length ? "ready" : "empty", articles);
      })
      .catch(() => publish("failure"));
    return () => abort.abort();
  }, [plan, access, attempt]);
  const current =
    completed?.plan === plan &&
    completed?.access === access &&
    completed.attempt === attempt
      ? completed
      : undefined;
  const status: NewsStatus =
    current?.status ?? (invalid ? "failure" : plan ? "loading" : "unavailable");
  return {
    status,
    interval: plan?.interval ?? null,
    ...(current?.articles ?? noArticles),
    retry: () => setAttempt((n) => n + 1),
  };
}
