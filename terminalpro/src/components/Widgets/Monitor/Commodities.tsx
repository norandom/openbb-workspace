import type { Display } from "./display";
import type { Observation } from "./recompute";
import { instrumentLabel, type MonitorRow } from "./Tables";
import type { MarketView, ViewInput } from "./view";

import "./commodity.css";

import { Chain, chainPoints } from "./Chain";

const groups = [
  "Physical benchmarks",
  "Listed funds",
  "Provider-selected references",
  "Dated contracts",
  "Unresolved classification",
  "Unavailable",
];
function describe(value: string | { reason: string }) {
  return typeof value === "string" ? value : `Unresolved (${value.reason})`;
}
function identity(c: Observation["candidate"]) {
  const prefix = instrumentLabel(c.key) === c.identifier ? [] : [c.identifier];
  if (c.kind === "reference") {
    const group =
      c.classification === "physical"
        ? groups[0]
        : c.classification === "provider_selected"
          ? groups[2]
          : groups[4];
    return {
      group,
      name: [...prefix, describe(c.location), describe(c.convention)].join(" · "),
    };
  }
  if (c.kind === "listing" && c.instrument_type === "fund")
    return {
      group: groups[1],
      name: [...prefix, describe(c.exchange), "Share price", describe(c.exposure)].join(
        " · ",
      ),
    };
  if (c.kind === "contract")
    return {
      group: groups[3],
      name: [...prefix, describe(c.expiry), describe(c.settlement)].join(" · "),
    };
  return { group: groups[4], name: c.identifier };
}
function prices(input: ViewInput, id: string) {
  const { start, end } = input.request.window;
  return input.projection.levels
    .filter(({ sources: [o] }) => {
      const day = typeof o.session === "string" ? o.session : o.observed.slice(0, 10);
      if (o.candidate.key !== id || day < start || day > end) return false;
      if (o.candidate.kind === "listing")
        return (
          o.candidate.instrument_type === "fund" &&
          o.field === "close" &&
          o.unit === "currency/share"
        );
      return o.candidate.kind !== "series";
    })
    .sort((a, b) => a.mark.observed.localeCompare(b.mark.observed));
}
function row(input: ViewInput, id: string, history: Display[]): MonitorRow {
  const last = history.at(-1);
  const o = last?.sources[0];
  function move(horizon: string) {
    const method = o?.candidate.kind === "listing" ? "return_pct" : "native";
    const d = input.projection.results.find(
      ({ mark, sources }) =>
        mark.scope === "history" &&
        mark.instrument === id &&
        mark.measure === `${horizon}.${method}` &&
        sources.at(-1)?.key === o?.key,
    );
    return d ? d.label + (method === "return_pct" ? "%" : "") : "—";
  }
  return {
    id,
    ...(o ? identity(o.candidate) : { group: groups[5], name: "—" }),
    last: last?.label ?? "—",
    unit: last?.unit ?? "—",
    date: o?.observed ?? "—",
    previous: move("previous"),
    window: move("window"),
    trend: history.map((d) => d.coordinate),
  };
}
function Exposure({ input, display }: { input: ViewInput; display?: Display }) {
  if (!display) return <p>No validated price in this window.</p>;
  const o = display.sources[0];
  const c = o.candidate;
  return (
    <>
      <strong>
        {identity(c).group} · {c.identifier}
      </strong>
      <p>
        {o.institution} · {o.observed}
      </p>
      <button type="button" onClick={() => input.inspect(display)}>
        {c.kind === "listing" ? "Share price" : o.field} · {display.label}{" "}
        {display.unit}
      </button>
      <p>
        Native unit · {o.unit} · {describe(o.currency)} · {o.basis.replaceAll("_", " ")}
      </p>
      {c.kind === "reference" && (
        <>
          <p>
            Location · {describe(c.location)} · Grade · {describe(c.grade)}
          </p>
          <p>
            Classification · {describe(c.classification)} · Convention ·{" "}
            {describe(c.convention)}
          </p>
        </>
      )}
      {c.kind === "listing" && (
        <p>
          Exposure · {describe(c.exposure)} · {describe(c.exchange)}
        </p>
      )}
      {c.kind === "contract" && (
        <p>
          Expiry · {describe(c.expiry)} · Settlement · {describe(c.settlement)}
        </p>
      )}
    </>
  );
}
type Histories = Map<string, Display[]>;
function eligibleFund(history: Display[]) {
  const first = history[0]?.sources[0];
  if (
    first?.candidate.kind !== "listing" ||
    typeof first.currency !== "string" ||
    history.length < 2
  )
    return [];
  const sessions = new Map<string, Display>();
  for (const display of history) {
    const o = display.sources[0];
    if (
      typeof o.session !== "string" ||
      sessions.has(o.session) ||
      o.basis !== "splits_only" ||
      o.currency !== first.currency ||
      o.cadence !== first.cadence ||
      o.scale !== first.scale ||
      o.candidate.kind !== "listing"
    )
      return [];
    sessions.set(o.session, display);
  }
  return [{ first, sessions }];
}
function comparison(histories: Histories, selected: string | null) {
  const funds = [...histories.values()]
    .flatMap(eligibleFund)
    .sort(
      (a, b) =>
        Number(b.first.candidate.key === selected) -
        Number(a.first.candidate.key === selected),
    );
  for (const a of funds) {
    for (const b of funds) {
      if (
        a === b ||
        a.first.currency !== b.first.currency ||
        a.first.cadence !== b.first.cadence
      )
        continue;
      const common = [...a.sessions.keys()].filter((day) => b.sessions.has(day)).sort();
      if (common.length < 2) continue;
      const compatible = [a, b].every(
        ({ sessions }) =>
          (sessions.get(common[0])?.raw.n ?? 0n) > 0n &&
          (sessions.get(common[common.length - 1])?.raw.n ?? -1n) >= 0n,
      );
      if (compatible) return [a.first.candidate, b.first.candidate];
    }
  }
}
function Alternatives({
  input,
  histories,
}: {
  input: ViewInput;
  histories: Histories;
}) {
  const failure = input.snapshot.failures.find((f) => f.scope === "chain");
  const reason =
    failure?.code ??
    input.projection.blocked.find((b) => b.mark.scope === "chain")?.reason;
  const points = chainPoints(histories);
  const expiries = new Set(
    [...histories.values()].flatMap((history) => {
      const c = history.at(-1)?.sources[0].candidate;
      return c?.kind === "contract" && typeof c.expiry === "string" ? [c.expiry] : [];
    }),
  );
  if (
    !failure &&
    input.projection.results.some(
      (d) => d.mark.scope === "chain" && d.sources.every((o) => points.includes(o)),
    )
  )
    return <Chain key={input.snapshot.revision} input={input} points={points} />;
  const funds = new Map(
    [...histories].filter(([, h]) => h[0]?.sources[0].candidate.kind === "listing"),
  );
  const pair = comparison(funds, input.request.selected);
  const references = [...histories.values()].flatMap((h) => {
    const o = h.at(-1)?.sources[0];
    return o?.candidate.kind === "reference" &&
      o.candidate.classification !== "provider_selected"
      ? [o]
      : [];
  });
  return (
    <>
      <p>
        Chain unavailable ·{" "}
        {reason?.replaceAll("_", " ") ??
          (expiries.size < 2
            ? "Fewer than two dated contracts in this window"
            : "No verified chain for these contracts")}
      </p>
      <div className="commodity-actions">
        {references.map(({ candidate, observed }) => (
          <button
            type="button"
            key={candidate.key}
            onClick={() =>
              input.change({
                view: { context: "history", selected: candidate.key, comparison: null },
              })
            }
          >
            History · {candidate.identifier} · {observed}
          </button>
        ))}
        {pair && (
          <button
            type="button"
            onClick={() =>
              input.change({
                view: {
                  context: "comparison",
                  selected: pair[0].key,
                  comparison: pair[1].key,
                },
              })
            }
          >
            Compare {pair[0].identifier} with {pair[1].identifier}
          </button>
        )}
      </div>
      {!references.length && !pair && (
        <p>No benchmark history or compatible fund pair in this window.</p>
      )}
    </>
  );
}
export function commoditiesView(
  input: ViewInput,
  inputs: ViewInput[] = [input],
): MarketView {
  const { selected } = input.request;
  const owners = new Map(
    inputs.flatMap((g) => g.request.active.map((id) => [id, g] as const)),
  );
  const histories = new Map(
    Array.from(owners, ([id, group]) => [id, prices(group, id)]),
  );
  const chain =
    inputs.find((g) => g.projection.results.some((d) => d.mark.scope === "chain")) ??
    input;
  const latest = selected
    ? (histories.get(selected) ?? prices(input, selected)).at(-1)
    : undefined;
  const rows = Array.from(histories, ([id, history]) =>
    row(owners.get(id)!, id, history),
  ).sort((a, b) => groups.indexOf(a.group) - groups.indexOf(b.group));
  return {
    rows,
    watchlistTitle: "Commodities",
    contextTitle: "Exposure & coverage",
    heading: `History · ${latest?.sources[0].candidate.identifier ?? instrumentLabel(selected)}`,
    context: (
      <div className="commodity-context">
        <Exposure input={input} display={latest} />
        <Alternatives input={chain} histories={histories} />
      </div>
    ),
    footer: "Changes · native units · listed funds in %",
  };
}
