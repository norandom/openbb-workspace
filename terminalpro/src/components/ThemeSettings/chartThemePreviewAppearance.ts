import { color } from "echarts";
import { chartThemeMode, workspaceThemeColors } from "../General/Table/workspaceThemeColors";
import type { ChartThemeState, ThemeMode } from "./chartThemeState";

export function previewColor(value: unknown, label: string): string {
  if (typeof value !== "string")
    throw new Error(`${label}: unsupported palette paint. Choose a plain color.`);
  if (!color.parse(value)) throw new Error(`${label}: invalid color '${value}'.`);
  return value;
}

function numeric(value: unknown, fallback: number, label: string, zero = false) {
  if (value === undefined || value === null || value === "") return fallback;
  if (
    typeof value !== "number" ||
    !Number.isFinite(value) ||
    (zero ? value < 0 : value <= 0)
  )
    throw new Error(
      `${label} must be a finite ${zero ? "nonnegative" : "positive"} number.`,
    );
  return value;
}

function weight(
  value: string | null | undefined,
  fallback: number | "normal" | "bold",
) {
  if (!value) return fallback;
  if (value === "normal" || value === "bold") return value;
  const number = Number(value);
  if (!Number.isFinite(number) || number < 1 || number > 1000)
    throw new Error("Font Weight must be normal, bold, or a number from 1 to 1000.");
  return number;
}

export function resolvePreviewAppearance(state: ChartThemeState, mode: ThemeMode) {
  const baseMode = chartThemeMode(state.selectedBaseTheme, mode);
  const dark = baseMode === "dark";
  const colors = workspaceThemeColors(baseMode);
  const paint = (key: keyof ChartThemeState, fallback: string) =>
    state[key] === undefined || state[key] === null || state[key] === ""
      ? fallback
      : previewColor(state[key], String(key));
  const foreground = paint("foregroundColor", colors.text);
  const background = paint("backgroundColor", colors.panel);
  const text = paint("textColor", foreground);
  const chromeText = paint("chromeTextColor", foreground);
  const fontFamily = state.fontFamily || "Verdana, sans-serif";
  const fontSize = numeric(state.fontSize, 12, "Font Size");
  const fontWeight = weight(state.fontWeight, 400);
  const chrome = {
    color: chromeText,
    backgroundColor: paint("chromeBackgroundColor", colors.panel),
    subtleColor: paint("chromeSubtleTextColor", colors.secondary),
    fontFamily: state.chromeFontFamily || fontFamily,
    fontSize: numeric(state.chromeFontSize, fontSize, "Chrome Font Size"),
    fontWeight: weight(state.chromeFontWeight, fontWeight),
  };
  return {
    fontFamily,
    fontSize,
    fontWeight,
    color: text,
    foregroundColor: foreground,
    chrome,
    popupShadow: `0 0 16px rgba(0,0,0,${dark ? 0.33 : 0.15})`,
    padding: numeric(state.padding, 20, "Padding", true),
    backgroundColor:
      mode === "dark" && !state.backgroundColor ? "transparent" : background,
    accentColor: paint("accentColor", colors.stage),
    borderColor: paint("borderColor", colors.boundary),
    subtleTextColor: paint("subtleTextColor", colors.secondary),
    axisColor: paint("axisColor", colors.boundary),
    gridLineColor: paint("gridLineColor", colors.divider),
    fills: state.fills.map((value, i) => previewColor(value, `Fill ${i + 1}`)),
    strokes: state.strokes.map((value, i) => previewColor(value, `Stroke ${i + 1}`)),
  };
}

export type PreviewAppearance = ReturnType<typeof resolvePreviewAppearance>;
