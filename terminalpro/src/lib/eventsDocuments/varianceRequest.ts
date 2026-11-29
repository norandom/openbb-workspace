import { calendarFields } from "./evidence";
import type { CalendarProjection, CalendarRow } from "./calendar";

export const earningsModel = "issuer_earnings_variance";
export const earningsSchema = "fmp.earnings_calendar_row";

// The modeling contract accepts fixed-point strings. Expand scientific notation without using a binary float.
function fixedPoint(token: string) {
  const match = /^(-?)(\d+)(?:\.(\d+))?(?:e([+-]?\d+))?$/i.exec(token);
  if (!match || token.length > 128) return null;
  const digits = match[2] + (match[3] ?? "");
  if (!/[1-9]/.test(digits)) return "0";
  const point = match[2].length + Number(match[4] ?? 0);
  if (Math.abs(point) > 128) return null;
  const whole = (point < 1 ? "0" : digits.slice(0, point).padEnd(point, "0")).replace(/^0+(?=\d)/, "");
  const fraction = ("0".repeat(Math.max(0, -point)) + digits.slice(Math.max(0, point))).replace(/0+$/, "");
  if (whole.length > 38 || fraction.length > 38 || (whole + fraction).replace(/^0+|0+$/g, "").length > 38) return null;
  return match[1] + whole + (fraction ? "." + fraction : "");
}

function scaleExponent(multiplier: number | null) {
  if (multiplier === null) return 0;
  for (let exponent = -18; exponent <= 18; exponent++) {
    if (multiplier === 10 ** exponent) return exponent;
  }
  return undefined;
}

export function varianceRequest(row: CalendarRow, projection: CalendarProjection) {
  const retrieved = projection.receipt.providerRetrievedAt;
  if (projection.receipt.httpStatus !== 200 || !retrieved || !projection.rows.includes(row)) throw new Error("Calendar retrieval evidence is unavailable.");
  const locator = `fmp:earnings-calendar:${row.symbol}:${row.reportDate}:${retrieved}:${row.ordinal}`;
  const definitions = projection.receipt.evidence.metadata.value.fields;
  const rows = calendarFields.map((field) => {
    const { currency, scale, mark } = row.fields[field];
    const exponent = scaleExponent(scale);
    const validCurrency = currency === null || /^[A-Z]{3}$/.test(currency);
    const unit = exponent !== undefined && validCurrency ? definitions[field]?.unit : null;
    return {
      record_id: field, metric_id: field, entity_id: row.symbol, observation_date: row.reportDate,
      source_record_id: locator, value: mark ? fixedPoint(mark.exactText) : null,
      category: field.endsWith("_actual") ? "provider" : "estimate",
      context: { unit: unit || "unknown", currency: validCurrency ? currency : null, scale: exponent ?? 0, basis: "provider_reported",
        ...(row.fiscalPeriod === "unknown" ? {} : { fiscal_period: row.fiscalPeriod }) },
    };
  });
  return {
    model_id: earningsModel, method_version: "1",
    assumptions: { version: "1", effective_date: row.reportDate, assumptions: [] },
    inputs: {
      schema_id: earningsSchema, schema_version: "1",
      provenance: { origin: "user_supplied", source: "fmp.earnings_calendar", retrieved_at: retrieved,
        query: [["symbol", row.symbol], ["report_date", row.reportDate], ["locator", locator],
          ["disclosure", "Retrieved FMP calendar comparison. Estimate vintage and point-in-time chronology unverified. Fiscal period and currency as supplied."],
          ...(row.lastUpdated ? [["last_updated", row.lastUpdated]] : []),
          ...(row.timezone !== "unknown" ? [["source_timezone", row.timezone]] : []),
          ...(row.confirmationStatus !== "unknown" ? [["confirmation_status", row.confirmationStatus]] : []),
          ...calendarFields.map((field) => [field + "_source_scale", String(row.fields[field].scale ?? "unknown")])] },
      tables: [{ table_id: "earnings_row", grain: "One FMP field per issuer release row",
        keys: ["entity_id", "metric_id", "observation_date"], nullable: true, rows }],
    },
  };
}

export type VarianceRequest = ReturnType<typeof varianceRequest>;
