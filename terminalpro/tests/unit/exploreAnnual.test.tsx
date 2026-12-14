import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { type ComponentProps, forwardRef } from "react";
import { expect, it, vi } from "vitest";
import type { EChartsHostProps } from "~/components/General/Table/Chart/echarts/EChartsHost";
import type { SpecialistEntry } from "~/components/General/Table/Chart/SpecialistEntry";
import {
  historicalAnnual,
  liveAnnual,
} from "~/components/Widgets/EquityAnalysis/annualEvidence";
import Chart from "~/components/Widgets/EquityAnalysis/Chart";
import {
  archive,
  day,
  digest,
  line,
  live,
  liveLine,
} from "./fixtures/specialistCallers";

let host: EChartsHostProps;
vi.mock("~/components/General/Table/Chart/echarts/EChartsHost", () => ({
  EChartsHost: forwardRef((props: EChartsHostProps, _ref) => {
    host = props;
    return null;
  }),
}));
vi.mock("~/components/General/Table/Chart/SpecialistEntry", () => ({
  SpecialistEntry: (props: ComponentProps<typeof SpecialistEntry>) => (
    <button type="button" disabled={!props.savedTarget}>
      Explore {props.rows.length} observations
    </button>
  ),
}));

it("links each fiscal mark to its parent source check and original report", async () => {
  const prior = { ...line.points[0], year: 2023, provider: -5, report: -2 };
  const points = [prior, ...line.points];
  const evidence = historicalAnnual(
    { ...archive, periodEnds: ["2023-06-30", day] },
    { ...line, points },
    "/archive",
  )!;
  const inspect = vi.fn();
  const view = render(
    <Chart
      evidence={evidence}
      points={points}
      unit="USD million"
      activeIndex={0}
      onInspect={inspect}
    />,
  );
  expect(
    await screen.findByRole("button", { name: "Explore 4 observations" }),
  ).toBeEnabled();
  expect(screen.getByLabelText("Signed residual")).toHaveTextContent("−3 USD million");
  fireEvent.click(screen.getByRole("button", { name: "FY2024" }));
  expect(inspect).toHaveBeenLastCalledWith(1);
  host.onDatumSelect?.(evidence.rows[2].ref.rowId);
  expect(inspect).toHaveBeenCalledTimes(2);
  view.rerender(
    <Chart
      evidence={evidence}
      points={points.map((p) => ({
        ...p,
        provider: p.provider / 1000,
        report: p.report / 1000,
      }))}
      unit="USD billion"
      activeIndex={1}
      onInspect={inspect}
    />,
  );
  expect(screen.getByLabelText("Signed residual")).toHaveTextContent(
    "+0.001 USD billion",
  );
  expect(screen.getByRole("link", { name: /issuer report/i })).toHaveAttribute(
    "href",
    expect.stringContaining("#page=45"),
  );
});

it("retains live raw decimal amounts and withholds an unsupported actual", async () => {
  const evidence = liveAnnual(live, liveLine, digest)!;
  const points = [{ year: 2024, label: day, provider: -0.00000201, report: null }];
  const view = render(
    <Chart evidence={evidence} points={points} unit="USD million" single />,
  );
  expect(
    await screen.findByRole("button", { name: "Explore 1 observations" }),
  ).toBeEnabled();
  expect(screen.getByText(/-2.0100 USD/)).toBeInTheDocument();
  expect(screen.queryByLabelText("Signed residual")).toBeNull();
  const assumed = {
    ...evidence,
    rows: evidence.rows.map((r) => ({ ...r, ref: { ...r.ref, basis: "forecast" } })),
  };
  view.rerender(<Chart evidence={assumed} points={points} unit="USD million" single />);
  expect(screen.queryByRole("button", { name: /Explore/ })).toBeNull();
  expect(
    screen.getByText(/checked annual observations unavailable/i),
  ).toBeInTheDocument();
});

it("recolors the mounted fiscal chart while retaining its signed source selection", async () => {
  const style = document.head.appendChild(document.createElement("style"));
  style.textContent = readFileSync("src/styles/workspace-surfaces.css", "utf8");
  const root = document.documentElement;
  const previous = root.classList.contains("dark");
  try {
    root.classList.remove("dark");
    const evidence = historicalAnnual(archive, line, "/archive")!;
    render(<Chart evidence={evidence} points={line.points} unit="USD million" />);
    const selected = screen.getByRole("button", { name: "FY2024" });
    expect(selected).toHaveAttribute("aria-pressed", "true");
    const series = host.options.series;
    const source = screen.getByLabelText("Signed residual").textContent;
    expect(host.options.color).toEqual(["#865000", "#006d79"]);
    root.classList.add("dark");
    await waitFor(() => expect(host.options.color).toEqual(["#ffb648", "#51d6dc"]));
    expect(host.options.xAxis).toMatchObject({ axisLabel: { color: "#a8b8c9" } });
    expect(host.options.series).toEqual(series);
    expect(screen.getByLabelText("Signed residual").textContent).toBe(source);
    expect(selected).toHaveAttribute("aria-pressed", "true");
  } finally {
    style.remove();
    root.classList.toggle("dark", previous);
  }
});
