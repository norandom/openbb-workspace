import { useMemo, useRef, useState } from "react";
import { WidgetContext } from "~/components/Widget.context";
import { WidgetTransactionContext } from "~/components/WidgetTransaction.context";
import { useWidgetUpdates } from "~/components/widgetSync/useWidgetUpdates";
import ObservationInspector from "~/components/Widgets/CompanyResearch/ObservationInspector";
import CompanyDocuments from "~/components/Widgets/CompanyDocuments/CompanyDocuments";
import { processAgGridTableData } from "~/components/Widgets/dataProcessors";
import { useShallowThemeStore } from "~/lib/state/theme";
import { AgGridProvider, Table } from "../hooks/useTableContext";
import { ExploreTable } from "./ExploreTable";
import type { DestinationBinding } from "./journeyAcquisition";
import type { DestinationReceipt } from "./journeyResponse";

type Props = { binding: DestinationBinding; receipt: DestinationReceipt };
export function JourneyWidget({ binding, receipt }: Props) {
  const initial = binding.widget;
  const owner = useWidgetUpdates({
    props: { uuid: initial.id, contextOverride: { widget: initial } },
    initial,
    storeUpdateWidget: () => {},
  });
  const widgetRef = useRef(owner.widget);
  widgetRef.current = owner.widget;
  const context = {
    uuid: initial.id,
    widget: owner.widget,
    widgetFromJSON: initial,
    isPreview: true,
    updateWidget: owner.submit,
    widgetRef,
    getWidget: () => widgetRef.current,
  };
  return (
    <WidgetContext.Provider value={context}>
      <WidgetTransactionContext.Provider value={owner.transactions}>
        {receipt.status === "documents" ? (
          <CompanyDocuments
            kind="news"
            provider="FMP"
            rows={receipt.documents.items}
            contextKey={receipt.revision}
          />
        ) : (
          <JourneyGrid receipt={receipt} binding={binding} />
        )}
      </WidgetTransactionContext.Provider>
    </WidgetContext.Provider>
  );
}
function JourneyGrid({
  receipt,
  binding,
}: Props & { receipt: Extract<DestinationReceipt, { status: "numeric" }> }) {
  const [chart, setChart] = useState(false);
  const decimalDigits = useShallowThemeStore((state) => state.decimalDigits);
  const { rowData, columnDefs } = useMemo(
    () =>
      processAgGridTableData(
        receipt.evidence.originalResponse,
        binding.widget,
        decimalDigits,
      ),
    [receipt, binding.widget, decimalDigits],
  );
  return (
    <>
      <button type="button" aria-expanded={chart} onClick={() => setChart(!chart)}>
        {chart ? "Close chart editor" : "Open chart editor"}
      </button>
      <ObservationInspector
        evidence={receipt.evidence}
        lifecycle={{
          status: "success",
          contextKey: receipt.evidence.contextKey,
          evidence: receipt.evidence,
        }}
      />
      {chart && <ExploreTable selection={receipt.view} />}
      <Table>
        <div aria-label={binding.widget.name} style={{ height: 320 }}>
          <AgGridProvider
            rowData={rowData}
            columnDefs={columnDefs}
            suppressCsvExport
            suppressExcelExport
            defaultColDef={{ sortable: true, filter: true, resizable: true }}
          />
        </div>
      </Table>
    </>
  );
}
