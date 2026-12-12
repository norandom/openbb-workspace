import { useEffect, useState } from "react";
import DraggableCard from "~/components/DraggableCard";
import { useWidgetContext } from "~/components/Widget.context";
import { useJsonData } from "~/lib/api";
import { useShallowBackendConnectorStore } from "~/lib/state/backendConnector";
import { createWidgetEndpoint } from "~/lib/utils/widgetParams";
import { decode, type Snapshot } from "./snapshot";
import { Review } from "./Review";

function Verified({ data, url }: { data: unknown; url: string }) {
  const [state, setState] = useState<{ raw: unknown; result?: Snapshot }>();
  useEffect(() => {
    let active = true;
    decode(data, url).then(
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
        Incomplete or inconsistent SAP evidence. Refresh the verified snapshot.
      </p>
    );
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
        <p role="alert">SAP evidence unavailable. Check the connector and refresh.</p>
      ) : query.isFetching || query.isPending ? (
        <p role="status">Loading SAP annual evidence…</p>
      ) : (
        <Verified key={url} data={query.data} url={url} />
      )}
    </DraggableCard>
  );
}
