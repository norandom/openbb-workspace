import { instant } from "./evidence";
import { fred, income, news, price, ratios, validDay } from "./mappings";
import type { SavedStep } from "./types";

// The native receipt carries an operation ID. The short and dotted forms are
// the earlier selection contracts used by Transfer for the same operations.
const datasets: Partial<Record<SavedStep["destination"], readonly string[]>> = {
  [income]: [
    "equity/fundamental/income",
    "income",
    "equity.fundamental.income",
    income,
  ],
  [price]: [
    "equity/price/historical",
    "prices",
    "equity.price.historical",
    price,
  ],
  [ratios]: [
    "equity/fundamental/ratios",
    "ratios",
    "equity.fundamental.ratios",
    ratios,
  ],
  [fred]: ["economy.fred_series"],
  [news]: ["news/company"],
  equity_fundamental_balance_fmp_obb: ["equity/fundamental/balance"],
  equity_fundamental_cash_fmp_obb: ["equity/fundamental/cash"],
  equity_historical_market_cap_fmp_obb: ["equity/historical_market_cap"],
};

function containsPeriod(step: SavedStep, period: string) {
  const observed = instant(period);
  if (observed === undefined) return false;
  return [step.period, step.stamp.coverage].every(({ start, end }) => {
    const first = instant(start);
    const last = instant(end);
    return (
      (start === null || (first !== undefined && first <= observed)) &&
      (end === null || (last !== undefined && observed <= last))
    );
  });
}

function matchesKey(key: string, step: SavedStep) {
  const { subject, field, stamp } = step;
  if (key.startsWith("[")) {
    const [dataset, instrument, selectedField, period] = JSON.parse(key);
    return (
      containsPeriod(step, period) &&
      dataset === stamp.dataset &&
      selectedField === field &&
      (subject.kind === "listing"
        ? [subject.symbol, subject.listingId].includes(instrument)
        : instrument === subject.seriesKey)
    );
  }
  if (key.startsWith("fred:")) {
    const [, series, period, index, ...rest] = key.split(":");
    return (
      !rest.length &&
      subject.kind === "series" &&
      series === subject.seriesKey &&
      field === series &&
      validDay(period) &&
      containsPeriod(step, period) &&
      /^\d+$/.test(index)
    );
  }
  // Opaque row IDs acquire their identity through the saved digest and authorized replay.
  return true;
}

export function matchesEvidence(step: SavedStep) {
  const { destination, stamp, subject, inputs, field } = step;
  const provider = subject.kind === "listing" ? "fmp" : "fred";
  if (
    (subject.kind === "series" && subject.dataset !== "FRED") ||
    stamp.source.toLowerCase() !== provider ||
    (inputs.provider && inputs.provider !== provider)
  )
    return false;
  if (
    inputs.proxy &&
    (subject.kind !== "listing" ||
      inputs.proxy.listingId !== subject.listingId ||
      inputs.proxy.symbol !== subject.symbol ||
      inputs.proxy.venue !== subject.venue)
  )
    return false;
  const permitted = datasets[destination];
  if (
    permitted &&
    (!permitted.includes(stamp.dataset) ||
      (destination === fred
        ? subject.kind !== "series" || field !== subject.seriesKey
        : subject.kind !== "listing"))
  )
    return false;
  if (destination === news && (field !== "title" || step.selectionKeys.length))
    return false;
  return step.selectionKeys.every((key) => matchesKey(key, step));
}

// A chart may select another measured field of the very same statement row.
// The serialized chart axis and the original row must independently agree on
// its identity before private state can refer to that additional observation.
export function isSelectedChartRow(
  step: SavedStep,
  key: string,
  primary: Set<string>,
) {
  if (step.destination !== "chart-editor" || !key.startsWith("[")) return false;
  const row: unknown[] = JSON.parse(key);
  if (!Array.isArray(row) || row.length !== 5) return false;
  const [dataset, instrument, field, period, ordinal] = row;
  if (
    !primary.has(
      JSON.stringify([dataset, instrument, step.field, period, ordinal]),
    )
  )
    return false;
  return step.snapshot.axes.y.some((column) => {
    if (!column.startsWith("[")) return false;
    const axis = JSON.parse(column);
    return (
      axis[0] === step.stamp.source &&
      axis[1] === dataset &&
      axis[2] === instrument &&
      axis[3] === field &&
      axis[8] === step.stamp.revision
    );
  });
}
