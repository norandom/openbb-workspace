import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useRef, useState } from "react";
import { expect, it } from "vitest";
import { useJourneyLocation } from "~/components/General/Table/Chart/JourneyNavigation";
import { useJourneyState } from "~/components/General/Table/Chart/JourneyWorkspace";
import type { JourneyEntry } from "~/components/General/Table/Chart/JourneyEntryContext";
import { mark } from "../../../../../../verification/market-monitor/tests/journey-contracts/examples";

it("restores the same AG Grid body cell across two grids with duplicate row and column IDs", async () => {
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
  function Mounted() {
    const workspace = useJourneyState({
      source: { widget: "qopenbb_market_monitor" },
      selection: mark,
      focus: { kind: "heading" },
    } as unknown as JourneyEntry);
    const [minimized, minimize] = useState(false);
    const panel = useRef<HTMLDialogElement>(null);
    useJourneyLocation(workspace, panel, minimized);
    if (minimized) return <button onClick={() => minimize(false)}>Reopen</button>;
    return (
      <dialog ref={panel}>
        <h2 tabIndex={-1}>Investigation</h2>
        <header>
          <button
            onClick={() => {
              workspace.park();
              minimize(true);
            }}
          >
            Minimize
          </button>
        </header>
        {["Source observations", "Peer observations"].map((grid) => (
          <section key={grid} aria-label={grid}>
            <div role="grid">
              <div role="row" row-id="same-row">
                {["period", "amount"].map((col) => (
                  <div
                    role="gridcell"
                    tabIndex={-1}
                    col-id={col}
                    key={col}
                    data-testid={grid + col}
                  >
                    {col}
                  </div>
                ))}
              </div>
            </div>
          </section>
        ))}
      </dialog>
    );
  }
  render(<Mounted />);
  screen.getByTestId("Peer observationsamount").focus();
  fireEvent.click(screen.getByText("Minimize"));
  fireEvent.click(screen.getByText("Reopen"));
  await waitFor(() =>
    expect(screen.getByTestId("Peer observationsamount")).toHaveFocus(),
  );
});
