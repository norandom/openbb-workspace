import { describe, expect, it } from "vitest";
import { changeCallerChartType, resolveCallerChart } from "../../../src/components/General/Table/Chart/caller/chartInputs";
import { resolveApplicationAppearance } from "../../../src/components/General/Table/Chart/application/effectiveAppearance";
import { transitionApplicationAxisStructure } from "../../../src/components/General/Table/Chart/application/axisStructure";
import { initialApplicationSession, synchronizeApplicationSession } from "../../../src/components/General/Table/Chart/application/applicationSessionRuntime";
import { commitFamilyTransition } from "../../../src/components/General/Table/Chart/application/familyTransition";
import { sessionFixture } from "./applicationSessionFixture";

const definitions = [
  { field: "Category", chartDataType: "category" as const },
  ...["First", "Second", "Third"].map((field) => ({ field, chartDataType: "series" as const })),
];

describe("horizontal family caller transitions", () => {
  it("reconstructs physical axes while retaining distinct family ranges and inactive options", () => {
    const options = { bar: { title: { text: "Retained" } }, pie: { custom: "inactive" } };
    let widget = {
      id: "w", storage: { default: {
        chartModel: { chartType: "groupedColumn", chartOptions: options, custom: 17 },
        groupedColumn: { cellRange: { columns: ["Category", "First"] } },
        groupedBar: { cellRange: { columns: ["Category", "First", "Second"], rowStartIndex: 1 } },
        stackedBar: { cellRange: { columns: ["Category", "Second", "Third"], rowEndIndex: 2 } },
      } },
    };
    for (const family of ["groupedColumn", "groupedBar", "stackedBar", "groupedColumn"] as const) {
      widget = changeCallerChartType(widget, family);
      const result = resolveCallerChart(widget, {}, definitions);
      if (!result.valid) throw new Error(result.error);
      const horizontal = family === "groupedBar" || family === "stackedBar";
      expect(result.value.initialAxes.axes).toEqual([
        { id: "category", type: "category", direction: horizontal ? "y" : "x", position: horizontal ? "left" : "bottom", options: {} },
        { id: "number", type: "number", direction: horizontal ? "x" : "y", position: horizontal ? "bottom" : "left", options: {} },
      ]);
      expect(result.value.range.columnIds).toEqual(widget.storage.default[family].cellRange.columns);
      expect(result.value.range.originalRange).toEqual(widget.storage.default[family].cellRange);
      expect(widget.storage.default.chartModel.chartOptions).toEqual(options);
      expect(widget.storage.default.chartModel.custom).toBe(17);
      expect(widget.storage.default.chartModel).not.toHaveProperty("axes");
      const context = sessionFixture();
      const appearance = resolveApplicationAppearance({
        baseline: { ...context.local.baseline, chartType: family },
        generated: {}, family, theme: context.inputs.theme, precision: 0,
        seriesIds: ["First", "Second"], axisRuntime: result.value.initialAxes,
      });
      expect(appearance.valid).toBe(true);
      const moved = transitionApplicationAxisStructure({
        family, runtime: result.value.initialAxes, savedOptions: options,
        event: { panel: "axisStructure", axis: "category", edit: { field: "position", value: horizontal ? "right" : "top" } },
      });
      expect(moved.valid).toBe(true);
      if (moved.valid) expect(moved.value.runtime.axes[0]).toMatchObject({ direction: horizontal ? "y" : "x", position: horizontal ? "right" : "top" });
    }
  });
});

it("takes the new caller's axis orientation after each gallery commit", () => {
  const fixture = sessionFixture();
  let inputs = fixture.inputs;
  let storage = {};
  let state = initialApplicationSession(storage, inputs, 1);
  for (const family of ["groupedBar", "groupedColumn"] as const) {
    const changed = commitFamilyTransition(storage, { ...fixture, inputs, local: state.local }, state.local.baseline, family, undefined, true);
    if (changed.status !== "ready") throw Error(changed.status);
    storage = changed.value.storage;
    const widget = { id: "w", storage: { chartModel: { chartType: family } } };
    const next = resolveCallerChart(widget, {}, definitions);
    if (!next.valid) throw Error(next.error);
    inputs = { ...inputs, family, initialAxes: next.value.initialAxes };
    state = synchronizeApplicationSession(storage, inputs, {
      ...state, local: changed.value.local, pendingFamily: family,
    });
    expect(state.local.axes).toEqual(next.value.initialAxes);
  }
});
