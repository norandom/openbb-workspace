import type { ECharts, EChartsOption } from "echarts";
import { hasNavigator } from "./cartesianNavigator";
import { navigatorAxes } from "./cartesianNavigatorOverview";

export type NavigatorCommand = "in" | "out" | "left" | "right" | "reset";
const navigatorId = "openbb-navigator";

export function withExploreNavigator(options: EChartsOption): EChartsOption {
  if (hasNavigator(options)) return options;
  return {
    ...options,
    dataZoom: [
      {
        id: navigatorId,
        type: "inside",
        xAxisIndex: 0,
        filterMode: "none",
        zoomOnMouseWheel: false,
        moveOnMouseMove: false,
        start: 0,
        end: 100,
      },
    ],
  };
}

export function navigateChart(
  chart: Pick<ECharts, "getOption" | "dispatchAction">,
  command: NavigatorCommand,
) {
  const options = chart.getOption() as EChartsOption;
  const zoom = navigatorAxes(options.dataZoom).find((item) => item.id === navigatorId);
  if (!zoom) return;
  const low = zoom.start ?? 0;
  const high = zoom.end ?? 100;
  const width = high - low;
  let nextWidth = width;
  let center = low + width / 2;
  switch (command) {
    case "in":
      nextWidth = Math.max(1, width / 2);
      break;
    case "out":
      nextWidth = Math.min(100, width * 2);
      break;
    case "left":
      center -= width / 2;
      break;
    case "right":
      center += width / 2;
      break;
    case "reset":
      nextWidth = 100;
      break;
  }
  const start = Math.max(0, Math.min(100 - nextWidth, center - nextWidth / 2));
  chart.dispatchAction({
    type: "dataZoom",
    dataZoomId: navigatorId,
    start,
    end: start + nextWidth,
  });
}
