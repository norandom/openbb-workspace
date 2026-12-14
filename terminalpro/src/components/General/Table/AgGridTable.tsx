import {
  fieldNames,
  incompatible,
  selectNative,
  sourceRow,
  visibleIndices,
} from "./nativeTableRows";
import "./chartSourceTable.css";
import type { RefObject } from "react";
import { useCallback, useMemo, useRef } from "react";
import DraggableCard from "~/components/DraggableCard";
import { HideOnResize } from "~/components/DraggableCard/SetLoadingOnResize";
import { AdvancedSelect } from "~/components/NewAdvancedSelect";
import { useWidgetContext } from "~/components/Widget.context";
import ObservationInspector from "~/components/Widgets/CompanyResearch/ObservationInspector";
import { FINANCIAL_RATIOS } from "~/components/Widgets/Equity/ComparisonAnalysis/constants";
import { useStateReducer } from "~/hooks/useStateReducer";
import { tableListing, nativeInputs } from "~/lib/exploration/journey/capture";
import type { Listing } from "~/lib/exploration/journey/types";
import type { FinancialEvidence } from "~/lib/companyResearch/financialEnvelope";
import { galleryDatasets, type SpecialistSource } from "~/lib/exploration/recipe";

import { useAppStore } from "~/lib/state/app";
import { useShallowThemeStore } from "~/lib/state/theme";
import { cn } from "~/lib/utils";
import { getContextMenuItems, onPivotModeChanged } from "./AgGridUtils";
import { ChartViewButton, ChartViewElement } from "./Chart/AgChartView";
import { useReopenSource } from "./Chart/ExploreEntry";
import useChartOptions, {
  useChartToolPanelAction,
} from "./Chart/hooks/useChartOptions";
import { JourneyHost } from "./Chart/JourneyHost";
import { SpecialistEntry } from "./Chart/SpecialistEntry";
import { FRED_WIDGET } from "./fredExploration";
import {
  AgGridProvider,
  useAgExportFuncs,
  useAgGridContext,
  useColumnVisibility,
  useQuickActionsSettings,
} from "./hooks";
import type { AgGridEvents } from "./hooks/types";
import { PeriodParams, useWidgetParamsPositions } from "./NavBar/QueryParams";
import { nativeChart, nativeEdition, priceDestination } from "./nativeEdition";
import TableSettings from "./SubMenus/TableSettings";
import {
  captureTableReturn,
  FredActions,
  tableRowSelection,
  useTableRevision,
} from "./TableExploration";

import { type AgGridTableState, useGetTableData } from "./useTableData";

export { FredActions } from "./TableExploration";
export { useGetTableData } from "./useTableData";

const DISPLAY_CURRENCY_WIDGETIDS = [
  "insider_trading",
  "stock_ownership",
  "dividend_payment",
  "analyst_consensus",
];

export default function AgGridTable() {
  const { updateWidget, widget, widgetFromJSON } = useWidgetContext();

  const fred = String(widget.widgetId) === FRED_WIDGET;
  const native =
    !!nativeChart(String(widget.widgetId)) ||
    Object.hasOwn(galleryDatasets, String(widget.widgetId));
  const pane = useRef<HTMLDivElement>(null);
  const decimalDigits = useShallowThemeStore((s) => s.decimalDigits);

  const decimalDigitsToUse = widget?.storage?.decimalDigits ?? decimalDigits;

  const [state, dispatch] = useStateReducer<AgGridTableState>({
    decimalDigitsSettings: decimalDigitsToUse,
    selectedGroup: widget?.storage?.selectedGroup ?? "liquidity",
    failingUrl: undefined,
    enableSettings: {
      enableStats: !!widget.storage?.enableStats,
      enableAdvanced: !!widget.storage?.enableAdvanced,
      enablePagination: widget.storage?.enablePagination,
      enableFormulas: !!widget.storage?.enableFormulas,
    },
  });

  const chartView = widget.storage?.chartView?.enabled;
  const paired =
    chartView &&
    (widget.storage?.showSourceTable === true ||
      widget.widgetId?.startsWith("qopenbb_gallery_"));

  const {
    rowData,
    columnDefs,
    gridOptions,
    isLoading,
    dataUpdatedAt,
    error,
    lifecycle,
    reconciliation,
  } = useGetTableData(state, dispatch);

  const quickActions = useQuickActionsSettings(widget?.storage?.transpose);

  const handleSave = useColumnVisibility(
    state.decimalDigitsSettings,
    state.enableSettings,
  );

  const contextMenuItems = useCallback(
    (params: Parameters<typeof getContextMenuItems>[0]) => {
      const enableChart =
        widget?.external ?? widgetFromJSON?.data?.table?.enableCharts ?? false;

      return getContextMenuItems(params, { enableChart, widgetId: widget?.id });
    },
    [widget?.external, widgetFromJSON?.data?.table?.enableCharts],
  );

  const showCurrency = useMemo(
    () => DISPLAY_CURRENCY_WIDGETIDS.includes(widget?.widgetId ?? ""),
    [],
  );

  const agChartViewProps = useChartOptions();
  const chartToolPanelActions = useChartToolPanelAction();

  const extraSettings = useMemo(() => {
    return [quickActions, ...(chartView ? chartToolPanelActions : [])];
  }, [chartView, quickActions, chartToolPanelActions]);

  const exportFns = useAgExportFuncs();

  const { renderRow0Params, renderBelowNavbarRows } = useWidgetParamsPositions();

  const onColumnPivotModeChanged = useCallback(
    (event: AgGridEvents) => onPivotModeChanged(event, updateWidget),
    [updateWidget],
  );

  return (
    <DraggableCard
      aiEnabled={true}
      aiData={rowData}
      failingUrl={reconciliation && lifecycle.evidence ? undefined : state.failingUrl}
      showActionsSettings={true}
      onSaveSettings={handleSave}
      settingsModalChildren={
        <TableSettings
          decimalDigitsSettings={state.decimalDigitsSettings}
          setDecimalDigitsSettings={(decimalDigitsSettings) =>
            dispatch({ decimalDigitsSettings })
          }
          enableSettings={state.enableSettings}
          setEnableSettings={(enabled) =>
            dispatch({ enableSettings: (prev) => ({ ...prev, ...enabled }) })
          }
        />
      }
      lastUpdated={dataUpdatedAt}
      loading={reconciliation && lifecycle.evidence ? false : isLoading}
      exportFns={exportFns}
      elementRightNextToTitle={renderRow0Params}
      elementBelowNavbar={renderBelowNavbarRows}
      elementNextToTitle={
        <>
          <PeriodParams />
          {widget.widgetId === "financial_ratios" && (
            <AdvancedSelect
              className="obb-parameter"
              popupWidth={200}
              label={
                FINANCIAL_RATIOS.find((r) => r.value === state.selectedGroup)?.label ??
                "Ratio"
              }
              selected={state.selectedGroup}
              onSelect={(selectedGroup) => {
                if (!selectedGroup) return;
                updateWidget?.((prev) => ({
                  ...prev,
                  storage: {
                    ...prev.storage,
                    selectedGroup: String(selectedGroup),
                  },
                }));
                dispatch({ selectedGroup: String(selectedGroup) });
              }}
              values={FINANCIAL_RATIOS as unknown as { label: string; value: string }[]}
            />
          )}
        </>
      }
      error={
        (reconciliation && lifecycle.status === "stale" ? false : error) ||
        rowData?.length === 0
      }
      extraNavbarElements={
        <>
          {(!!widget?.storage?.chartView ||
            widget?.external ||
            widgetFromJSON?.data?.table?.enableCharts) && <ChartViewButton />}
          {lifecycle && (
            <ObservationInspector
              evidence={lifecycle.evidence ?? null}
              lifecycle={lifecycle}
            />
          )}
        </>
      }
      errorMessage={
        reconciliation && !reconciliation.allowRequest
          ? (reconciliation.reason ?? "Select a company")
          : widget?.external
            ? error?.message
            : "No results found"
      }
      extraSettings={extraSettings}
    >
      {reconciliation && lifecycle.status === "stale" && (
        <p role="status" className="text-xs px-2">
          Stale data. Acquired: {lifecycle.evidence.acquiredAt ?? "unknown"}. Refresh
          failed: {lifecycle.failedAt}.
        </p>
      )}
      {reconciliation && !reconciliation.allowRequest && reconciliation.reason && (
        <p role="status" className="text-xs px-2">
          {reconciliation.reason}
        </p>
      )}
      <JourneyHost>
        {native && (
          <NativeActions
            listing={
              lifecycle.status === "success"
                ? tableListing(reconciliation?.selection)
                : undefined
            }
            evidence={lifecycle.evidence}
            pane={pane}
            widget={String(widget.widgetId)}
          />
        )}
        {fred && <FredActions lifecycle={lifecycle} pane={pane} />}
      </JourneyHost>
      <div className={paired ? "qopenbb-chart-pair" : "contents"}>
        <div className={paired ? "qopenbb-chart-pair-layout" : "contents"}>
          {chartView && (
            <div className={paired ? "qopenbb-chart-pane" : "contents"}>
              {paired && (
                <h3 className="qopenbb-pane-heading">
                  <span>01</span>Chart
                </h3>
              )}
              <ChartViewElement />
            </div>
          )}
          <div
            ref={pane}
            className={cn("flex grow h-full", {
              "h-[calc(100%-20px)]": showCurrency && !chartView,
              "h-[calc(100%-6px)] min-h-[100px]": !(showCurrency || chartView),
              "h-0 w-0 max-h-0": chartView && !paired,
              "qopenbb-source-pane": paired,
            })}
          >
            {paired && (
              <h3 className="qopenbb-pane-heading">
                <span>02</span>Source observations
              </h3>
            )}
            <AgGridProvider
              {...((fred || native) && { rowSelection: tableRowSelection })}
              columnDefs={columnDefs}
              rowData={rowData}
              getContextMenuItems={contextMenuItems}
              gridOptions={gridOptions}
              onColumnPivotModeChanged={onColumnPivotModeChanged}
              {...agChartViewProps}
            />
          </div>
        </div>
      </div>
      <HideOnResize>
        {showCurrency && widget.data?.mainTicker?.currency && (
          <p className="text-light-300 dark:text-light-600 text-xs mt-1">
            {`Current Currency: ${widget.data?.mainTicker?.currency}`}
          </p>
        )}
      </HideOnResize>
    </DraggableCard>
  );
}

function LiveDestination({ symbol }: { symbol: string }) {
  const href = useAppStore((s) => priceDestination(s.items, symbol));
  return href ? (
    <a href={href} target="_blank" rel="noreferrer">
      Start live investigation · {symbol}
    </a>
  ) : (
    <span>
      Start live investigation unavailable · no installed price view for {symbol}
    </span>
  );
}

export function NativeActions({
  widget,
  evidence,
  listing,
  pane,
}: {
  widget: string;
  evidence: FinancialEvidence | null;
  listing?: Listing;
  pane: RefObject<HTMLElement | null>;
}) {
  const { gridRef } = useAgGridContext();
  const api = gridRef.current?.api;
  useTableRevision(api);
  const reopened = useReopenSource();
  const saved =
    reopened && reopened.widget === widget && "field" in reopened
      ? reopened
      : undefined;
  const edition = evidence && nativeEdition(widget, evidence);
  const fields = edition ? fieldNames(edition) : [];
  const focused = api?.getFocusedCell()?.column.getColId();
  const chart = nativeChart(widget);
  const preferred = chart?.[2];
  const field =
    saved?.field ??
    (focused && fields.includes(focused) ? focused : preferred ? preferred : fields[0]);
  const original = evidence?.originalRows ?? [];
  const indices = saved
    ? original.map((_, i) => i)
    : api && !api.isDestroyed()
      ? visibleIndices(api, original, field)
      : [];
  const rows =
    edition && field && fields.includes(field)
      ? indices.map((i) => sourceRow(edition, original[i], i, field))
      : [];
  const label = chart?.[1] ?? "Fixed historical gallery";
  if (!edition || !rows.length || rows.some((row) => !row))
    return (
      <span role="status">{label} · Explore unavailable for these observations</span>
    );
  const { included, measures } = selectNative(
    edition,
    original,
    rows,
    fields,
    indices,
    saved,
  );
  if (!included.length)
    return <span role="status">{label} · No matching observations</span>;
  if (incompatible(included))
    return (
      <span role="status">{label} · Select one listing and compatible periods</span>
    );
  const dates = included.map((r) => r.ref.period).sort();
  const symbol = included[0].ref.instrument;
  const source: SpecialistSource = {
    widget: widget as SpecialistSource["widget"],
    symbol,
    field,
    start: dates[0],
    end: dates[dates.length - 1],
    cutoff: edition.kind !== "gallery" ? edition.revision : edition.meta.observationEnd,
    edition: edition.kind !== "gallery" ? "live" : "historical",
  };
  return (
    <div className="qopenbb-fred-selection">
      <span>
        {label} · {edition.revision} · {field} · {included.length} included ·{" "}
        {original.length - included.length} excluded
      </span>
      <SpecialistEntry
        title={`${label} · ${edition.kind === "gallery" ? edition.revision : included[0].ref.basis}`}
        listing={listing}
        inputs={
          edition.kind !== "gallery"
            ? nativeInputs(edition.meta.effective_query)
            : undefined
        }
        rows={measures}
        source={source}
        savedTarget={!!saved}
        captureReturn={(mode) => captureTableReturn(api, pane.current, mode)}
      />
      {edition.kind === "gallery" && <LiveDestination symbol={symbol} />}
    </div>
  );
}
