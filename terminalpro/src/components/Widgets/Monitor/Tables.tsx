import { Fragment, type ReactNode } from "react";

export type MonitorRow = {
  id: string;
  group: string;
  name: string;
  unit: string;
  last: string;
  previous: string;
  window: string;
  date: string;
  trend?: readonly number[];
};

export type SourceRow = {
  date: string;
  value: string;
  unit: string;
  field: string;
};

export function instrumentLabel(id: string | null) {
  if (!id) return "None";
  const [provider, series, symbol] = id.split(":");
  if (provider === "fred" && series) return series;
  if (provider === "fmp" && symbol) return symbol;
  return id;
}

function Trend({ values }: { values?: readonly number[] }) {
  if (!values || values.length < 2 || !values.every(Number.isFinite)) return <>—</>;
  const min = Math.min(...values);
  const range = Math.max(...values) - min;
  const points = values
    .map((n, i) =>
      [(i * 80) / (values.length - 1), range ? 18 - (16 * (n - min)) / range : 10].join(
        ",",
      ),
    )
    .join(" ");
  const label = values.join(", ");
  return (
    <svg role="img" aria-label={label} width="82" height="20" viewBox="-1 0 82 20">
      <title>{label}</title>
      <polyline points={points} fill="none" stroke="currentColor" strokeWidth="1.5" />
    </svg>
  );
}

function Delta({ value }: { value: string }) {
  const sign = /^[-−]/.test(value) ? "down" : value.startsWith("+") ? "up" : undefined;
  const [change, date] = value.split(" from ");
  return (
    <td data-move={/[1-9]/.test(change) ? sign : undefined}>
      {change}
      {date && <small> from {date}</small>}
    </td>
  );
}

export function Watchlist({
  rows,
  selected,
  onSelect,
  rowExplore,
}: {
  rows: readonly MonitorRow[];
  selected: string | null;
  rowExplore?: ReactNode;
  onSelect?: (id: string) => void;
}) {
  return (
    <div
      className="monitor-table"
      role="region"
      aria-label="Scroll watchlist"
      // biome-ignore lint/a11y/noNoninteractiveTabindex: Keyboard users need to scroll both axes independently of row actions.
      tabIndex={0}
    >
      <table aria-label="Watchlist">
        <thead>
          <tr>
            {[
              "ID",
              "Instrument",
              "Unit",
              "Last",
              "Δ Prev",
              "Window",
              "Trend",
              "Date",
            ].map((label) => (
              <th key={label} scope="col">
                {label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <Fragment key={row.id}>
              {row.group && rows[index - 1]?.group !== row.group && (
                <tr className="monitor-group">
                  <td colSpan={8}>{row.group}</td>
                </tr>
              )}
              <tr className="monitor-row" aria-current={row.id === selected}>
                <th scope="row" title={row.id}>
                  {onSelect ? (
                    <button
                      type="button"
                      data-row={row.id}
                      onClick={() => onSelect(row.id)}
                    >
                      {instrumentLabel(row.id)}
                    </button>
                  ) : (
                    instrumentLabel(row.id)
                  )}
                  {row.id === selected && row.last !== "—" && rowExplore}
                </th>
                <td title={row.name}>
                  <span>{row.name}</span>
                </td>
                <td>{row.unit}</td>
                <td>{row.last}</td>
                <Delta value={row.previous} />
                <Delta value={row.window} />
                <td>
                  <Trend values={row.trend} />
                </td>
                <td>{row.date}</td>
              </tr>
            </Fragment>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function SourceTable({ sources }: { sources: readonly SourceRow[] }) {
  return (
    <table aria-label="Source observations">
      <tbody>
        {sources.map(({ date, value, unit, field }) => (
          <tr key={JSON.stringify([date, field])} className="monitor-source-row">
            <th scope="row">{date}</th>
            <td>{value}</td>
            <td>{unit}</td>
            <td>{field}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
