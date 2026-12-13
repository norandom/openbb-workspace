import { fireEvent, render, screen } from "@testing-library/react";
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
