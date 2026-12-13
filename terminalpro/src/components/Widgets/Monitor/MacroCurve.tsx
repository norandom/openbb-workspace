import type { LineSeriesOption } from "echarts";
import { useState } from "react";
import { TermChart } from "./TermChart";

type Line = { day: string; grid: number[]; values: (string | null)[] };
const tenor = (m: number) => (m % 12 ? `${m}M` : `${m / 12}Y`);
const mark = (day: string, m: number) => JSON.stringify([day, m]);

function SourceStatus({
  lines,
  id,
  receipt,
}: {
  lines: Line[];
  id: string;
  receipt: string;
}) {
  const line = lines.find((line) =>
    line.grid.some((m, i) => mark(line.day, m) === id && line.values[i] !== null),
  );
  if (!line) return null;
  const i = line.grid.findIndex((m) => mark(line.day, m) === id);
  const other = lines.find((l) => l !== line);
  return (
    <p role="status">
      {tenor(line.grid[i])} · {receipt} · {line.day} {line.values[i]}% ·{" "}
      {other?.values[i] != null
        ? `${other.day} ${other.values[i]}%`
        : "Comparison unavailable"}
    </p>
  );
}
function MacroRows({
  lines,
  select,
  id,
}: {
  lines: Line[];
  select: (id: string) => void;
  id: string;
}) {
  const grid = lines[0].grid;
  return (
    <table className="macro-tenors" aria-label="Nominal yield curve">
      <thead>
        <tr>
          {grid.map((m) => (
            <th key={m}>{tenor(m)}</th>
          ))}
        </tr>
      </thead>
      {lines.map(({ day, values }, i) => (
        <tbody key={day} data-comparison={Boolean(i)}>
          <tr>
            <th scope="rowgroup" colSpan={grid.length}>
              {i ? "Comparison" : "Nominal yields"} · {day}
            </th>
          </tr>
          <tr>
            {values.map((v, j) => (
              <td key={grid[j]}>
                {v === null ? (
                  "—"
                ) : (
                  <button
                    type="button"
                    aria-label={`Inspect ${tenor(grid[j])} · ${day}`}
                    data-term-source
                    aria-pressed={id === mark(day, grid[j])}
                    onClick={() => select(mark(day, grid[j]))}
                  >
                    {v}%
                  </button>
                )}
              </td>
            ))}
          </tr>
        </tbody>
      ))}
    </table>
  );
}
export function MacroCurve({ lines, receipt }: { lines: Line[]; receipt: string }) {
  const [id, select] = useState("");
  const categories = lines[0].grid.map(tenor);
  const series: LineSeriesOption[] = lines.map(({ day, grid, values }, index) => ({
    type: "line",
    name: day,
    z: values.some((_, i) => id === mark(day, grid[i])) ? 5 : 3,
    symbol: index ? "diamond" : "circle",
    connectNulls: false,
    showAllSymbol: true,
    lineStyle: { type: index ? "dashed" : "solid" },
    data: values.map((v, i) =>
      v === null
        ? "-"
        : {
            id: mark(day, grid[i]),
            value: Number(v),
            symbolSize: id === mark(day, grid[i]) ? 11 : 7,
            tooltip: {
              formatter: () => `${day} · ${categories[i]} · ${v}% · ${receipt}`,
            },
          },
    ),
  }));
  return (
    <TermChart
      label="Nominal yield curve chart"
      categories={categories}
      series={series}
      select={select}
    >
      <MacroRows lines={lines} id={id} select={select} />
      <p>Source · {receipt}. Explore unavailable for this tenor receipt.</p>
      <SourceStatus lines={lines} id={id} receipt={receipt} />
    </TermChart>
  );
}
