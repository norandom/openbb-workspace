import { expect, it } from "vitest";
import { projectCallerTheme } from "~/components/General/Table/Chart/caller/themeInputs";
import { getDefaultAgGridThemeParams } from "~/components/General/Table/hooks/constants";

it.each([
  ["dark", "#0e151d", "#1b2836", "#e4edf5", "#8193a6", "#2a3846"],
  ["light", "#f8fafc", "#e6edf4", "#25364a", "#596f82", "#c4d1de"],
] as const)("resolves the %s preview independently of the document mode", (mode, panel, header, text, axis, divider) => {
  expect(getDefaultAgGridThemeParams(mode)).toMatchObject({
    fontSize: 13,
    headerBackgroundColor: header,
    altHeaderBackgroundColor: header,
    evenRowBackgroundColor: panel,
    selectedRowBackgroundColor: header,
    accentColor: text,
    foregroundColor: text,
  });
  expect(getDefaultAgGridThemeParams(mode).rowHoverColor).not.toBe(header);
  const chart = projectCallerTheme(mode, [], {});
  expect(chart.colors).toMatchObject({ textColor: text, chartBackgroundColor: panel });
  expect(chart.overrides.common).toMatchObject({
    legend: { item: { label: { color: text } } },
    axes: {
      number: { line: { stroke: axis }, gridLine: { style: [{ stroke: divider }] } },
    },
  });
});

it("retains explicit palette, series paint and typography through mode changes", () => {
  const saved = {
    palette: { fills: ["#7a31c0"], strokes: ["#421370"] },
    params: { textColor: "#234321" },
    overrides: { line: { series: { stroke: "#d70dce" } } },
  };
  for (const mode of ["light", "dark", "light"] as const) {
    const theme = projectCallerTheme(mode, ["saved"], { saved }, "line");
    expect(theme.palette).toEqual(saved.palette);
    expect(theme.overrides.line).toMatchObject({
      series: saved.overrides.line.series,
      legend: { item: { label: { color: saved.params.textColor } } },
    });
  }
});

it("keeps explicit table header and body settings ahead of mode defaults", () => {
  const saved = {
    fontSize: 17,
    selectedRowBackgroundColor: "#dd9900",
    accentColor: "#bc4352",
    backgroundColor: "#abc123",
    headerBackgroundColor: "#123abc",
    foregroundColor: "#013024",
  };
  for (const mode of ["dark", "light"] as const) {
    expect(getDefaultAgGridThemeParams(mode, saved)).toMatchObject({
      ...saved,
      altHeaderBackgroundColor: saved.headerBackgroundColor,
      evenRowBackgroundColor: saved.backgroundColor,
      headerTextColor: saved.foregroundColor,
    });
    expect(
      getDefaultAgGridThemeParams(mode, { ...saved, evenRowBackgroundColor: "#abcdef" })
        .evenRowBackgroundColor,
    ).toBe("#abcdef");
  }
});

it("resolves a saved Material dark profile consistently in a light Workspace", async () => {
  const { getCustomChartTheme } = await import(
    "~/components/General/Table/Chart/themes"
  );
  const { readChartTheme } = await import("~/components/ThemeSettings/chartThemeState");
  const { resolvePreviewAppearance } = await import(
    "~/components/ThemeSettings/chartThemePreviewAppearance"
  );
  const saved = {
    baseTheme: "ag-material-dark" as const,
    palette: { fills: ["#fc55fc"] },
    params: {},
  };
  const theme = getCustomChartTheme(saved);
  const chart = projectCallerTheme("light", ["saved"], { saved: theme });
  const preview = resolvePreviewAppearance(readChartTheme(saved, "light"), "light");
  expect(theme.baseTheme).toBe("ag-material-dark");
  expect(chart.colors).toMatchObject({
    base: "ag-default-dark",
    textColor: "#e4edf5",
    backgroundColor: "#0e151d",
  });
  expect(preview).toMatchObject({
    color: chart.colors.textColor,
    backgroundColor: chart.colors.backgroundColor,
  });
  expect(chart.palette.fills).toEqual(saved.palette.fills);
});
