import "./termChart.css";
import type { EChartsOption, LineSeriesOption } from "echarts";
import { type ReactNode, useLayoutEffect, useMemo, useRef, useState } from "react";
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

function useTermPalette() {
  const root = useRef<HTMLElement>(null);
  const [dark, setDark] = useState(false);
  useLayoutEffect(() => {
    const read = () => setDark(Boolean(root.current?.closest(".dark")));
    const observer = new MutationObserver(read);
    for (let node = root.current; node; node = node.parentElement)
      observer.observe(node, { attributes: true, attributeFilter: ["class"] });
    read();
    return () => observer.disconnect();
  }, []);
  return { root, dark };
}

export function TermChart({ label, categories, series, select, children }: Props) {
  const { root, dark } = useTermPalette();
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
    const axisLabel = { hideOverlap: true, color: dark ? "#c0d0e0" : "#364c60" };
    const rule = dark ? "#334557" : "#c4d1de";
    const options: EChartsOption = {
      animation: false,
      color: dark ? ["#51d6dc", "#ffb648"] : ["#006d79", "#865000"],
      grid: { containLabel: true, left: 8, right: 12, top: 10, bottom: 4 },
      tooltip: { trigger: "item", renderMode: "richText", confine: true },
      xAxis: {
        type: "category",
        data: categories,
        axisLabel,
        axisLine: { lineStyle: { color: rule } },
      },
      yAxis: {
        type: "value",
        scale: true,
        splitNumber: 3,
        axisLabel,
        splitLine: { lineStyle: { color: rule } },
      },
      series,
    };
    return { options: withExploreNavigator(options), revision: ++revision.current };
  }, [categories, series, dark]);
  return (
    <section ref={root} aria-label={label} className="monitor-term-chart">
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
