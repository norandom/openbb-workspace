import isEqual from "lodash.isequal";
import type { ParamDef, WidgetT } from "~/components/types";
import { useAppStore } from "~/lib/state/app";
import type { Source } from "~/lib/state/backendConnector";
import { useCopilotStore } from "~/lib/state/copilot";
import { isWidgetVizType, TableColumnDefsSchema } from "~/lib/types/app";
import {
  createParamDefs,
  createURLString,
  createWidgetEndpoint,
  createWidgetInitParams,
  dispatchSaveState,
  dispatchUpdateWidget,
  isSSRMType,
  syncEnableAdvancedFromDefinition,
} from "~/lib/utils";
import { isEndpointlessNativeWidget } from "~/lib/utils/backendValidation/nativeWidget";

const reduceParams = (acc: string[], p: ParamDef) => {
  const show = p.hidden === undefined ? p.show !== false : !p.hidden;
  return show ? acc.concat(p.paramName) : acc;
};

export const getParamsOrder = (origParams: ParamDef[], params: ParamDef[]) => {
  const origParamOrder = (origParams || []).reduce(reduceParams, []);
  const paramOrder = (params || []).reduce(reduceParams, []);

  return isEqual(paramOrder, origParamOrder) ? undefined : origParamOrder;
};

export function updateParamOrder(paramOrder: string[] | undefined, params: ParamDef[]) {
  if (!paramOrder) return params;
  return params
    .map((p) => {
      const show = paramOrder?.includes(p.paramName);
      const hidden = !show;
      return { ...p, show, hidden };
    })
    .sort((a, b) => {
      const indexA = paramOrder?.indexOf(a.paramName);
      const indexB = paramOrder?.indexOf(b.paramName);
      if (indexA === -1 && indexB === -1) return 0;
      if (indexA === -1) return 1;
      if (indexB === -1) return -1;
      return indexA - indexB;
    });
}

export function updateWidgetParamOrder(
  params: ParamDef[],
  origParams: ParamDef[] | undefined,
) {
  const paramOrder = getParamsOrder(origParams, params);
  if (!paramOrder) return params;

  return updateParamOrder(paramOrder, params);
}

function refreshCatalogWidget(
  w: WidgetT,
  widgetJson: NonNullable<Source["widgets"]>[string],
  source: Partial<Source>,
) {
  const params = updateWidgetParamOrder(
    createParamDefs(widgetJson, source.url),
    w?.params,
  );
  const groupById = params?.find((p) => p?.type === "endpoint")?.groupById;
  const wTable = widgetJson?.data?.table;

  const columnsDefs = TableColumnDefsSchema.safeParse(wTable?.columnsDefs)?.data;
  const chartView = wTable?.chartView;

  const newEndpoint = createWidgetEndpoint(
    createURLString(widgetJson.endpoint, source.url),
    source.endpointHeaders ?? [],
  );

  const subCategory = widgetJson.sub_category ?? widgetJson.subCategory;
  const widgetType = widgetJson.type ?? widgetJson.defaultViz;
  const showAll =
    wTable?.showAll !== undefined ? wTable?.showAll : w.data?.table?.showAll;
  const dataKey = widgetJson.data?.dataKey ?? w.data?.dataKey;

  const updatedWidget = {
    ...w,
    name: widgetJson.name ?? w.name,
    description: widgetJson.description ?? "",
    groupById,
    type: isWidgetVizType(widgetType) ? widgetType : w.type,
    sourceName: source.name,
    category: widgetJson.category ?? "",
    subCategory,
    params,
    runButton: widgetJson.runButton,
    data: {
      ...(w.data ?? {}),
      dataKey,
      table: {
        ...(w.data?.table ?? {}),
        showAll,
        columnsDefs: columnsDefs ?? [],
        chartView: chartView ?? w.data?.table?.chartView,
        formatterFn: wTable?.formatterFn,
      },
    },
    endpoint: { ...w.endpoint, ...newEndpoint },
    staleTime: widgetJson.staleTime ?? w.staleTime,
    refetchInterval: widgetJson.refetchInterval ?? w.refetchInterval,
    dataUpdateDisplay: widgetJson.dataUpdateDisplay ?? w.dataUpdateDisplay,
    refreshQuery: Date.now(),
    showTitle: widgetJson.showTitle !== false,
    exportable: widgetJson.exportable !== false,
    disableRetrievalForCopilot: widgetJson.disableRetrievalForCopilot,
  } as WidgetT;

  if (updatedWidget.raw !== widgetJson.raw) {
    updatedWidget.raw = widgetJson.raw;
  }

  if (source.isSharedSource) updatedWidget.isSharedWidget = true;

  const initialParams = createWidgetInitParams(updatedWidget, w?.data?.mainTicker);
  updatedWidget.storage = { ...updatedWidget.storage, params: initialParams };

  if (updatedWidget.type === "file_viewer" && widgetJson.fileEndpoint) {
    updatedWidget.fileEndpoint = widgetJson.fileEndpoint;
  }

  if (updatedWidget?.storage?.chartModel && chartView?.chartType) {
    updatedWidget.storage.chartModel.chartType = chartView.chartType;
  }

  if (chartView?.chartType) {
    updatedWidget.storage.chartView = chartView;
  }

  if (updatedWidget.type === "live_grid") {
    if (widgetJson.wsEndpoint)
      updatedWidget.wsEndpoint = createURLString(widgetJson.wsEndpoint, source.url);

    if (widgetJson.data?.wsRowIdColumn || widgetJson.data?.wsRowIdColumns) {
      const { wsRowIdColumns, wsRowIdColumn } = widgetJson.data;
      const value = wsRowIdColumns || wsRowIdColumn;
      updatedWidget.data.wsRowIdColumns = typeof value === "string" ? [value] : value;
    }
  }

  if (isSSRMType(updatedWidget.type)) {
    updatedWidget.data.dataKey = "rowData";
  }

  if (updatedWidget.type === "ssrm_advanced" || updatedWidget.type === "omni") {
    for (const key of ["schemaName"]) {
      if (widgetJson[key]) {
        updatedWidget[key] = widgetJson[key];
      }
    }
  }

  const advancedSynced = syncEnableAdvancedFromDefinition(
    updatedWidget,
    wTable?.enableAdvanced,
  );

  return advancedSynced ?? updatedWidget;
}

export function updateWidgetEndpoints(
  source: Partial<Source & { prevName?: string }>,
  activeDashboardId?: string,
  saveState = true,
) {
  const { items, getWidgetsByAttributes, updateWidget } = useAppStore.getState();
  const currentTab = items?.[activeDashboardId]?.data?.currentTab;
  const isSharedSource = source?.isSharedSource;
  const sourceName = source.prevName ?? source.name;

  const selectedWidgets = getWidgetsByAttributes({
    sourceId: source.id,
    sourceName,
    ...(isSharedSource && { isSharedWidget: true }),
  });

  if (source.prevName && source.prevName !== source.name) {
    const updateCitationsOrigin = useCopilotStore.getState().updateCitationsOrigin;
    updateCitationsOrigin(source.prevName, source.name);
  }

  const onUpdatedWidget = (dashId: string, widget: WidgetT, innerTab: string) => {
    if (activeDashboardId === dashId && innerTab === currentTab) {
      return dispatchUpdateWidget(widget.id, widget);
    }

    updateWidget(dashId, widget);
  };

  const endpointHeaders = source.endpointHeaders ?? [];
  for (const [dashId, widgets] of Object.entries(selectedWidgets)) {
    for (const w of widgets) {
      const widgetId = w.widgetId.replace(`${sourceName}-`, "");
      const widgetJson = source.widgets[widgetId];
      if (!widgetJson) {
        const newEndpoint = createWidgetEndpoint(w.endpoint?.url, endpointHeaders);
        const updatedWidget = {
          ...w,
          sourceName: source.name,
          endpoint: { ...w.endpoint, ...newEndpoint },
        };
        onUpdatedWidget(dashId, updatedWidget, w.innerTab);

        continue;
      }

      if (
        widgetId === widgetJson.type &&
        w.type === widgetJson.type &&
        isEndpointlessNativeWidget(widgetJson)
      ) {
        // Older refreshes generated this exact GET for native widgets which own their requests.
        const legacy = createWidgetEndpoint(
          createURLString("undefined", source.url),
          endpointHeaders,
        );
        const endpoint = isEqual(w.endpoint, legacy) ? undefined : w.endpoint;
        const name = w.isSharedWidget ? `shared-${source.name}` : source.name;
        onUpdatedWidget(dashId, { ...w, sourceName: name, endpoint }, w.innerTab);
        continue;
      }

      onUpdatedWidget(dashId, refreshCatalogWidget(w, widgetJson, source), w.innerTab);
    }
  }

  if (activeDashboardId && saveState) dispatchSaveState();
}
