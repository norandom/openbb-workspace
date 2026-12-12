import { difference, exact } from "./amounts";
import type { Observation } from "./recompute";

export function expiry(o: Observation) {
  const c = o.candidate;
  return c.kind === "contract" && typeof c.expiry === "string" ? c.expiry : "";
}
function leg(o: Observation) {
  const c = o.candidate;
  if (c.kind !== "contract") return "contract";
  if (o.field !== "settlement") return "field";
  if (o.observed.length !== 10) return "observed";
  for (const field of [
    "expiry",
    "month",
    "exchange",
    "product",
    "specification",
    "settlement",
    "multiplier",
  ] as const)
    if (typeof c[field] !== "string") return field;
  if (typeof c.multiplier !== "string" || exact(c.multiplier).n <= 0n)
    return "multiplier";
  if (o.observed > expiry(o)) return "after_expiry";
  if (typeof o.currency !== "string") return "currency";
}
// Match curves.py in both dimension order and exact decimal comparisons.
export function chainBreak(near: Observation, deferred: Observation) {
  const error = leg(near) ?? leg(deferred);
  if (error) return error;
  const a = near.candidate;
  const b = deferred.candidate;
  if (a.kind !== "contract" || b.kind !== "contract") return "contract";
  for (const field of ["exchange", "product", "specification", "settlement"] as const)
    if (a[field] !== b[field]) return field;
  if (
    typeof a.multiplier !== "string" ||
    typeof b.multiplier !== "string" ||
    difference(exact(a.multiplier), exact(b.multiplier)).n
  )
    return "multiplier";
  if (expiry(near) >= expiry(deferred)) return "expiry_order";
  if (a.key === b.key || a.identifier === b.identifier || near.key === deferred.key)
    return "identity";
  if (a.month === b.month) return "month";
  if (
    exact(near.scale).n <= 0n ||
    difference(exact(near.scale), exact(deferred.scale)).n
  )
    return "scale";
  for (const field of ["observed", "basis", "unit", "cadence", "currency"] as const)
    if (near[field] !== deferred[field]) return field;
}
