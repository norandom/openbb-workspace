import "./termChart.css";
import { useChartPalette } from "./chartPalette";
import type { EChartsOption, LineSeriesOption } from "echarts";
import { type ReactNode, useMemo, useRef, useState } from "react";
import {
  ExploreControls,
  ExplorePanelContext,
} from "~/components/General/Table/Chart/ExploreControls";
import {
  EChartsHost,
  type EChartsHostHandle,
} from "~/components/General/Table/Chart/echarts/EChartsHost";
import { withExploreNavigator } from "~/components/General/Table/Chart/echarts/navigatorCommand";

type Props = {
  label: string;
  categories: string[];
  series: LineSeriesOption[];
  select: (id: string) => void;
  children: ReactNode;
};

export function TermChart({ label, categories, series, select, children }: Props) {
  const palette = useChartPalette();
  const host = useRef<EChartsHostHandle>(null);
  const rows = useRef<HTMLDivElement>(null);
  function focusTable() {
    const selected = rows.current?.querySelector<HTMLButtonElement>(
      '[data-term-source][aria-pressed="true"]',
    );
    const source =
      selected ?? rows.current?.querySelector<HTMLButtonElement>("[data-term-source]");
    source?.focus();
  }
  const [focused, focus] = useState(false);
  const revision = useRef(0);
  const frame = useMemo(() => {
    const axisLabel = { hideOverlap: true, color: palette.label };
    const options: EChartsOption = {
      animation: false,
      color: [palette.evidence, palette.stage],
      grid: { containLabel: true, left: 8, right: 12, top: 10, bottom: 4 },
      tooltip: {
        ...palette.tooltip,
        trigger: "item",
        renderMode: "richText",
        confine: true,
      },
      xAxis: {
        type: "category",
        data: categories,
        axisLabel,
        axisLine: { lineStyle: { color: palette.boundary } },
      },
      yAxis: {
        type: "value",
        scale: true,
        splitNumber: 3,
        axisLabel,
        splitLine: { lineStyle: { color: palette.divider } },
      },
      series,
    };
    return { options: withExploreNavigator(options), revision: ++revision.current };
  }, [categories, series, palette]);
  return (
    <section aria-label={label} className="monitor-term-chart">
      <ExplorePanelContext.Provider
        value={{
          focused,
          toggleFocus: () => focus(!focused),
          focusTable,
        }}
      >
        <ExploreControls host={host} enabled={series.length > 0} />
      </ExplorePanelContext.Provider>
      <EChartsHost
        {...frame}
        ref={host}
        onDatumSelect={select}
        style={{ width: "100%", height: focused ? 360 : 155 }}
      />
      <div ref={rows}>{children}</div>
    </section>
  );
}
