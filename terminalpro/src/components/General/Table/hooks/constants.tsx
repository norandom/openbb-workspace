import {
  colorSchemeDark,
  colorSchemeLight,
  createPart,
  type GridState,
  iconSetAlpine,
  themeAlpine,
} from "ag-grid-community";
import type { WidgetId } from "~/components/Widgets";
import type { ThemeDefaultParamsT } from "~/lib/state/tableChartThemes";
import { workspaceThemeColors } from "../workspaceThemeColors";

export const ignoreTranspose = ["institutional_ownership", "financial_ratios"] as const;

export const doAutoFitColumns = [
  "analyst_consensus",
  "key_metrics",
  "share_statistics",
  "dividend_payment",
  "company_filings",
  "institutional_ownership",
  "management_team",
  "earning_history",
  "watchlist",
  "analyst_price_target",
  "etf_holdings",
] as WidgetId[];

export const ignoreSources = [
  "rangeSelection",
  "cellSelection",
  "focusedCell",
  "scroll",
  // "pagination",
] as (keyof GridState | "gridInitializing" | "api")[];

const SHARED_PARAMS = {
  fontSize: 13,
  dataFontSize: "var(--ag-font-size)",
  wrapperBorder: false,
  columnBorder: false,
  headerRowBorder: false,
  pickerButtonBorder: false,
  pinnedColumnBorder: false,
  pickerButtonBackgroundColor: "transparent",
  pickerButtonFocusBorder: false,
  inputFocusBorder: false,
  inputFocusBackgroundColor: "transparent",
  borderRadius: 0,
  pickerButtonFocusBackgroundColor: "transparent",
  rowBorder: { width: 0.5 },
  headerColumnResizeHandleWidth: 1,
  cellHorizontalPadding: 7,
} as ThemeDefaultParamsT;

export const customCssPart = createPart({
  feature: "customCss",
  params: {
    altHeaderBackgroundColor: undefined,
    evenRowBackgroundColor: undefined,
  },
  css: `
.ag-header {
  background-color: var(--ag-alt-header-background-color, var(--ag-header-background-color)) !important;
}
.ag-row-even {
  background-color: var(--ag-even-row-background-color, var(--ag-background-color)) !important;
}
.ag-cell { font-variant-numeric: tabular-nums; }
.ag-cell-focus:focus-visible { outline: 2px solid var(--ag-accent-color) !important; outline-offset: -2px; }
.ag-status-bar {
  background-color: var(--ag-background-color) !important;
}
`,
});

function gridParams(mode: "light" | "dark") {
  const colors = workspaceThemeColors(mode);
  return {
    ...SHARED_PARAMS,
    accentColor: colors.text,
    foregroundColor: colors.text,
    textColor: colors.text,
    headerTextColor: colors.text,
    headerBackgroundColor: colors.header,
    altHeaderBackgroundColor: colors.header,
    headerColumnResizeHandleColor: colors.boundary,
    backgroundColor: colors.panel,
    evenRowBackgroundColor: colors.panel,
    oddRowBackgroundColor: colors.canvas,
    rowHoverColor: `color-mix(in srgb, ${colors.header} 55%, ${colors.panel})`,
    borderColor: colors.divider,
    inputBorder: { width: 1, color: colors.boundary },
    menuBorder: { width: 1, color: colors.boundary },
    menuBackgroundColor: colors.panel,
    panelBackgroundColor: colors.panel,
    columnDropCellBackgroundColor: colors.header,
    sideButtonBarBackgroundColor: colors.header,
    sideBarBackgroundColor: colors.panel,
    chromeBackgroundColor: colors.header,
    selectedRowBackgroundColor: colors.header,
  } as ThemeDefaultParamsT;
}

const themeParams = { dark: gridParams("dark"), light: gridParams("light") };

const darkTheme = themeAlpine
  .withPart(colorSchemeDark)
  .withPart(iconSetAlpine)
  .withPart(customCssPart)
  .withParams({ ...themeParams.dark });

const lightTheme = themeAlpine
  .withPart(colorSchemeLight)
  .withPart(iconSetAlpine)
  .withPart(customCssPart)
  .withParams({ ...themeParams.light });

export function getDefaultAgGridTheme(theme: "dark" | "light") {
  return theme === "dark" ? darkTheme : lightTheme;
}

export function getDefaultAgGridThemeParams(
  mode: "light" | "dark",
  saved: Partial<ThemeDefaultParamsT> = {},
) {
  const defaults = themeParams[mode];
  return {
    ...defaults,
    ...saved,
    altHeaderBackgroundColor:
      saved.altHeaderBackgroundColor ??
      saved.headerBackgroundColor ??
      defaults.altHeaderBackgroundColor,
    evenRowBackgroundColor:
      saved.evenRowBackgroundColor ??
      saved.backgroundColor ??
      defaults.evenRowBackgroundColor,
    textColor: saved.textColor ?? saved.foregroundColor ?? defaults.textColor,
    headerTextColor:
      saved.headerTextColor ?? saved.foregroundColor ?? defaults.headerTextColor,
  };
}
