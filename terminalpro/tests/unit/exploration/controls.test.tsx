import { render, screen, within } from "@testing-library/react";
import { type EChartsOption, init } from "echarts";
import { expect, it, vi } from "vitest";
import { ExploreSources } from "~/components/General/Table/Chart/ExploreSources";
import {
  navigateChart,
  withExploreNavigator,
} from "~/components/General/Table/Chart/echarts/navigatorCommand";
import { explorationFixtures } from "./fixtures";

vi.unmock("echarts");

it("changes the native viewport from its current slider extent and restores the full series", () => {
  const chart = init(null, null, {
    renderer: "svg",
    ssr: true,
    width: 580,
    height: 300,
  });
  const series = [{ type: "line" as const, data: [1, 2, 3, 4, 5] }];
  const extent = () =>
    (chart.getOption() as { dataZoom: { start: number; end: number }[] }).dataZoom[0];
  const base: EChartsOption = {
    animation: false,
    xAxis: { type: "category", data: ["a", "b", "c", "d", "e"] },
    yAxis: {},
    series,
  };
  try {
    chart.setOption(withExploreNavigator(base));
    navigateChart(chart, "in");
    expect(extent()).toMatchObject({ start: 25, end: 75 });
    navigateChart(chart, "right");
    expect(extent()).toMatchObject({ start: 50, end: 100 });
    navigateChart(chart, "left");
    expect(extent()).toMatchObject({ start: 25, end: 75 });
    chart.dispatchAction({ type: "dataZoom", start: 10, end: 30 });
    navigateChart(chart, "out");
    expect(extent()).toMatchObject({ start: 0, end: 40 });
    navigateChart(chart, "reset");
    expect(extent()).toMatchObject({ start: 0, end: 100 });
    expect(
      (chart.getOption() as { series: { data: number[] }[] }).series[0].data,
    ).toEqual(series[0].data);
  } finally {
    chart.dispose();
  }
});

it("attributes each series, including separate institutions and fiscal periods", () => {
  const [first, second] = explorationFixtures.paired.left;
  const one = { ...first.ref, institution: "Treasury", period: "FY 2023" };
  const two = { ...second.ref, institution: "Treasury", period: "FY 2024" };
  const other = {
    ...one,
    institution: "Other source",
    currency: "USD",
    scale: "millions",
  };
  render(
    <ExploreSources
      bindings={[
        { markId: "one", refs: [one, two], method: null },
        { markId: "two", refs: [other], method: null },
      ]}
    />,
  );
  const region = screen.getByRole("region", { name: "Series sources" });
  expect(
    within(region).getByText("fred / Treasury").closest("summary"),
  ).toHaveTextContent("FY 2023, FY 2024");
  const distinct = within(region).getByText("fred / Other source").closest("summary");
  expect(distinct).toHaveTextContent("USD · percent · Scale millions · real-yield");
  expect(distinct).not.toHaveTextContent("FY 2024");
});
