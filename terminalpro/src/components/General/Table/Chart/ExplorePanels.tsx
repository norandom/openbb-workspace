import { type ReactNode, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { useAgGridContext } from "../hooks/useTableContext";
import { ExplorePanelContext } from "./ExploreControls";

export function ExplorePanels({
  chart,
  source,
}: {
  chart: ReactNode;
  source: ReactNode;
}) {
  const { gridRef } = useAgGridContext();
  const [focused, setFocused] = useState(false);
  const chartPanel = useRef<HTMLElement>(null);
  const sourcePanel = useRef<HTMLElement>(null);
  function toggleFocus() {
    flushSync(() => setFocused(!focused));
    chartPanel.current?.querySelector<HTMLElement>(".explore-viewport")?.focus();
  }
  function focusTable() {
    flushSync(() => setFocused(false));
    const api = gridRef.current?.api;
    const column = api?.getAllDisplayedColumns()[0];
    sourcePanel.current?.focus();
    if (!api || !column || !api.getDisplayedRowCount()) return;
    const rowIndex = api.getSelectedNodes()[0]?.rowIndex ?? 0;
    api.ensureIndexVisible(rowIndex);
    api.ensureColumnVisible(column);
    api.setFocusedCell(rowIndex, column);
  }
  return (
    <ExplorePanelContext.Provider value={{ focused, toggleFocus, focusTable }}>
      <div className="qopenbb-explore-panes" data-chart-focused={focused || undefined}>
        <section ref={chartPanel} aria-label="Chart" className="explore-chart">
          {chart}
        </section>
        <section
          ref={sourcePanel}
          tabIndex={-1}
          hidden={focused}
          aria-label="Source observations"
          className="explore-evidence"
        >
          {source}
        </section>
      </div>
    </ExplorePanelContext.Provider>
  );
}
