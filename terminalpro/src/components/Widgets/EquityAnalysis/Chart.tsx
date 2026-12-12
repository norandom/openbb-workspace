import { Fragment } from "react";

type Point = { provider: number; report: number };

const years = [2023, 2024, 2025];
const amounts = new Intl.NumberFormat("en-US");

function formatAmount(value: number) {
  return amounts.format(value).replace("-", "−");
}

export default function Chart({ points }: { points: Point[] }) {
  const values = points.flatMap(({ provider, report }) => [provider, report]);
  const low = Math.min(0, ...values);
  const high = Math.max(0, ...values);
  const span = high - low || 1;
  const step = 10 ** Math.max(0, String(span).length - 2);
  const tick = Math.ceil(span / (4 * step)) * step;
  const top = Math.ceil(high / tick) || Number(low === 0);
  const bottom = Math.floor(low / tick);
  const scale = 136 / ((top - bottom) * tick);
  const zero = 23 + top * tick * scale;
  const ticks = Array.from({ length: top - bottom + 1 }, (_, index) => (bottom + index) * tick);

  return (
    <svg viewBox="0 0 680 210" role="img" aria-label="FMP and report amounts by fiscal year in EUR millions">
      {ticks.map((value) => {
        const y = zero - value * scale;
        return (
          <Fragment key={value}>
            <path className={value ? "plot-grid" : "plot-axis"} d={`M66 ${y}H668`} />
            <text x="58" y={y + 4} textAnchor="end">{formatAmount(value)}</text>
          </Fragment>
        );
      })}
      {points.map(({ provider, report }, index) => {
        const year = years[index];
        const x = 168 + index * 198;
        const bars = [
          { kind: "fmp", value: provider, x: x - 31 },
          { kind: "report", value: report, x: x + 31 },
        ];
        return (
          <Fragment key={year}>
            <text x={x} y="201" textAnchor="middle">FY{year}</text>
            {bars.map(({ kind, value, x }) => {
              const y = zero - value * scale;
              const label = formatAmount(value);
              return (
                <Fragment key={kind}>
                  <rect className={kind} data-value={value} x={x - 27} y={Math.min(y, zero)}
                    width="54" height={Math.abs(value) * scale}>
                    <title>{`${year} ${kind.toUpperCase()} ${label}`}</title>
                  </rect>
                  <text className={kind} x={x} y={y + (value >= 0 ? -6 : 15)} textAnchor="middle">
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
