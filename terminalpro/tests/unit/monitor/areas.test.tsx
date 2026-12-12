import { fireEvent, render, screen, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { SlotContext, Surface } from "~/components/Widgets/Monitor/Surface";
import type { MonitorSlot } from "~/lib/monitor/slot";
import { app } from "./app";

const views = Object.values(app.tabs).map(({ id, layout: [item] }) => ({
  role: item.state.storage.monitor.role,
  view: item.state.storage.monitor.view,
  tab_id: id,
  widget_id: id,
}));
const slot = {
  active: views[0],
  navId: "nav",
  state: {
    views,
    schema_version: "monitor-v1",
    active_role: "macro",
    version: 0,
    window: {
      start: "2026-03-01",
      end: "2026-03-31",
      cutoff: "2026-03-31T02:11:00Z",
      zone: "UTC",
    },
  },
} as MonitorSlot;
const rows = Array.from({ length: 9 }, (_, i) => ({
  id: i ? `test${i}` : "fred:DFII10",
  name: `Test ${i}`,
  unit: "%",
  group: i < 6 ? "Rates" : "Funding",
  last: "2.12",
  previous: "+7 bp",
  window: "−6 bp",
  trend: [2, 2.05, 2.12],
  date: "31 Mar",
}));
const sources = Array.from({ length: 5 }, (_, i) => ({
  date: `2026-03-${31 - i}`,
  value: "2.1200",
  unit: "%",
  field: "Level",
}));

it("retains the saved window, selection and evidence destination without inventing observations", () => {
  render(
    <SlotContext.Provider value={slot}>
      <Surface instanceId={slot.active.widget_id} />
    </SlotContext.Provider>,
  );
  expect(screen.getByText(/2026-03-01/)).toBeVisible();
  expect(screen.getByText(/02:11/)).toHaveTextContent(/UTC/);
  const evidence = screen.getByRole("link", { name: /evidence/i });
  expect(
    document.getElementById(evidence.getAttribute("href")!.slice(1)),
  ).toHaveTextContent(/Verify/i);
  expect(screen.getByRole("table", { name: /watchlist/i })).toHaveTextContent("DFII10");
  expect(screen.queryByText("2.1200")).toBeNull();
});
it("orders five areas, retains grouped row identity, signed labels, trend text and full source precision", () => {
  const onEvidence = vi.fn();
  const { container } = render(
    <SlotContext.Provider value={slot}>
      <Surface
        instanceId={slot.active.widget_id}
        rows={rows}
        sources={sources}
        history="History details"
        context="Context details"
        verify="Calculation"
        onEvidence={onEvidence}
      />
    </SlotContext.Provider>,
  );
  expect(
    Array.from(container.querySelectorAll("[data-area]"), (node) =>
      node.getAttribute("data-area"),
    ),
  ).toEqual(["monitor", "history", "source", "context", "verify"]);
  const table = within(screen.getByRole("table", { name: /watchlist/i }));
  expect(table.getAllByRole("columnheader")).toHaveLength(8);
  expect(table.getAllByRole("rowheader")).toHaveLength(9);
  expect(table.getByText("Rates")).toBeVisible();
  expect(table.getByText("Funding")).toBeVisible();
  const current = table.getByText("DFII10").closest("tr")!;
  expect(current).toHaveAttribute("aria-current", "true");
  expect(current).toHaveTextContent("+7 bp");
  expect(current).toHaveTextContent("−6 bp");
  expect(within(current).getByRole("img")).toHaveAccessibleName(/2, 2.05, 2.12/);
  for (const { date } of sources) expect(screen.getByText(date)).toBeVisible();
  expect(screen.getAllByText("2.1200")).toHaveLength(5);
  for (const name of [/source rows/i, /method/i, /checks/i])
    fireEvent.click(screen.getByRole("button", { name }));
  expect(onEvidence.mock.calls).toEqual([["source"], ["method"], ["checks"]]);
});
it("displays short listing symbols while preserving the venue-qualified selection key", () => {
  const id = `fmp:NASDAQ:MSFT:USD:identified:${"a".repeat(64)}`;
  const onSelect = vi.fn();
  const active = {
    ...slot.active,
    view: { ...slot.active.view, selected: id, members: [id] },
  };
  render(
    <SlotContext.Provider value={{ ...slot, active }}>
      <Surface instanceId={active.widget_id} onSelect={onSelect} />
    </SlotContext.Provider>,
  );
  expect(screen.getByRole("heading", { name: /verify · MSFT/i })).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "MSFT" }));
  expect(onSelect).toHaveBeenCalledWith(id);
});

it("keeps the series institution in the chart heading with the active role's own context", () => {
  render(
    <SlotContext.Provider value={slot}>
      <Surface
        instanceId={slot.active.widget_id}
        market={{
          rows,
          heading: "DFII10 · Board of Governors",
          detail: "Daily series",
          context: "Like-unit changes",
          contextTitle: "Rate changes",
          watchlistTitle: "Rates and conditions",
          footer: "Source attribution",
        }}
      />
    </SlotContext.Provider>,
  );
  expect(
    screen.getByRole("heading", { name: /DFII10 · Board of Governors/ }),
  ).toBeVisible();
  expect(screen.getByRole("heading", { name: /Rate changes/ })).toBeVisible();
  expect(screen.getByText("Daily series")).toBeVisible();
  expect(screen.getByText("Source attribution")).toBeVisible();
  expect(screen.getByText("Test 5")).toBeVisible();
});
