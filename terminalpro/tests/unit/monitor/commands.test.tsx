import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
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
const listings = ["LSE", "NYSE"].map((exchange) => ({
  key: exchange,
  kind: "listing" as const,
  exchange,
  issuer: "Alpha",
  ticker: "A",
  provider: "fmp",
  identifier: "A",
  currency: "USD",
  instrument_type: "stock" as const,
  share_class: "Class B",
  exposure: { reason: "Unknown" },
}));
function setup() {
  const handlers = {
    onSearch: vi.fn(async () => listings),
    onSelect: vi.fn(),
    onCompare: vi.fn(),
    onRefresh: vi.fn(),
    onEvidence: vi.fn(),
    onAdd: vi.fn(),
    onWindow: vi.fn(),
  };
  const { container } = render(
    <SlotContext.Provider value={slot}>
      <Surface instanceId={slot.active.widget_id} rows={rows} {...handlers} />
    </SlotContext.Provider>,
  );
  return {
    ...handlers,
    surface: container.querySelector(".monitor-surface")!,
    row: screen.getByRole("button", { name: "DFII10" }),
  };
}
function key(el: Element, key: string, options = {}) {
  return fireEvent.keyDown(el, { key, ...options });
}
it("moves rows, inspects, compares and scopes Verify commands", () => {
  const { row, onCompare, onEvidence, onSelect, surface } = setup();
  key(row, "ArrowDown");
  const next = screen.getByRole("button", { name: "test1" });
  expect(next).toHaveFocus();
  key(next, "Enter", { shiftKey: true });
  expect(onCompare).toHaveBeenCalledWith("test1");
  key(next, "ArrowUp");
  expect(row).toHaveFocus();
  key(row, "1");
  expect(onEvidence).not.toHaveBeenCalled();
  key(row, "Enter");
  expect(onSelect).toHaveBeenCalledWith(rows[0].id);
  const verify = surface.querySelector('[data-area="verify"]')!;
  expect(verify).toHaveFocus();
  for (const k of ["1", "2", "3"]) key(verify, k);
  expect(onEvidence.mock.calls).toEqual([["source"], ["method"], ["checks"]]);
  expect(screen.getByRole("status")).toHaveTextContent(/DFII10.*31 Mar.*%.*2.12/);
});
it("focuses a panel and closes help before restoring the row and scroll", () => {
  const { row, surface, onRefresh } = setup();
  row.focus();
  const table = surface.querySelector(".monitor-table")!;
  table.scrollTop = 33;
  key(row, "f");
  expect(surface).toHaveAttribute("data-focus", "monitor");
  key(row, "?");
  const close = within(screen.getByRole("dialog")).getByRole("button", {
    name: "Close",
  });
  key(close, "Escape");
  expect(surface).toHaveAttribute("data-focus", "monitor");
  expect(row).toHaveFocus();
  key(row, "Escape");
  expect(surface).not.toHaveAttribute("data-focus");
  expect(row).toHaveFocus();
  expect(table.scrollTop).toBe(33);
  key(row, "R", { shiftKey: true });
  expect(onRefresh).toHaveBeenCalledTimes(1);
});
it("disambiguates, confirms and adds a listing without hijacking typing", async () => {
  const { row, onAdd, onRefresh } = setup();
  row.focus();
  key(row, "/");
  const input = screen.getByRole("searchbox");
  expect(input).toHaveFocus();
  expect(key(input, "r")).toBe(true);
  expect(onRefresh).not.toHaveBeenCalled();
  fireEvent.change(input, { target: { value: "Alpha" } });
  const london = await screen.findByRole("button", {
    name: /Alpha.*LSE.*USD.*stock.*Class B/,
  });
  key(input, "ArrowDown");
  expect(london).toHaveFocus();
  key(london, "ArrowDown");
  const ny = screen.getByRole("button", { name: /NYSE/ });
  expect(ny).toHaveFocus();
  key(ny, "+");
  expect(onAdd).not.toHaveBeenCalled();
  key(ny, "Enter");
  key(ny, "+", { shiftKey: true });
  expect(onAdd).toHaveBeenCalledWith(listings[1]);
  expect(row).toHaveFocus();
});
it("yields modified, consumed, composing and out-of-scope events", () => {
  const { row, onRefresh } = setup();
  for (const options of [
    { ctrlKey: true },
    { metaKey: true },
    { altKey: true },
    { isComposing: true },
    { keyCode: 229 },
  ])
    expect(key(row, "r", options)).toBe(true);
  row.addEventListener("keydown", (event) => event.preventDefault(), { once: true });
  key(row, "r");
  key(document.body, "r");
  expect(onRefresh).not.toHaveBeenCalled();
});
it("edits a validated shared window and provides pointer actions", () => {
  const { onWindow, onCompare, onRefresh } = setup();
  const click = (name: RegExp) => fireEvent.click(screen.getByRole("button", { name }));
  click(/^Refresh$/);
  expect(onRefresh).toHaveBeenCalledTimes(1);
  click(/^Compare$/);
  expect(onCompare).toHaveBeenCalledWith(rows[0].id);
  click(/edit window/i);
  const zone = screen.getByLabelText("Zone");
  fireEvent.change(zone, { target: { value: "Invalid" } });
  click(/Apply/);
  expect(onWindow).not.toHaveBeenCalled();
  fireEvent.change(zone, { target: { value: "Europe/Berlin" } });
  click(/Apply/);
  expect(onWindow).toHaveBeenCalledWith({
    ...slot.state.window,
    zone: "Europe/Berlin",
  });
});
beforeAll(() => {
  Object.assign(HTMLDialogElement.prototype, {
    showModal() {
      this.open = true;
    },
    close() {
      this.open = false;
    },
  });
});
afterAll(() => {
  Reflect.deleteProperty(HTMLDialogElement.prototype, "showModal");
  Reflect.deleteProperty(HTMLDialogElement.prototype, "close");
});
