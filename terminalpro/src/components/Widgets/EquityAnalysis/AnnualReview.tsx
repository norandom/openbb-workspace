import { useEffect, useState } from "react";
import DraggableCard from "~/components/DraggableCard";
import { useWidgetContext } from "~/components/Widget.context";
import { useJsonData } from "~/lib/api";
import type { SpecialistSource } from "~/lib/exploration/recipe";
import { useShallowBackendConnectorStore } from "~/lib/state/backendConnector";
import { createWidgetEndpoint } from "~/lib/utils/widgetParams";
import { ListingSearch } from "./ListingSearch";
import { LiveReview } from "./LiveReview";
import { Review } from "./Review";
import { SpecialistReplay } from "./SpecialistReplay";
import { decode, decodeRelease, type Release, type Snapshot } from "./snapshot";

function Verified({
  data,
  url,
  replay,
}: {
  data: unknown;
  url: string;
  replay?: SpecialistSource;
}) {
  const [state, setState] = useState<{
    raw: unknown;
    result?: Snapshot | Release;
  }>();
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
  if ("reviews" in state.result)
    return <Portfolio replay={replay} release={state.result} url={url} />;
  return <Review archiveUrl={url} data={state.result} key={state.result.digest} />;
}

export default function AnnualReview() {
  return (
    <SpecialistReplay widget="issuer_annual_review">
      {(replay) => <AnnualView key={JSON.stringify(replay)} replay={replay} />}
    </SpecialistReplay>
  );
}

function AnnualView({ replay }: { replay?: SpecialistSource }) {
  const { widget, updateWidget, isShared, isPreview } = useWidgetContext();
  const saved = replay
    ? replay.edition === "live"
      ? replay.symbol
      : ""
    : widget.storage?.params?.liveListing;
  const [choice, setChoice] = useState({
    symbol: typeof saved === "string" ? saved : "",
    generation: 0,
  });
  function choose(symbol = "") {
    setChoice((prev) => ({ symbol, generation: prev.generation + 1 }));
    if (!replay && !isShared && !isPreview)
      updateWidget?.(
        (current) => ({
          ...current,
          storage: {
            ...current.storage,
            params: { ...current.storage?.params, liveListing: symbol },
          },
        }),
        true,
      );
  }
  const configured = useShallowBackendConnectorStore((state) =>
    widget.sourceId
      ? state.getApiSourceById?.(widget.sourceId)?.endpointHeaders
      : undefined,
  );
  const url = widget.endpoint?.url ?? "";
  const endpointUrl = new URL(url, window.location.origin);
  const searchOnly = endpointUrl.pathname.endsWith("/annual/start");
  const base = new URL(searchOnly ? "../" : ".", endpointUrl);
  const live = Boolean(choice.symbol);
  const endpoint = createWidgetEndpoint(
    widget.endpoint ?? { url, method: "GET" },
    configured ?? widget.endpointHeaders ?? [],
  );
  const query = useJsonData<unknown>(
    {
      url,
      endpointHeaders: endpoint?.headers,
      params: endpoint?.query ?? {},
      queryKey: ["sap-annual", widget.id, widget.sourceId, url, widget.refreshQuery],
    },
    {
      enabled: !!endpoint && !live && !searchOnly,
      refetchInterval: false,
      retry: false,
      placeholderData: undefined,
      gcTime: 0,
      refetchOnWindowFocus: false,
      refetchOnReconnect: false,
    },
  );
  return (
    <DraggableCard lastUpdated={live ? undefined : query.dataUpdatedAt}>
      <div className="annual-workbench">
        {url && base.origin === window.location.origin && (
          <ListingSearch
            base={base.href}
            current={choice.symbol}
            choose={choose}
            searchOnly={searchOnly}
          />
        )}
        {live && base.origin === window.location.origin ? (
          <LiveReview
            key={base.href + choice.generation + choice.symbol}
            base={base.href}
            symbol={choice.symbol}
            initialField={replay?.field}
            method={new URL("method/live-cash-flow", base).href}
          />
        ) : searchOnly ? (
          <p role="status">
            Search by ticker or company name to load annual statements.
          </p>
        ) : !url || query.isError ? (
          <p role="alert">
            Annual evidence unavailable. Check the connector and refresh.
          </p>
        ) : query.isFetching || query.isPending ? (
          <p role="status">Loading annual evidence…</p>
        ) : (
          <Verified replay={replay} key={url} data={query.data} url={url} />
        )}
      </div>
    </DraggableCard>
  );
}

function Portfolio({
  release,
  url,
  replay,
}: {
  release: Release;
  url: string;
  replay?: SpecialistSource;
}) {
  const { widget, updateWidget, isShared, isPreview } = useWidgetContext();
  const saved = replay?.symbol ?? widget.storage?.params?.reviewSymbol;
  const [local, setLocal] = useState<string>();
  const symbol = local ?? (typeof saved === "string" ? saved : "SAP.DE");
  const [sap, meta, microsoft] = release.reviews;
  const view = [sap, meta, microsoft].find((item) => item.symbol === symbol);
  const base = new URL(url, window.location.origin);
  const hash = base.pathname.split("/").pop()?.slice(7, -5);
  const method = new URL(`method/${hash}.html`, base);
  if (!view || method.origin !== window.location.origin)
    return <p role="alert">Review identity unavailable.</p>;
  function onSwitch(next: string) {
    setLocal(next);
    if (isShared || isPreview || replay) return;
    updateWidget?.(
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
    <Review
      initialField={replay?.field}
      key={view.digest}
      archiveUrl={url}
      data={view}
      onSwitch={onSwitch}
      method={method.href}
    />
  );
}
