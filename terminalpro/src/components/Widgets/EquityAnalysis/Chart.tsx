import "../Monitor/termChart.css";
import { useChartPalette } from "../Monitor/chartPalette";
import type { BarSeriesOption, EChartsOption } from "echarts";
import { lazy, Suspense, useMemo, useRef, useState } from "react";
import {
  ExploreControls,
  ExplorePanelContext,
} from "~/components/General/Table/Chart/ExploreControls";
import type { LinkedKeyboardPlan } from "~/components/General/Table/Chart/echarts/chartKeyboardTypes";
import {
  EChartsHost,
  type EChartsHostHandle,
} from "~/components/General/Table/Chart/echarts/EChartsHost";
import { withExploreNavigator } from "~/components/General/Table/Chart/echarts/navigatorCommand";
import type { SourceRow } from "~/lib/exploration/selection";
import { specialistSelection } from "~/lib/exploration/specialist";
import type { AnnualEvidence } from "./annualEvidence";

const Entry = lazy(async () => ({
  default: (await import("~/components/General/Table/Chart/SpecialistEntry"))
    .SpecialistEntry,
}));
type Point = {
  year: number;
  label?: string;
  provider: number | null;
  report: number | null;
};
type Props = {
  points: Point[];
  unit: string;
  single?: boolean;
  evidence?: AnnualEvidence;
  activeIndex?: number;
  onInspect?: (index: number) => void;
};
type Period = { point: Point; index: number; provider?: SourceRow; report?: SourceRow };
type Side = "provider" | "report";

function project({ points, unit, evidence }: Props) {
  const periods: Period[] = points.map((point, index) => ({ point, index }));
  if (!evidence || !specialistSelection(evidence.rows, evidence.source)) return;
  const [currency, magnitude] = unit.split(" ");
  const scale = magnitude === "million" ? 1e6 : magnitude === "billion" ? 1e9 : 0;
  if (!scale) return;
  for (const row of evidence.rows) {
    const { ref } = row;
    const period = periods.find(({ point }) =>
      point.label
        ? point.label === ref.period
        : String(point.year) === ref.period.slice(0, 4),
    );
    const historical = evidence.source.edition === "historical";
    const side: Side = ref.dataset === "annual report" ? "report" : "provider";
    const dataset = historical ? "frozen annual statement" : "live annual statement";
    if (
      !period ||
      period[side] ||
      ref.basis !== "reported actual" ||
      ref.currency !== currency ||
      ref.unit !== "currency" ||
      ref.scale !== (historical ? "1000000" : "1") ||
      (side === "report"
        ? !historical || ref.source !== evidence.issuer
        : ref.dataset !== dataset || ref.source !== "FMP")
    )
      return;
    const plotted = Number(row.amount) / (scale / Number(ref.scale));
    if (!Number.isFinite(plotted) || plotted !== period.point[side]) return;
    period[side] = row;
  }
  return periods;
}

function seriesFor(
  periods: Period[],
  side: Side,
  checked: boolean,
  active: number,
): BarSeriesOption {
  return {
    id: side,
    type: "bar",
    name: side === "provider" ? "FMP" : "Issuer report",
    barMaxWidth: 52,
    data: periods.map((p) => {
      const row = p[side];
      const value = p.point[side];
      if (value === null || (checked && !row)) return "-";
      return {
        id: row?.ref.rowId,
        value,
        itemStyle: { opacity: p.index === active ? 1 : 0.72 },
      };
    }),
  };
}

function options(
  periods: Period[],
  single: boolean,
  checked: boolean,
  active: number,
  palette: ReturnType<typeof useChartPalette>,
  unit: string,
): EChartsOption {
  const series = [seriesFor(periods, "provider", checked, active)];
  if (!single) series.push(seriesFor(periods, "report", checked, active));
  return withExploreNavigator({
    animation: false,
    color: [palette.stage, palette.evidence],
    grid: { containLabel: true, left: 6, right: 12, top: 10, bottom: 3 },
    tooltip: {
      ...palette.tooltip,
      trigger: "item",
      renderMode: "richText",
      confine: true,
      valueFormatter: (value) => `${value} ${unit}`,
    },
    xAxis: {
      type: "category",
      data: periods.map(({ point }) => point.label ?? `FY${point.year}`),
      axisLine: { lineStyle: { color: palette.boundary } },
      axisLabel: { color: palette.label, hideOverlap: true },
    },
    yAxis: {
      type: "value",
      splitNumber: 3,
      axisLabel: { color: palette.label },
      splitLine: { lineStyle: { color: palette.divider } },
    },
    series,
  });
}

// Subtract source decimals before converting historical millions to the display scale.
function signedResidual(provider: string, report: string, billions: boolean) {
  const places = Math.max(
    ...[provider, report].map((v) => v.split(".")[1]?.length ?? 0),
  );
  function integer(v: string) {
    const [whole, fraction = ""] = v.split(".");
    return BigInt(whole + fraction.padEnd(places, "0"));
  }
  const delta = integer(provider) - integer(report);
  const precision = places + (billions ? 3 : 0);
  const digits = String(delta < 0n ? -delta : delta).padStart(precision + 1, "0");
  const fraction = precision ? digits.slice(-precision).replace(/0+$/, "") : "";
  const sign = delta < 0n ? "−" : delta > 0n ? "+" : "";
  return (
    sign +
    (precision ? digits.slice(0, -precision) : digits) +
    (fraction ? `.${fraction}` : "")
  );
}

function SourceCheck({ period, unit }: { period: Period; unit: string }) {
  const { provider, report } = period;
  return (
    <div aria-live="polite">
      {provider && (
        <details>
          <summary>Checked FMP observation</summary>
          <span>
            {provider.ref.period} · {provider.ref.field} · {provider.amount}{" "}
            {provider.ref.currency} × {provider.ref.scale} · {provider.ref.basis}
            <br />
            {provider.ref.instrument} · {provider.ref.dataset} · {provider.ref.revision}
          </span>
        </details>
      )}
      {report && (
        <a href={report.sourceLink} target="_blank" rel="noopener noreferrer">
          Issuer report · {report.amount} {report.ref.currency} × {report.ref.scale}
        </a>
      )}
      {provider && report && (
        <output aria-label="Signed residual">
          {" "}
          · FMP less report{" "}
          {signedResidual(provider.amount, report.amount, unit.endsWith(" billion"))}{" "}
          {unit}
        </output>
      )}
    </div>
  );
}

function keyboardPlan(periods: Period[], single: boolean): LinkedKeyboardPlan {
  const sides: Side[] = single ? ["provider"] : ["provider", "report"];
  return {
    kind: "linked-cartesian",
    label: "Annual fiscal observations",
    series: sides.map((side) => ({
      id: side,
      name: side === "provider" ? "FMP" : "Issuer report",
      points: periods.map((period, x) => {
        const row = period[side];
        return row
          ? {
              id: row.ref.rowId,
              x,
              label: `${row.ref.period} · ${row.ref.source} · ${row.amount} ${row.ref.currency} × ${row.ref.scale}`,
            }
          : null;
      }),
    })),
  };
}

function AnnualPlot({
  periods,
  active,
  inspect,
  checked,
  single,
  unit,
}: {
  periods: Period[];
  active: number;
  inspect: (index: number) => void;
  checked: boolean;
  single: boolean;
  unit: string;
}) {
  const palette = useChartPalette();
  const host = useRef<EChartsHostHandle>(null);
  const controls = useRef<HTMLDivElement>(null);
  const seq = useRef(0);
  const [focused, focus] = useState(false);
  const frame = useMemo(
    () => ({
      options: options(periods, single, checked, active, palette, unit),
      keyboardNavigation: checked ? keyboardPlan(periods, single) : undefined,
      revision: ++seq.current,
    }),
    [periods, single, checked, active, palette, unit],
  );
  function select(id: string) {
    const period = periods.find(
      (p) => p.provider?.ref.rowId === id || p.report?.ref.rowId === id,
    );
    if (period) inspect(period.index);
  }
  function focusTable() {
    controls.current
      ?.querySelector<HTMLButtonElement>('[aria-pressed="true"]')
      ?.focus();
  }
  return (
    <section aria-label={`Annual comparison in ${unit}`} className="monitor-term-chart">
      <ExplorePanelContext.Provider
        value={{ focused, toggleFocus: () => focus(!focused), focusTable }}
      >
        <ExploreControls host={host} enabled={periods.length > 0} />
      </ExplorePanelContext.Provider>
      <EChartsHost
        ref={host}
        {...frame}
        onDatumSelect={select}
        style={{ width: "100%", height: focused ? 320 : 150 }}
      />
      <div
        role="group"
        className="explore-controls"
        aria-label="Inspect fiscal period"
        ref={controls}
      >
        {periods.map(({ index, point }) => (
          <button
            type="button"
            aria-pressed={active === index}
            key={point.label ?? point.year}
            onClick={() => inspect(index)}
          >
            {point.label ?? `FY${point.year}`}
          </button>
        ))}
      </div>
    </section>
  );
}

export default function Chart(props: Props) {
  const { points, evidence, unit, single = false, onInspect, activeIndex } = props;
  const [local, choose] = useState(0);
  const active = activeIndex ?? local;
  const checked = project(props);
  const periods = checked ?? points.map((point, index) => ({ point, index }));
  const current = checked?.[active];
  if (evidence && !checked)
    return <p role="status">Checked annual observations unavailable.</p>;
  return (
    <>
      <AnnualPlot
        periods={periods}
        active={active}
        inspect={onInspect ?? choose}
        single={single}
        checked={!!checked}
        unit={unit}
      />
      {current && <SourceCheck period={current} unit={unit} />}
      {evidence && checked ? (
        <Suspense fallback={null}>
          <Entry {...evidence} savedTarget />
        </Suspense>
      ) : (
        <small>Checked annual observations unavailable.</small>
      )}
    </>
  );
}
