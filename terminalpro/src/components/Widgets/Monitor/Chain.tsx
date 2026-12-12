import { useState } from "react";
import { decimal, exact, format, times } from "./amounts";
import { chainBreak, expiry } from "./chainBreak";
import type { Display } from "./display";
import { type Observation, unitOf } from "./recompute";
import type { ViewInput } from "./view";

export function chainPoints(histories: Map<string, Display[]>) {
  return [...histories.values()]
    .flatMap((h) => {
      const o = h.at(-1)?.sources[0];
      return o?.candidate.kind === "contract" ? [o] : [];
    })
    .sort((a, b) =>
      (expiry(a) || "9999-99-99").localeCompare(expiry(b) || "9999-99-99", "en", {
        numeric: true,
      }),
    );
}

function describe(v: string | { reason: string }) {
  return typeof v === "string" ? v : v.reason;
}
function price(o: Observation) {
  const value = decimal(times(exact(o.amount), exact(o.scale)));
  const [whole, fraction = ""] = value.split(".");
  return `${whole}.${fraction.padEnd(2, "0")}`;
}
function Point({ o }: { o: Observation }) {
  const c = o.candidate;
  if (c.kind !== "contract") return null;
  return (
    <>
      <strong>
        {c.identifier} · {describe(c.exchange)} · {describe(c.product)} ·{" "}
        {describe(c.month)}
      </strong>
      <span>
        Expiry {describe(c.expiry)} ·{" "}
        {o.field === "settlement" && o.observed === c.expiry
          ? "Final settlement"
          : o.field}{" "}
        {o.observed}
      </span>
      <span>
        {price(o)} {unitOf(o)} · {describe(c.settlement)} · {o.basis} ·{" "}
        {describe(c.specification)} × {describe(c.multiplier)}
      </span>
    </>
  );
}
function matched(input: ViewInput, pair: Observation[]) {
  const [near, far] = pair;
  if (!near || !far) return;
  return input.projection.results.find(
    (d) => d.mark.scope === "chain" && d.sources[0] === near && d.sources[1] === far,
  );
}
function Spread({ input, pair }: { input: ViewInput; pair: Observation[] }) {
  const [near, far] = pair;
  if (!far) return <p>Select {near ? "one more expiry" : "two expiries"}.</p>;
  const spread = matched(input, pair);
  if (!spread)
    return (
      <p>
        Spread withheld · {chainBreak(near, far) ?? "No checked result for this pair"}
      </p>
    );
  return (
    <button type="button" onClick={() => input.inspect(spread)}>
      Deferred − near · {far.candidate.identifier} {price(far)} −{" "}
      {near.candidate.identifier} {price(near)} = {spread.label} {spread.unit}
    </button>
  );
}
function Curve({
  input,
  points,
  pair,
}: {
  input: ViewInput;
  points: Observation[];
  pair: Observation[];
}) {
  const anchor =
    matched(input, pair) ??
    input.projection.results.find(
      (d) => d.mark.scope === "chain" && d.sources.every((o) => points.includes(o)),
    );
  if (!anchor) return null;
  const first = anchor.sources[0];
  const comparable = points.map(
    (o) =>
      o === first ||
      !(expiry(o) < expiry(first) ? chainBreak(o, first) : chainBreak(first, o)),
  );
  const values = points.map((o, i) =>
    comparable[i]
      ? format(times(exact(o.amount), exact(o.scale)), false, false, false).coordinate
      : Number.NaN,
  );
  const visible = values.filter(Number.isFinite);
  const low = Math.min(...visible);
  const high = Math.max(...visible);
  const x = (i: number) => 8 + (284 * i) / (points.length - 1);
  const y = (i: number) =>
    high === low ? 40 : 72 - 64 * ((values[i] - low) / (high - low));
  return (
    <svg viewBox="0 0 300 80" aria-hidden="true" className="commodity-curve">
      {points.map(
        (o, i) =>
          comparable[i] && (
            <g key={o.key}>
              {i > 0 && comparable[i - 1] && matched(input, [points[i - 1], o]) && (
                <line
                  x1={x(i - 1)}
                  x2={x(i)}
                  y1={y(i - 1)}
                  y2={y(i)}
                  stroke="currentColor"
                />
              )}
              <circle
                cx={x(i)}
                cy={y(i)}
                r={pair.includes(o) ? 5 : 3}
                fill={pair.includes(o) ? "var(--cyan)" : "currentColor"}
              />
            </g>
          ),
      )}
    </svg>
  );
}
export function Chain({ input, points }: { input: ViewInput; points: Observation[] }) {
  const [keys, setKeys] = useState<string[]>([]);
  const pair = points.filter((o) => keys.includes(o.key));
  function choose(o: Observation) {
    const next =
      pair.length === 1 && pair[0] !== o
        ? points.filter((p) => p === o || p === pair[0])
        : [o];
    setKeys(next.map((p) => p.key));
    const spread = matched(input, next);
    const display = spread ?? input.projection.levels.find((d) => d.sources[0] === o);
    if (display) input.inspect(display);
  }
  return (
    <section aria-label="Contract chain">
      <strong>Contract chain · by expiry</strong>
      <Curve input={input} points={points} pair={pair} />
      <div aria-live="polite">
        <Spread input={input} pair={pair} />
      </div>
      {points.map((o, i) => {
        const gap = i > 0 && chainBreak(points[i - 1], o);
        return (
          <div key={o.key} className="commodity-point">
            {gap && <span>Gap · {gap.replaceAll("_", " ")}</span>}
            <button
              type="button"
              aria-pressed={pair.includes(o)}
              onClick={() => choose(o)}
            >
              <Point o={o} />
            </button>
          </div>
        );
      })}
    </section>
  );
}
