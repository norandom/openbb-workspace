import { difference } from "./amounts";
import type { Display } from "./display";
import type { MonitorRow } from "./Tables";
import type { ViewInput } from "./view";

export type Group = ViewInput["snapshot"]["cohorts"][number];
const names = { stock: "Stocks", fund: "Funds", index: "Cash indices" };
function text(field: unknown) {
  return typeof field === "string" ? field : "";
}
export function listing(input: ViewInput, id: string) {
  const c = input.projection.levels.find((d) => d.mark.instrument === id)?.sources[0]
    .candidate;
  return c?.kind === "listing" ? c : undefined;
}
function row(input: ViewInput, id: string): MonitorRow {
  const c = listing(input, id);
  const { start, end } = input.request.window;
  const prices = input.projection.levels
    .filter(
      ({ mark, sources: [o] }) =>
        mark.instrument === id &&
        o.field === "close" &&
        typeof o.session === "string" &&
        start <= o.session &&
        o.session <= end &&
        o.candidate.kind === "listing",
    )
    .sort((a, b) => a.mark.observed.localeCompare(b.mark.observed));
  const last = prices.at(-1);
  const basis = last?.sources[0].basis;
  function move(horizon: string) {
    const d = input.projection.results.find(
      ({ mark, sources }) =>
        mark.instrument === id &&
        mark.scope === "history" &&
        mark.measure === `${horizon}.return_pct` &&
        sources.at(-1)?.key === last?.sources[0].key,
    );
    return d ? `${d.label}%` : "—";
  }
  const identity = [
    text(c?.issuer) || c?.ticker || id,
    text(c?.exchange),
    text(c?.share_class),
    basis?.replaceAll("_", " "),
  ];
  return {
    id,
    group:
      c && typeof c.instrument_type === "string"
        ? names[c.instrument_type]
        : "Unresolved",
    name: identity.filter(Boolean).join(" · "),
    unit: last?.unit ?? (text(c?.currency) || "—"),
    last: last?.label ?? "—",
    date: last?.mark.observed ?? "—",
    previous: move("previous"),
    window: move("window"),
    trend: prices.map((d) => d.coordinate),
  };
}
export function rowsFor(input: ViewInput) {
  const groups = [...Object.values(names), "Unresolved"];
  return input.request.active
    .map((id) => row(input, id))
    .sort((a, b) => groups.indexOf(a.group) - groups.indexOf(b.group));
}
function compare(a: Display, b: Display) {
  const diff = difference(b.raw, a.raw).n;
  if (diff) return diff > 0n ? 1 : -1;
  return a.mark.instrument < b.mark.instrument ? -1 : 1;
}
export function ranksFor(input: ViewInput, group: Group) {
  const { start, end, included } = group;
  const ranks = input.projection.results.filter(
    ({ mark, sources }) =>
      mark.scope === "cohort" &&
      mark.measure === "return_pct" &&
      included.includes(mark.instrument) &&
      sources[0].session === start &&
      mark.observed === end &&
      sources[0].basis === group.basis,
  );
  if (
    ranks.length !== included.length ||
    new Set(ranks.map((r) => r.mark.instrument)).size !== included.length
  )
    return [];
  return ranks.sort(compare);
}
