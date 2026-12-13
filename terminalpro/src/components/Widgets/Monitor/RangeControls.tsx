import { useState } from "react";
import {
  chartDates,
  type DateBounds,
  type RangeInputs,
} from "~/lib/monitor/explorationInputs";

const presets = [
  ["1M", 1],
  ["3M", 3],
  ["6M", 6],
  ["YTD", null],
  ["1Y", 12],
  ["3Y", 36],
  ["5Y", 60],
] as const;
const field = "border border-[var(--rule)] bg-[var(--heading)] px-1.5 py-0.5";

function presetStart(end: string, months: number | null) {
  if (months === null) return `${end.slice(0, 4)}-01-01`;
  const start = new Date(`${end}T00:00:00Z`);
  if (!Number.isFinite(start.getTime())) return "";
  const day = start.getUTCDate();
  // Day zero of the following UTC month gives the target month's final day.
  start.setUTCMonth(start.getUTCMonth() - months + 1, 0);
  start.setUTCDate(Math.min(day, start.getUTCDate()));
  return start.toISOString().slice(0, 10);
}

function Coverage({
  window,
  coverage,
  limit,
}: Pick<RangeInputs, "window" | "coverage" | "limit">) {
  return (
    <div role="status" className="monitor-timing break-words">
      <div>
        Chart range {window.start} to {window.end} · As of {window.cutoff} {window.zone}
      </div>
      <div>
        {coverage
          ? `Eligible observations ${coverage.first} to ${coverage.last} · ${coverage.gaps === null ? "Gap count unavailable" : `${coverage.gaps} ${coverage.gaps === 1 ? "gap" : "gaps"}`} · ${coverage.excluded} excluded`
          : "Eligible coverage unavailable"}
      </div>
      {limit && <div>{limit}</div>}
    </div>
  );
}

type Draft = { source: string; bounds: DateBounds; invalid?: boolean };

function DatedRange({
  shared,
  window,
  coverage,
  limit,
  onChange,
  onApplyAll,
}: RangeInputs) {
  const source = [window.start, window.end, shared.cutoff, shared.zone].join(" ");
  const [edit, setEdit] = useState<Draft>();
  if (edit && edit.source !== source) setEdit(undefined);
  const draft = edit?.source === source ? edit : { source, bounds: window };
  const { start, end } = draft.bounds;

  function apply(bounds: DateBounds) {
    let next: ReturnType<typeof chartDates>;
    try {
      next = chartDates(shared, bounds);
    } catch {
      setEdit({ ...draft, invalid: true });
      return;
    }
    setEdit({ source, bounds: next });
    onChange(next);
  }

  return (
    <form
      aria-label="Chart range"
      className="flex flex-col gap-1 text-xs"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        apply({ start, end });
      }}
    >
      <div className="flex flex-wrap items-center gap-1">
        {presets.map(([label, months]) => (
          <button
            type="button"
            className={field}
            key={label}
            onClick={() => apply({ start: presetStart(end, months), end })}
          >
            {label}
          </button>
        ))}
        <button type="button" className={field} onClick={() => apply(shared)}>
          Reset to shared window
        </button>
        <button
          type="button"
          className={field}
          onClick={() => onApplyAll(chartDates(shared, window))}
        >
          Apply to all tabs
        </button>
      </div>
      <div className="flex flex-wrap items-center gap-1">
        {(["start", "end"] as const).map((bound) => (
          <label key={bound} className="inline-flex items-center gap-1">
            {bound === "start" ? "Start date" : "End date"}
            <input
              type="date"
              className={field}
              required
              value={draft.bounds[bound]}
              aria-invalid={draft.invalid}
              onChange={(event) =>
                setEdit({ source, bounds: { start, end, [bound]: event.target.value } })
              }
            />
          </label>
        ))}
        <button type="submit" className={field}>
          Apply custom dates
        </button>
      </div>
      {draft.invalid && (
        <div role="alert">Enter a valid start and end date in calendar order.</div>
      )}
      <Coverage window={window} coverage={coverage} limit={limit} />
    </form>
  );
}

export function RangeControls(props: RangeInputs) {
  return props.axis === "date" ? <DatedRange {...props} /> : null;
}
