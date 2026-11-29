import type { CalendarRow } from "./calendar";
import type { ChartMeasure } from "./selection";

function decimal(token: string) {
  const match = /^(-?)(\d+)(?:\.(\d+))?(?:[eE]([+-]?\d+))?$/.exec(token);
  if (!match || token.length > 512) return;
  const fraction = match[3] ?? "";
  const places = fraction.length - Number(match[4] ?? 0);
  if (Math.abs(places) > 512) return;
  return { coefficient: BigInt(match[1] + match[2] + fraction), places };
}

export function earningsVariance(row: CalendarRow, measure: ChartMeasure) {
  const actual = row.fields[`${measure}_actual`];
  const estimate = row.fields[`${measure}_consensus`];
  if (!actual.mark || !estimate.mark) return { reason: "Both actual and FMP estimate are required." };
  if (actual.unit !== estimate.unit || actual.currency !== estimate.currency || actual.scale !== estimate.scale) {
    return { reason: "Actual and FMP estimate have different unit, currency or scale metadata." };
  }
  const a = decimal(actual.mark.exactText);
  const e = decimal(estimate.mark.exactText);
  if (!a || !e) return { reason: "Source precision exceeds the supported calculation range." };
  // Align the source decimal tokens before subtracting, including amounts above 2^53.
  const places = Math.max(0, a.places, e.places);
  const difference = a.coefficient * 10n ** BigInt(places - a.places) - e.coefficient * 10n ** BigInt(places - e.places);
  const digits = (difference < 0n ? -difference : difference).toString().padStart(places + 1, "0");
  const magnitude = places ? digits.slice(0, -places) + "." + digits.slice(-places) : digits;
  const value = (difference < 0n ? "-" : "") + magnitude;
  const outcome = difference === 0n ? "In line" : difference > 0n ? "Above estimate" : "Below estimate";
  return { value, outcome, actual: actual.mark.exactText, consensus: estimate.mark.exactText };
}
