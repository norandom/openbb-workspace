import type { ChartThemeParams } from "~/lib/state/tableChartThemes";
import colors from "~/styles/workspaceColors.module.css";

type Mode = "light" | "dark";

export function chartThemeMode(baseTheme: string | undefined, fallback: Mode): Mode {
  if (!baseTheme) return fallback;
  return baseTheme.endsWith("-dark") ? "dark" : "light";
}

// The settings preview can request either mode regardless of the document theme.
export function workspaceThemeColors(mode: Mode) {
  return {
    canvas: colors[`${mode}Canvas`],
    panel: colors[`${mode}Panel`],
    header: colors[`${mode}Header`],
    divider: colors[`${mode}Divider`],
    boundary: colors[`${mode}ControlBoundary`],
    text: colors[`${mode}Text`],
    secondary: colors[`${mode}SecondaryText`],
    stage: colors[`${mode}Stage`],
  };
}

export function workspaceChartParams(mode: Mode, saved: ChartThemeParams = {}) {
  const colors = workspaceThemeColors(mode);
  return {
    foregroundColor: colors.text,
    subtleTextColor: colors.secondary,
    axisColor: colors.boundary,
    gridLineColor: colors.divider,
    backgroundColor: colors.panel,
    borderColor: colors.boundary,
    ...saved,
    textColor: saved.textColor ?? saved.foregroundColor ?? colors.text,
  };
}
