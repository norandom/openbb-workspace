import type {
  KeyboardWindow,
  LinkedKeyboardPlan,
  LinkedKeyboardPoint,
} from "./chartKeyboardTypes";

function inWindow(point: LinkedKeyboardPoint, window?: KeyboardWindow, bars?: boolean) {
  if (!window) return true;
  // A numeric-axis zoom can clip a horizontal bar while its outer endpoint is offscreen.
  const baseline = bars && window.clipsBars ? 0 : point.x;
  return (
    Math.min(baseline, point.x) <= window.max &&
    Math.max(baseline, point.x) >= window.min
  );
}

export function linkedKeyboardCursor(
  plan: LinkedKeyboardPlan,
  seriesId: string | undefined,
  category: number,
  selected: Readonly<Record<string, boolean>>,
  window?: KeyboardWindow,
  key?: string,
) {
  const available = plan.series.flatMap((series) => {
    if (selected[series.name] === false) return [];
    const indices = series.points.flatMap((point, index) =>
      point && inWindow(point, window, plan.horizontalBars) ? [index] : [],
    );
    return indices.length ? [{ series, indices }] : [];
  });
  if (!available.length) return;
  const seriesIndex = Math.max(
    0,
    available.findIndex(({ series }) => series.id === seriesId),
  );
  const vertical = key === "ArrowUp" ? -1 : key === "ArrowDown" ? 1 : 0;
  const { series, indices } =
    available[Math.max(0, Math.min(available.length - 1, seriesIndex + vertical))];
  const nearest = indices.reduce((best, index) =>
    Math.abs(index - category) < Math.abs(best - category) ? index : best,
  );
  const index =
    key === "ArrowRight"
      ? (indices.find((i) => i > category) ?? nearest)
      : key === "ArrowLeft"
        ? (indices.findLast((i) => i < category) ?? nearest)
        : nearest;
  return { seriesId: series.id, index, point: series.points[index]! };
}
