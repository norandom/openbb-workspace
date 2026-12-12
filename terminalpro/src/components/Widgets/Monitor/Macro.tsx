import type { Display } from "./display";
import { MacroContext, type VerifiedMacro } from "./macroContext";
import { instrumentLabel } from "./Tables";
import type { MarketView, ViewInput } from "./view";
import "./macro.css";

const notice =
  "This product uses the FRED® API but is not endorsed or certified by the Federal Reserve Bank of St. Louis.";
const names = new Map([
  ["fred:DFII10", "10Y real yield"],
  ["fred:T10YIE", "10Y breakeven"],
  ["fred:T10Y2Y", "10Y−2Y reported spread"],
  ["fred:DTWEXBGS", "Broad dollar"],
  ["fred:STLFSI4", "Financial stress"],
  ["fred:NFCI", "Financial conditions"],
]);

function amount(d?: Display) {
  return d ? `${d.label} ${d.unit}` : "—";
}
function series(input: ViewInput, id: string) {
  const { projection, request, snapshot } = input;
  const { start, end } = request.window;
  const levels = projection.levels
    .filter(
      ({ mark, sources }) =>
        mark.instrument === id &&
        sources[0].candidate.kind === "series" &&
        start <= mark.observed &&
        mark.observed <= end,
    )
    .sort((a, b) => a.mark.observed.localeCompare(b.mark.observed));
  const latest = levels.at(-1);
  const source = latest?.sources[0];
  const method = source?.unit === "Percent" ? "rate_bp" : "points";
  const move = (horizon: string) =>
    projection.results.find(
      ({ mark }) =>
        mark.instrument === id &&
        mark.observed === source?.observed &&
        mark.measure === `${horizon}.${method}`,
    );
  const previous = move("previous");
  const windowMove = move("window");
  const calendar = snapshot.calendars.find(
    (c) =>
      c.key === source?.calendar &&
      c.zone === source.zone &&
      c.cadence === source.cadence,
  );
  const dates = new Set(levels.map((d) => d.mark.observed));
  const sessions = calendar?.sessions.filter((day) => start <= day && day <= end);
  const complete =
    sessions?.every((day) => dates.has(day)) && sessions.length === dates.size;
  const cadence =
    source?.cadence ??
    (["fred:STLFSI4", "fred:NFCI"].includes(id) ? "Weekly, Ending Friday" : "Daily");
  const row = {
    id,
    group: [cadence, source?.institution].filter(Boolean).join(" · "),
    name: names.get(id) ?? instrumentLabel(id),
    unit: latest?.unit ?? "—",
    last: latest?.label ?? "—",
    previous: previous
      ? `${amount(previous)} from ${previous.sources[0].observed}`
      : "—",
    window: amount(windowMove),
    date: source?.observed ?? "—",
    trend: complete ? levels.map((d) => d.coordinate) : undefined,
  };
  const reason =
    projection.blocked.find(
      (b) =>
        b.mark.instrument === id && b.mark.measure === `${request.horizon}.${method}`,
    )?.reason ??
    snapshot.failures.find((f) => f.scope === "history" && f.instruments.includes(id))
      ?.code;
  return { row, source, previous, windowMove, reason, sessions, dates, latest };
}
type Series = ReturnType<typeof series>;

function CoveredWindow({ input, item }: { input: ViewInput; item: Series }) {
  const { request, change } = input;
  const covered = item.sessions?.filter((d) => item.dates.has(d)).sort();
  const start = covered?.[0];
  const end = covered?.at(-1);
  if (
    !start ||
    !end ||
    start === end ||
    (start === request.window.start && end === request.window.end)
  )
    return null;
  return (
    <button
      type="button"
      onClick={() => change({ window: { ...request.window, start, end } })}
    >
      Set shared window to {start} through {end}
    </button>
  );
}

function Details({ item }: { item: Series }) {
  const { source, previous, latest } = item;
  if (!source || source.candidate.kind !== "series") return null;
  const { seasonal_adjustment } = source.candidate;
  return (
    <p className="macro-detail">
      {source.candidate.identifier} · {source.cadence} ·{" "}
      {typeof seasonal_adjustment === "string"
        ? seasonal_adjustment
        : seasonal_adjustment.reason}{" "}
      · Prior interval{" "}
      {previous
        ? `${previous.sources[0].observed} to ${source.observed}`
        : "unavailable"}{" "}
      · Publication{" "}
      {typeof source.published === "string"
        ? source.published
        : source.published.reason}{" "}
      · {latest?.freshness}
    </p>
  );
}

function Changes({
  input,
  items,
  selected,
}: {
  input: ViewInput;
  items: Series[];
  selected?: Series;
}) {
  const { request, inspect } = input;
  const horizon = request.horizon;
  const move = (item: Series) =>
    horizon === "window" ? item.windowMove : item.previous;
  const rates = items.filter((item) => item.source?.unit === "Percent");
  const current = selected && move(selected);
  return (
    <div className="macro-changes">
      {selected && !current && (
        <p>
          {instrumentLabel(request.selected)} · {horizon} change unavailable ·{" "}
          {selected.reason?.replaceAll("_", " ") ?? "No checked pair of observations"}.{" "}
          <CoveredWindow item={selected} input={input} />
        </p>
      )}
      {current?.unit === "points" && (
        <p>
          {instrumentLabel(request.selected)} · {current.sources[0].observed} to{" "}
          {current.mark.observed} ·{" "}
          <button type="button" onClick={() => inspect(current)}>
            {amount(current)}
          </button>
        </p>
      )}
      {rates.length > 0 && (
        <table aria-label="Rate changes">
          <thead>
            <tr>
              <th>Series</th>
              <th>Measure</th>
              <th>From</th>
              <th>To</th>
              <th>{horizon} change</th>
            </tr>
          </thead>
          <tbody>
            {rates.map((item) => {
              const d = move(item);
              return (
                <tr key={item.row.id}>
                  <th scope="row">{instrumentLabel(item.row.id)}</th>
                  <td>{item.row.name}</td>
                  <td>{d?.sources[0].observed ?? "—"}</td>
                  <td>{d?.mark.observed ?? "—"}</td>
                  <td>
                    {d ? (
                      <button type="button" onClick={() => inspect(d)}>
                        {amount(d)}
                      </button>
                    ) : (
                      (item.reason?.replaceAll("_", " ") ?? "Unavailable")
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </div>
  );
}
export function macroView(
  input: ViewInput & { verifiedMacro?: VerifiedMacro },
  groups: ViewInput[] = [input],
): MarketView {
  const { request } = input;
  const items = groups.flatMap((group) =>
    group.request.active.map((id) => series(group, id)),
  );
  const selected = items.find((item) => item.row.id === request.selected);
  return {
    rows: items.map((item) => item.row),
    watchlistTitle: "Rates and financial conditions",
    contextTitle: input.verifiedMacro
      ? "Macro comparisons"
      : "Rate changes · basis points",
    heading: [instrumentLabel(request.selected), selected?.source?.institution]
      .filter(Boolean)
      .join(" · "),
    detail: selected ? <Details item={selected} /> : null,
    context: (
      <MacroContext
        key={input.snapshot.evaluation_id}
        verified={input.verifiedMacro}
        evaluationId={input.snapshot.evaluation_id}
        window={request.window}
      >
        <Changes input={input} items={items} selected={selected} />
      </MacroContext>
    ),
    footer: notice,
  };
}
