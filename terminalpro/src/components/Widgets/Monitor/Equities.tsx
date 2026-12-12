import { useState } from "react";
import type { Display } from "./display";
import { type Group, listing, ranksFor, rowsFor } from "./equityRows";
import { sectorMap, type VerifiedSectors } from "./equitySectors";
import { instrumentLabel } from "./Tables";
import type { MarketView, ViewInput } from "./view";
import "./equity.css";

function Heading({ input }: { input: ViewInput }) {
  const {
    request: { comparison, selected, currency_mode },
    projection,
    change,
  } = input;
  const relative = projection.results.find(
    ({ mark }) =>
      mark.scope === "comparison" &&
      mark.measure === "relative_pp" &&
      mark.instrument === selected,
  );
  const name = listing(input, comparison ?? "");
  const matched =
    relative &&
    [selected, comparison].every((id) =>
      [relative.sources[0].observed, relative.mark.observed].every((date) =>
        projection.results.some(
          ({ mark }) =>
            mark.scope === "comparison" &&
            mark.measure === "indexed" &&
            mark.instrument === id &&
            mark.observed === date,
        ),
      ),
    );
  const gap =
    input.snapshot.failures.find((f) => f.scope === "comparison")?.code ??
    projection.blocked.find((b) => b.mark.scope === "comparison")?.reason;
  return (
    <div className="equity-tools">
      <select
        aria-label="Benchmark"
        value={comparison ?? ""}
        onChange={(e) => change({ view: { comparison: e.target.value || null } })}
      >
        <option value="">Single price</option>
        {(input.benchmarks ?? input.request.members)
          .filter((id) => id !== selected || id === comparison)
          .map((id) => (
            <option key={id} value={id}>
              {instrumentLabel(id)} · {id}
            </option>
          ))}
      </select>
      {comparison && (
        <>
          <span title={comparison}>
            {name?.ticker ?? instrumentLabel(comparison)}{" "}
            {typeof name?.exchange === "string" && name.exchange}
          </span>
          {relative && matched ? (
            <button type="button" onClick={() => input.inspect(relative)}>
              Base 100 · {relative.sources[0].observed} – {relative.mark.observed} ·{" "}
              {relative.label} pp
            </button>
          ) : (
            <span>Comparison unavailable{gap && ` · ${gap.replaceAll("_", " ")}`}</span>
          )}
          <label>
            <input
              type="checkbox"
              checked={currency_mode === "local_returns"}
              onChange={(e) =>
                change({
                  view: {
                    currency_mode: e.target.checked ? "local_returns" : "same_currency",
                  },
                })
              }
            />{" "}
            Local returns
          </label>
        </>
      )}
    </div>
  );
}
function Ranking({ ranks, input }: { ranks: Display[]; input: ViewInput }) {
  const max = Math.max(...ranks.map((d) => Math.abs(d.coordinate)), 0);
  return (
    <div className="equity-ranks">
      {ranks.map((d) => (
        <button
          type="button"
          key={d.mark.instrument}
          data-rank={d.direction}
          title={d.tooltip}
          onClick={() => input.inspect(d)}
        >
          <span>{instrumentLabel(d.mark.instrument)}</span>
          <span className="equity-axis" aria-hidden="true">
            <i style={{ width: `${max ? 50 * (Math.abs(d.coordinate) / max) : 0}%` }} />
          </span>
          <strong>{d.label}%</strong>
        </button>
      ))}
    </div>
  );
}
function Breadth({ input, group }: { input: ViewInput; group: Group }) {
  const size = group.included.length;
  const counts = input.projection.results.filter(
    ({ mark, sources }) =>
      mark.scope === "cohort" &&
      mark.observed === group.end &&
      sources[0].candidate.key === group.included[0],
  );
  return (
    <div className="equity-tools">
      <strong>Watchlist breadth</strong>
      {["Advancing", "Unchanged", "Declining", "Excluded"].map((label) => {
        const d = counts.find((c) => c.mark.measure === label.toLowerCase());
        if (!size)
          return (
            <span key={label}>
              {label} {label === "Excluded" ? group.exclusions.length : 0}
            </span>
          );
        return d ? (
          <button type="button" key={label} onClick={() => input.inspect(d)}>
            {label} {d.label}
            {label !== "Excluded" && ` / ${size}`}
          </button>
        ) : (
          <span key={label}>{label} —</span>
        );
      })}
    </div>
  );
}
type ContextProps = { input: ViewInput; group: Group; sectors?: VerifiedSectors };
function Cohort({ input, group, sectors }: ContextProps) {
  const [mode, setMode] = useState("Ranking");
  const ranks = ranksFor(input, group);
  const map = sectorMap(input, group, ranks, sectors);
  const current = mode === "Sectors" && !map ? "Ranking" : mode;
  const row = group.included[0] ?? group.members[0];
  const type = listing(input, row)?.instrument_type;
  return (
    <section className="equity-cohort">
      <div className="equity-tools">
        <strong>
          {typeof type === "string" ? type : "Watchlist"} · {group.start} – {group.end}
        </strong>
        {["Ranking", "Breadth", ...(map ? ["Sectors"] : [])].map((label) => (
          <button
            key={label}
            type="button"
            aria-pressed={current === label}
            onClick={() => setMode(label)}
          >
            {label}
          </button>
        ))}
        <span>
          {group.included.length} eligible · {group.exclusions.length} excluded
        </span>
      </div>
      {current === "Breadth" ? (
        <Breadth input={input} group={group} />
      ) : current === "Sectors" ? (
        map
      ) : ranks.length ? (
        <Ranking ranks={ranks} input={input} />
      ) : (
        <span>Ranking unavailable</span>
      )}
      {group.exclusions.map((e) => (
        <span className="equity-gap" key={e.instrument} title={e.instrument}>
          {instrumentLabel(e.instrument)} · {e.reason.replaceAll("_", " ")}
        </span>
      ))}
    </section>
  );
}
function Context({
  input,
  sectors,
  secondary,
}: Omit<ContextProps, "group"> & { secondary?: boolean }) {
  const { active, horizon } = input.request;
  const groups = input.snapshot.cohorts.filter(
    (g) => g.horizon === horizon && g.members.every((id) => active.includes(id)),
  );
  const ungrouped = active.filter((id) => !groups.some((g) => g.members.includes(id)));
  const failure = input.snapshot.failures.find((f) => f.scope === "sector");
  return (
    <>
      {!secondary && (
        <div className="equity-tools">
          <label>
            Return{" "}
            <select
              aria-label="Ranking horizon"
              value={horizon}
              onChange={(e) =>
                input.change({
                  view: {
                    horizon: e.target.value === "window" ? "window" : "previous",
                  },
                })
              }
            >
              <option value="window">Window</option>
              <option value="previous">Previous session</option>
            </select>
          </label>
          {failure && <span>Sector map · {failure.code.replaceAll("_", " ")}</span>}
        </div>
      )}
      {groups.length
        ? groups.map((group) => (
            <Cohort
              key={JSON.stringify(group.members)}
              input={input}
              group={group}
              sectors={sectors}
            />
          ))
        : "Watchlist breadth unavailable"}
      {ungrouped.map((id) => (
        <span key={id} className="equity-gap" title={id}>
          {instrumentLabel(id)} ·{" "}
          {input.snapshot.failures
            .find((f) => f.scope === "cohort" && f.instruments.includes(id))
            ?.code.replaceAll("_", " ") ?? "No eligible cohort"}
        </span>
      ))}
    </>
  );
}
export function equitiesView(
  input: ViewInput,
  sectors?: VerifiedSectors,
  groups: ViewInput[] = [input],
): MarketView {
  const { selected, horizon } = input.request;
  const issuer =
    selected &&
    listing(input, selected)?.instrument_type === "stock" &&
    input.openIssuer;
  return {
    rows: groups.flatMap(rowsFor),
    watchlistTitle: "Equities",
    contextTitle: "Movers & breadth",
    heading: <Heading input={input} />,
    context: (
      <>
        {groups.map((group, i) => (
          <Context
            key={JSON.stringify(group.request.members)}
            input={group}
            sectors={sectors}
            secondary={i !== 0}
          />
        ))}
      </>
    ),
    footer: (
      <>
        Watchlist · {horizon} returns ·{" "}
        {input.request.currency_mode.replaceAll("_", " ")}
      </>
    ),
    detail:
      issuer && selected ? (
        <div className="equity-tools">
          <button type="button" onClick={() => issuer("annual_review", selected)}>
            Annual review
          </button>
          <button type="button" onClick={() => issuer("company_research", selected)}>
            Company research
          </button>
        </div>
      ) : null,
  };
}
