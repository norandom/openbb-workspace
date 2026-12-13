import { useEffect, useMemo } from "react";
import type { Layout } from "react-grid-layout";
import { useParams, useSearchParams } from "react-router-dom";

import EmptyDashboardCTA from "~/components/General/EmptyDashboardCTA";
import SearchResultsNotFound from "~/components/General/SearchResultsNotFound";
import GridLayout from "~/components/GridLayout";
import { WidgetWrapper } from "~/components/Widget";
import { RepairMonitor } from "~/components/Widgets/Monitor/Surface";
import { TabProvider } from "~/lib/contexts/TabContext";
import { FRED_WIDGET, PERSONAL_WIDGET } from "~/lib/exploration/recipe";
import { usePersonalReplay } from "~/lib/exploration/usePersonalReplay";
import { monitorRoute } from "~/lib/monitor/workspace";
import { type GridData, useAppStore, useShallowAppStore } from "~/lib/state/app";
import { useShallowSharedAppStore } from "~/lib/state/sharedApp";
import { useThemeStore } from "~/lib/state/theme";
import { resolveInnerTabParams } from "~/lib/utils";

import AuthedAppNotFound from "./AuthedAppNotFound";

function useTabWidgets() {
  const { id = "" } = useParams();

  const tabId = useMemo(() => id, [id]);

  const gridLayout = useShallowAppStore(
    (state) => state?.items?.[tabId]?.data?.gridLayout,
  );

  const sharedGridLayout = useShallowSharedAppStore(
    (state) => state?.sharedItems?.[tabId]?.data?.gridLayout,
  );

  const isShared = !!sharedGridLayout;

  const layoutMemo = useMemo(
    () => (isShared ? sharedGridLayout : gridLayout),
    [gridLayout, sharedGridLayout],
  );

  const layoutLength = Object.values(layoutMemo || {})
    .filter((v) => v?.length > 0)
    ?.reduce((acc, curr) => acc + curr.length, 0);

  useEffect(() => {
    return () => {
      // just in case pending export is still true
      useThemeStore.getState().setPendingExport(false);
    };
  }, [tabId]);

  useEffect(() => {
    if (layoutLength > 0) {
      useAppStore.getState().updateTabParams(tabId);
    }
  }, [layoutLength, tabId]);

  return { gridLayout: layoutMemo, isShared };
}

export default function TabPage() {
  const { id = "" } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();

  const lastInnerTab = useShallowAppStore((state) => state?.getLastInnerTab(id));

  const { gridLayout, isShared } = useTabWidgets();
  const localRoute = useShallowAppStore((state) =>
    isShared ? undefined : monitorRoute(state.items?.[id]?.data, searchParams),
  );
  const sharedRoute = useShallowSharedAppStore((state) =>
    isShared ? monitorRoute(state.sharedItems?.[id]?.data, searchParams) : undefined,
  );
  const monitor = isShared ? sharedRoute : localRoute;
  const currentTab =
    monitor?.active.tab_id ?? (searchParams.get("tab") || lastInnerTab || "");
  const replay = usePersonalReplay();
  const personalCopy = useShallowAppStore((store) => {
    const widgets = store.items?.[id]?.data?.widgets;
    return widgets?.length === 1 && widgets[0].widgetId === PERSONAL_WIDGET;
  });
  const fredTemplate = useShallowAppStore((store) => {
    const data = store.items?.[id]?.data;
    return data?.widgets?.some(
      (widget) =>
        String(widget.widgetId) === FRED_WIDGET &&
        !!widget.sourceId &&
        data.templateId === `custom-${widget.sourceId}-fred`,
    );
  });
  const investigation = personalCopy || replay.active;
  const invalid = monitor === null;
  const canonical = !!monitor && !searchParams.has("tab");

  const hasLayout = !!gridLayout?.[currentTab];

  useEffect(() => {
    if (invalid) return;
    if (canonical) {
      const next = new URLSearchParams(searchParams);
      next.set("tab", currentTab);
      setSearchParams(next, { replace: true });
      return;
    }
    if (hasLayout || !gridLayout) return;

    const nextParams = resolveInnerTabParams({
      gridLayout,
      currentTab,
      lastInnerTab,
      searchParams,
    });
    // `null` means the URL already matches — navigating anyway would push a
    // duplicate history entry on every pass and trip the browser's navigation throttle.
    if (nextParams) setSearchParams(nextParams, { replace: true });
  }, [
    invalid,
    canonical,
    hasLayout,
    gridLayout,
    currentTab,
    lastInnerTab,
    searchParams,
    setSearchParams,
  ]);

  const currentGrid = useMemo(
    () => (invalid ? [] : gridLayout?.[currentTab] || []) as Layout[],
    [invalid, gridLayout?.[currentTab]],
  );

  // GridLayout owns breakpoint geometry. Child data-grid props override it during resize.
  const gridItemsMemo = useMemo(() => {
    const uniqueGrid = currentGrid.reduce((acc, layout) => {
      if (!acc.has(layout.i)) acc.set(layout.i, layout);

      return acc;
    }, new Map<string, GridData>());

    return Array.from(uniqueGrid.values()).map((l) => {
      if (!l.i) return null;
      return (
        <div
          key={l.i}
          data-widget-id={l.i}
          className={l.i === "empty-dashboard-cta" ? "" : "!dark:bg-none !bg-none"}
        >
          <WidgetWrapper uuid={l.i} activeDashboardId={id} />
        </div>
      );
    });
  }, [currentGrid, id]);

  const emptyDashMemo = useMemo(() => {
    return isShared ? (
      <div className="mx-4 my-3 h-[calc(100vh-1.6rem)] rounded bg-white p-5 dark:bg-[#151518]">
        <SearchResultsNotFound
          icon={true}
          firstMessage="Empty shared dashboard"
          secondMessage="This dashboard is empty. Only the creator can add widgets."
        />
      </div>
    ) : (
      <EmptyDashboardCTA />
    );
  }, [isShared]);

  const hasGrid = currentGrid?.length > 0;

  const gridLayoutRootMemo = useMemo(
    () =>
      hasGrid ? (
        <GridLayout
          extraClassName="lg:mx-3 pb-56"
          saveTab={!!monitor || !investigation}
          saveToLocalStorage={false}
        >
          {gridItemsMemo}
        </GridLayout>
      ) : (
        emptyDashMemo
      ),
    [hasGrid, emptyDashMemo, gridItemsMemo, monitor, investigation],
  );

  const noLayout = gridLayout === undefined;
  return (
    <>
      {replay.active && (
        <button
          type="button"
          className="qopenbb-explore-entry"
          onClick={replay.dismiss}
        >
          Exit personal investigation
        </button>
      )}
      {invalid ? (
        <RepairMonitor />
      ) : noLayout ? (
        <AuthedAppNotFound />
      ) : (
        <TabProvider
          key={JSON.stringify([id, currentTab])}
          controlled
          recordVisit={!investigation && !fredTemplate && !monitor}
          currentTab={currentTab}
          tabId={id}
          layouts={currentGrid}
          isShared={isShared}
        >
          {gridLayoutRootMemo}
        </TabProvider>
      )}
    </>
  );
}
