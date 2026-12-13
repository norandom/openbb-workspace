import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { AllCommunityModule, ModuleRegistry } from "ag-grid-community";
import { forwardRef, useEffect, useState } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { apiClient } from "~/api/api";
import { Explore } from "~/components/General/Table/Chart/Explore";
import { createSelection } from "~/lib/exploration/selection";
import { useAppStore } from "~/lib/state/app";
import { explorationFixtures } from "./fixtures";

vi.unmock("ag-grid-community");
vi.unmock("~/components/General/Table/hooks");
vi.mock("~/components/General/Table/Chart/echarts/EChartsHost", () => ({
  EChartsHost: forwardRef(({ options, onResize }: any, _ref) => {
    useEffect(() => onResize({ width: 800, height: 500 }), []);
    return <output data-testid="plot-options">{JSON.stringify(options.series)}</output>;
  }),
}));

// jsdom does not implement the native dialog top layer.
HTMLDialogElement.prototype.showModal = function () {
  this.open = true;
};
HTMLDialogElement.prototype.close = function () {
  this.open = false;
};
ModuleRegistry.registerModules([AllCommunityModule]);
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const { dated, handoff } = explorationFixtures;
function Parent() {
  const [opener, setOpener] = useState<HTMLButtonElement | null>(null);
  const selection = createSelection({
    rows: dated.rows,
    rowIds: handoff.opening.selectedRowIds,
    revision: handoff.opening.viewRevision,
    bindings: [handoff.inspect],
  });
  if (selection.status !== "ready") throw new Error(selection.reason);
  return (
    <main>
      <button type="button" onClick={(event) => setOpener(event.currentTarget)}>
        Explore
      </button>
      {opener && (
        <Explore
          title="Real yield"
          cutoff="2024-03-04 UTC"
          selection={selection}
          returnFocus={opener}
          onClose={() => setOpener(null)}
        />
      )}
    </main>
  );
}

it("edits a disposable native chart and grid, isolates shortcuts and restores focus", async () => {
  const fetcher = vi.fn();
  const shortcut = vi.fn();
  const write = vi.spyOn(useAppStore.getState(), "updateWidget");
  const download = vi.spyOn(HTMLAnchorElement.prototype, "click");
  vi.stubGlobal("fetch", fetcher);
  document.addEventListener("keydown", shortcut);
  try {
    render(<Parent />);
    const opener = screen.getByRole("button", { name: "Explore" });
    fireEvent.click(opener);
    const dialog = screen.getByRole("dialog", { name: "Real yield" });
    const close = within(dialog).getByRole("button", { name: "Return" });
    await within(dialog).findByRole("button", { name: "Line. Selected" });
    const plot = within(dialog).getByTestId("plot-options");
    await waitFor(() => expect(plot.textContent).toContain("1.84"));
    expect(plot.textContent).toContain("1.85");
    expect(plot.textContent).not.toContain("1.82");
    const table = within(dialog).getByRole("grid");
    expect(table.querySelectorAll('[row-id="yield:0229"]').length).toBeGreaterThan(0);
    expect(within(table).getByText("1.840")).toBeInTheDocument();
    expect(
      within(dialog).queryByRole("button", { name: /export|download/i }),
    ).toBeNull();
    fireEvent.click(within(dialog).getByRole("button", { name: "Grouped Bar" }));
    await within(dialog).findByRole("button", { name: "Grouped Bar. Selected" });
    fireEvent.mouseDown(within(dialog).getByRole("tab", { name: "Set Up" }));
    const category = await within(dialog).findByRole("combobox", { name: "Category" });
    fireEvent.change(category, { target: { value: "instrument" } });
    await waitFor(() => expect(category).toHaveValue("instrument"));
    expect(fireEvent.keyDown(close, { key: "s", ctrlKey: true, shiftKey: true })).toBe(
      false,
    );
    expect(fireEvent.keyDown(document, { key: "s", metaKey: true })).toBe(false);
    expect(shortcut).not.toHaveBeenCalled();
    fireEvent.click(close);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(opener).toHaveFocus();
    fireEvent.click(opener);
    expect(
      await screen.findByRole("button", { name: "Line. Selected" }),
    ).toBeInTheDocument();
    for (const effect of [write, fetcher, apiClient.get, apiClient.post, download])
      expect(effect).not.toHaveBeenCalled();
  } finally {
    document.removeEventListener("keydown", shortcut);
  }
});
