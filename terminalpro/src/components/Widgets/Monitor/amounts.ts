import type { SavedMonitor } from "../../../lib/monitor/saved";

export type Scale = SavedMonitor["views"][number]["view"]["scale"];
export type Amount = { n: bigint; d: bigint };
export const places = { native: 0, million: 6, billion: 9 };

export function requireMatch(ok: unknown): asserts ok {
  if (!ok) throw new Error("consistency_defect");
}

export function exact(
  value: string | { numerator: string; denominator: string },
): Amount {
  if (typeof value !== "string")
    return { n: BigInt(value.numerator), d: BigInt(value.denominator) };
  return {
    n: BigInt(value.replace(".", "")),
    d: 10n ** BigInt(value.split(".")[1]?.length ?? 0),
  };
}
export function times(a: Amount, b: Amount): Amount {
  return { n: a.n * b.n, d: a.d * b.d };
}
export function difference(a: Amount, b: Amount): Amount {
  return { n: a.n * b.d - b.n * a.d, d: a.d * b.d };
}
export function ratio(end: Amount, start: Amount): Amount {
  requireMatch(start.n > 0n && end.n >= 0n);
  return { n: end.n * start.d, d: end.d * start.n };
}
export function shift(value: Amount, scale: Scale) {
  return { n: value.n, d: value.d * 10n ** BigInt(places[scale]) };
}
function fixed(integer: bigint, precision: number) {
  const digits = integer.toString().padStart(precision + 1, "0");
  return precision
    ? `${digits.slice(0, -precision)}.${digits.slice(-precision)}`
    : digits;
}
// Products of source decimals retain their input precision through export.
export function decimal({ n, d }: Amount) {
  const precision = String(d).length - 1;
  requireMatch(10n ** BigInt(precision) === d);
  return (n < 0n ? "-" : "") + fixed(n < 0n ? -n : n, precision);
}
function coordinate({ n, d }: Amount) {
  // Large exact intermediates can exceed Number.MAX_VALUE even for a small quotient.
  const a = String(n < 0n ? -n : n);
  const b = String(d);
  const first = a.slice(0, 17);
  const second = b.slice(0, 17);
  const exponent = a.length - first.length - b.length + second.length;
  const result = (Number(first) / Number(second)) * 10 ** exponent;
  requireMatch(Number.isFinite(result) && (n === 0n || result > 0));
  return n < 0n ? -result : result;
}
export function format(scaled: Amount, bp: boolean, count: boolean, movement: boolean) {
  const { n, d } = scaled;
  const direction = movement
    ? n < 0n
      ? "down"
      : n > 0n
        ? "up"
        : "flat"
    : n < 0n
      ? "negative"
      : n > 0n
        ? "positive"
        : "zero";

  let precision = count ? 0 : 2;
  let magnitude = (n < 0n ? -n : n) * 10n ** BigInt(precision);
  while (bp && magnitude && 2n * magnitude < d) {
    magnitude *= 10n;
    precision++;
  }
  const rounded = (magnitude * 2n + d) / (2n * d);
  return {
    direction,
    precision,
    label:
      (n < 0n ? "-" : n > 0n && (movement || !rounded) ? "+" : "") +
      fixed(rounded, precision),
    coordinate: coordinate(scaled),
  };
}
