import { init } from "echarts";
import { beforeEach, expect, it, vi } from "vitest";
import {
  groupedBarBounds,
  groupedBarSeriesGeometry,
} from "../../../src/components/General/Table/Chart/echarts/chartKeyboardGeometry";
import type {
  ChartKeyboardRect,
  GroupedBarKeyboardPlan,
} from "../../../src/components/General/Table/Chart/echarts/chartKeyboardTypes";
import { createLifecycleKeyboard } from "../../../src/components/General/Table/Chart/echarts/lifecycleKeyboard";

interface PaintedChart {
  getModel(): {
    queryComponents(filter: { mainType: string; id: string }): {
      getData(): { getItemGraphicEl(index: number): { shape: ChartKeyboardRect } };
    }[];
  };
}

beforeEach(() =>
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
    measureText: (text: string) => ({ width: text.length * 6 }),
  } as CanvasRenderingContext2D),
);

it("shows the native HTML tooltip for a keyboard-focused series through the public action contract", () => {
  const container = document.createElement("div");
  document.body.append(container);
  const chart = init(container, undefined, {
    renderer: "svg",
    width: 600,
    height: 400,
  });
  const plan: GroupedBarKeyboardPlan = {
    kind: "grouped-bar",
    label: "Sample",
    gridId: "grid",
    xAxisId: "categories",
    yAxisId: "values",
    categories: ["Peter", "Mary"],
    series: [{ id: "tm", name: "TM", values: [60, 57] }],
    geometry: { barWidth: 12, barGap: 0.25 },
    focus: { color: "blue", backgroundColor: "white", borderWidth: 2 },
  };
  const options = {
    animation: false,
    grid: { id: "grid" },
    tooltip: {
      trigger: "item" as const,
      renderMode: "html" as const,
      className: "keyboard-tooltip",
      formatter: (item: any) => `${item.name}/${item.seriesName}/${item.value}`,
    },
    xAxis: {
      id: "categories",
      type: "category" as const,
      data: [...plan.categories],
    },
    yAxis: { id: "values", type: "value" as const },
    series: [
      {
        id: "tm",
        name: "TM",
        type: "bar" as const,
        ...groupedBarSeriesGeometry(plan.geometry),
        data: [60, 57],
      },
    ],
  };
  const binding = createLifecycleKeyboard({
    container,
    isActive: () => true,
    fail: (error) => {
      throw error;
    },
  });
  try {
    chart.setOption(options);
    binding.rendered(chart, { options, revision: 1, keyboardNavigation: plan });
    const plot = container.querySelector<HTMLElement>('[data-chart-keyboard="plot"]')!;
    plot.focus();
    expect(container.querySelector(".keyboard-tooltip")?.textContent).toBe(
      "Peter/TM/60",
    );
    plot.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight" }));
    expect(container.querySelector(".keyboard-tooltip")?.textContent).toBe(
      "Mary/TM/57",
    );
  } finally {
    binding.dispose();
    chart.dispose();
    container.remove();
  }
});

it("matches native bar graphic bounds after legend filtering and resize using only public coordinates in production", () => {
  const plan: GroupedBarKeyboardPlan = {
    kind: "grouped-bar",
    label: "Sample",
    gridId: "grid",
    xAxisId: "categories",
    yAxisId: "values",
    categories: ["Peter", "Mary"],
    series: [
      { id: "tm", name: "TM", values: [60, 57] },
      { id: "ym", name: "YM", values: [64, 93] },
      { id: "duration", name: "Duration", values: [120, 135] },
    ],
    geometry: { barWidth: 12, barGap: 0.25 },
    focus: { color: "blue", backgroundColor: "white", borderWidth: 2 },
  };
  const chart = init(null, undefined, {
    renderer: "svg",
    ssr: true,
    width: 600,
    height: 400,
  });
  chart.setOption({
    animation: false,
    grid: { id: "grid", left: 50, right: 30, top: 20, bottom: 40 },
    legend: { data: plan.series.map((s) => s.name) },
    xAxis: { id: "categories", type: "category", data: [...plan.categories] },
    yAxis: { id: "values", type: "value" },
    series: plan.series.map((s) => ({
      id: s.id,
      name: s.name,
      type: "bar",
      ...groupedBarSeriesGeometry(plan.geometry),
      data: [...s.values],
    })),
  });
  function check(selected: Record<string, boolean>) {
    for (const series of plan.series.filter((s) => selected[s.name] !== false)) {
      for (let index = 0; index < plan.categories.length; index++) {
        const bounds = groupedBarBounds(
          plan,
          selected,
          series.id,
          index,
          (finder, value) => chart.convertToPixel(finder, value) as number,
        );
        // The independent oracle is the native painted rectangle, not another geometry helper.
        const model = (chart as unknown as PaintedChart)
          .getModel()
          .queryComponents({ mainType: "series", id: series.id })[0];
        const shape = model.getData().getItemGraphicEl(index).shape;
        expect(bounds?.x).toBeCloseTo(shape.x);
        expect(bounds?.width).toBeCloseTo(shape.width);
        expect(bounds?.y).toBeCloseTo(Math.min(shape.y, shape.y + shape.height));
        expect(bounds?.height).toBeCloseTo(Math.abs(shape.height));
      }
    }
  }
  try {
    check({});
    chart.dispatchAction({ type: "legendUnSelect", name: "YM" });
    check({ YM: false });
    chart.resize({ width: 350, height: 260 });
    check({ YM: false });
    chart.dispatchAction({ type: "legendSelect", name: "YM" });
    check({});
  } finally {
    chart.dispose();
  }
});

it("activates only a visible linked datum by its current rendered ID across zoom, legend and revision changes", () => {
  const container = document.createElement("div");
  document.body.append(container);
  const chart = init(container, undefined, {
    renderer: "svg",
    width: 600,
    height: 400,
  });
  const select = vi.fn();
  const binding = createLifecycleKeyboard({
    container,
    isActive: () => true,
    fail: (error) => {
      throw error;
    },
  });
  const draw = (revision: number, mismatched = false) => {
    const points = [0, 1, 2, 3, 4].map((x) => ({
      id: `${revision}/${x}`,
      x,
      label: `Observation ${x}`,
    }));
    const options = {
      xAxis: { type: "value" as const, min: 0, max: 4 },
      yAxis: { type: "value" as const },
      dataZoom: [
        {
          type: "inside" as const,
          id: "openbb-navigator",
          filterMode: "filter" as const,
        },
      ],
      tooltip: {
        trigger: "item" as const,
        renderMode: "html" as const,
        className: "linked-tooltip",
        formatter: (item: any) => item.data.id,
      },
      legend: { data: ["Rates"] },
      series: [
        {
          id: "rates",
          name: "Rates",
          type: "line" as const,
          data: points.map(({ id, x }) => ({
            id: mismatched ? "different" : id,
            value: [x, x],
          })),
        },
      ],
    };
    chart.setOption(options, { notMerge: true });
    binding.rendered(chart, {
      options,
      revision,
      onDatumSelect: select,
      keyboardNavigation: {
        kind: "linked-cartesian",
        label: "Observations",
        series: [{ id: "rates", name: "Rates", points }],
      },
    });
  };
  try {
    draw(1);
    const plot = container.querySelector<HTMLElement>('[data-chart-keyboard="plot"]')!;
    const press = (key: string, ctrlKey = false) =>
      plot.dispatchEvent(
        new KeyboardEvent("keydown", { key, ctrlKey, cancelable: true }),
      );
    plot.focus();
    press("ArrowRight");
    press("Enter");
    expect(select).toHaveBeenLastCalledWith("1/1");
    chart.dispatchAction({ type: "dataZoom", start: 50, end: 100 });
    press(" ");
    expect(select).toHaveBeenLastCalledWith("1/2");
    expect(container.querySelector(".linked-tooltip")?.textContent).toBe("1/2");
    select.mockClear();
    expect(press("Enter", true)).toBe(true);
    chart.dispatchAction({ type: "legendToggleSelect", name: "Rates" });
    press("Enter");
    expect(select).not.toHaveBeenCalled();
    draw(2);
    press(" ");
    expect(select.mock.lastCall?.[0]).toMatch(/^2\//);
    select.mockClear();
    draw(3, true);
    press("Enter");
    expect(select).not.toHaveBeenCalled();
    binding.dispose();
    select.mockClear();
    press("Enter");
    expect(select).not.toHaveBeenCalled();
  } finally {
    binding.dispose();
    chart.dispose();
    container.remove();
  }
});
