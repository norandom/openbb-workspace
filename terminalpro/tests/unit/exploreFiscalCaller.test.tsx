import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { Review } from "~/components/Widgets/EquityAnalysis/Review";
import type { Annual } from "~/components/Widgets/EquityAnalysis/snapshot";
import { archive, line } from "./fixtures/specialistCallers";

vi.mock("~/components/Widgets/EquityAnalysis/Verification", () => ({
  Verification: () => null,
}));
vi.mock("~/components/Widgets/EquityAnalysis/Chart", () => ({
  default: ({
    activeIndex,
    onInspect,
  }: {
    activeIndex?: number;
    onInspect?: (i: number) => void;
  }) => (
    <button type="button" onClick={() => onInspect?.(0)}>
      Chart row {activeIndex}
    </button>
  ),
}));
it("keeps the active mark and source selector on the same fiscal row in both directions", () => {
  const points = [2022, 2023, 2024].map((year) => ({ ...line.points[0], year }));
  const data = {
    ...archive,
    periodEnds: points.map((p) => `${p.year}-06-30`),
    lines: [{ ...line, note: "", points }],
    close: null,
    runs: [],
  } as unknown as Annual;
  render(<Review data={data} />);
  const selector = screen.getByLabelText("Source fiscal year");
  fireEvent.click(screen.getByText("Chart row 2"));
  expect(selector).toHaveValue("0");
  fireEvent.change(selector, { target: { value: "1" } });
  expect(screen.getByText("Chart row 1")).toBeTruthy();
});
