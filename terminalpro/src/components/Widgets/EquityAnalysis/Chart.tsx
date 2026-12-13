import { Fragment } from "react";

import type { AnnualEvidence } from "./annualEvidence";

type Point = {
  year: number;
  label?: string;
  provider: number | null;
  report: number | null;
};

const amounts = new Intl.NumberFormat("en-US", { maximumFractionDigits: 9 });

function formatAmount(value: number) {
  if (value && Math.abs(value) < 1e-8) return value.toExponential(3).replace("-", "−");
  return amounts.format(value).replace("-", "−");
}

export default function Chart({
  points,
  unit,
  single,
}: {
  evidence?: AnnualEvidence;
  activeIndex?: number;
  onInspect?: (index: number) => void;
  points: Point[];
  unit: string;
  single?: boolean;
}) {
  const values = points.flatMap(({ provider, report }) =>
    [provider, report].filter((v): v is number => v !== null),
  );
  const low = Math.min(0, ...values);
  const high = Math.max(0, ...values);
  const span = high - low || 1;
  const step = 10 ** (Math.floor(Math.log10(span)) - 1);
  const tick = Math.ceil(span / (4 * step)) * step;
  const top = Math.ceil(high / tick) || Number(low === 0);
  const bottom = Math.floor(low / tick);
  const scale = 136 / ((top - bottom) * tick);
  const zero = 23 + top * tick * scale;
  const ticks = Array.from(
    { length: top - bottom + 1 },
    (_, index) => (bottom + index) * tick,
  );

  return (
    <svg
      viewBox="0 0 680 210"
      role="img"
      aria-label={`FMP${single ? "" : " and report"} amounts by period in ${unit}`}
    >
      {ticks.map((value) => {
        const y = zero - value * scale;
        return (
          <Fragment key={value}>
            <path className={value ? "plot-grid" : "plot-axis"} d={`M66 ${y}H668`} />
            <text x="58" y={y + 4} textAnchor="end">
              {formatAmount(value)}
            </text>
          </Fragment>
        );
      })}
      {points.map(({ provider, report }, index) => {
        const year = points[index].year;
        const x = 366 + (index - (points.length - 1) / 2) * 198;
        const bars = [
          { kind: "fmp", value: provider, x: single ? x : x - 31 },
          { kind: "report", value: report, x: x + 31 },
        ];
        return (
          <Fragment key={points[index].label ?? year}>
            <text x={x} y="201" textAnchor="middle">
              {points[index].label ?? `FY${year}`}
            </text>
            {bars.map(({ kind, value, x }) => {
              if (value === null) return null;
              const y = zero - value * scale;
              const label =
                single && Math.abs(value) >= 1e6
                  ? value.toPrecision(5)
                  : formatAmount(value);
              return (
                <Fragment key={kind}>
                  <rect
                    className={kind}
                    data-value={value}
                    x={x - 27}
                    y={Math.min(y, zero)}
                    width="54"
                    height={Math.abs(value) * scale}
                  >
                    <title>{`${points[index].label ?? year} ${kind.toUpperCase()} ${label} ${unit}`}</title>
                  </rect>
                  <text
                    className={kind}
                    x={x}
                    y={y + (value >= 0 ? -6 : 15)}
                    textAnchor="middle"
                  >
                    {label}
                  </text>
                </Fragment>
              );
            })}
          </Fragment>
        );
      })}
    </svg>
  );
}
