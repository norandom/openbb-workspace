import { useEffect, useState } from "react";
import DraggableCard from "~/components/DraggableCard";
import { useWidgetContext } from "~/components/Widget.context";
import { useJsonData } from "~/lib/api";
import { useShallowBackendConnectorStore } from "~/lib/state/backendConnector";
import { createWidgetEndpoint } from "~/lib/utils/widgetParams";
import { decode, decodeRelease, type Release, type Snapshot } from "./snapshot";
import { Review } from "./Review";

function Verified({ data, url }: { data: unknown; url: string }) {
  const [state, setState] = useState<{ raw: unknown; result?: Snapshot | Release }>();
  useEffect(() => {
    let active = true;
    const load = url.split("/").pop()?.startsWith("review-") ? decodeRelease : decode;
    load(data, url).then(
      (result) => {
        if (active) setState({ raw: data, result });
      },
      () => {
        if (active) setState({ raw: data });
      },
    );
    return () => {
      active = false;
    };
  }, [data, url]);
  if (!state || state.raw !== data)
    return <p role="status">Checking annual evidence…</p>;
  if (!state.result)
    return (
      <p role="alert">
        Incomplete or inconsistent annual evidence. Refresh the verified snapshot.
      </p>
    );
  if ("reviews" in state.result) return <Portfolio release={state.result} url={url} />;
  return <Review data={state.result} key={state.result.digest} />;
}

export default function AnnualReview() {
  const { widget } = useWidgetContext();
  const configured = useShallowBackendConnectorStore((state) =>
    widget.sourceId
      ? state.getApiSourceById?.(widget.sourceId)?.endpointHeaders
      : undefined,
  );
  const url = widget.endpoint?.url ?? "";
  const endpoint = createWidgetEndpoint(
    widget.endpoint ?? { url, method: "GET" },
    configured ?? widget.endpointHeaders ?? [],
  );
  const query = useJsonData<unknown>(
    {
      url,
      endpointHeaders: endpoint.headers,
      params: endpoint.query ?? {},
      queryKey: ["sap-annual", widget.id, widget.sourceId, url, widget.refreshQuery],
    },
    {
      refetchInterval: false,
      retry: false,
      placeholderData: undefined,
      gcTime: 0,
      refetchOnWindowFocus: false,
      refetchOnReconnect: false,
    },
  );
  return (
    <DraggableCard lastUpdated={query.dataUpdatedAt}>
      {!url || query.isError ? (
        <p role="alert">
          Annual evidence unavailable. Check the connector and refresh.
        </p>
      ) : query.isFetching || query.isPending ? (
        <p role="status">Loading annual evidence…</p>
      ) : (
        <Verified key={url} data={query.data} url={url} />
      )}
    </DraggableCard>
  );
}

function Portfolio({ release, url }: { release: Release; url: string }) {
  const { widget, updateWidget, isShared, isPreview } = useWidgetContext();
  const saved = widget.storage?.params?.reviewSymbol;
  const [local, setLocal] = useState<string>();
  const symbol = local ?? (typeof saved === "string" ? saved : "SAP.DE");
  const view = release.reviews.find((item) => item.symbol === symbol);
  const base = new URL(url, window.location.origin);
  const hash = base.pathname.split("/").pop()?.slice(7, -5);
  const method = new URL("method/" + hash + ".html", base);
  if (!view || method.origin !== window.location.origin)
    return <p role="alert">Review identity unavailable.</p>;
  function onSwitch(next: string) {
    setLocal(next);
    if (isShared || isPreview) return;
    updateWidget(
      (current) => ({
        ...current,
        storage: {
          ...current.storage,
          params: { ...current.storage?.params, reviewSymbol: next },
        },
      }),
      true,
    );
  }
  return (
    <Review key={view.digest} data={view} onSwitch={onSwitch} method={method.href} />
  );
}
