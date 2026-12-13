import { type ReactNode, useState } from "react";
import type { MonitorRequest } from "~/lib/monitor/contract";
import { amount, instant } from "~/lib/monitor/evidence";
import { difference, exact } from "./amounts";
import { MacroCurve } from "./MacroCurve";

type Forecast = {
  time: string;
  definition: string;
  period: string;
  unit: string;
  value: string;
};
type Release = Omit<Forecast, "value"> & {
  series: string;
  actual: string;
  prior: string | null;
  revision: string | null;
  consensus: readonly Forecast[];
  checkedSurprise: string | null;
};
type Tenor = { months: number; day: string; basis: string; percent: string | null };
export type VerifiedMacro = {
  evaluationId: string;
  receipt: string;
  basis: "nominal";
  day: string;
  comparisonDay?: string;
  tenors: readonly Tenor[];
  releases: readonly Release[];
};
type Window = MonitorRequest["window"];
type Props = {
  window: Window;
  evaluationId: string;
  verified?: VerifiedMacro;
  children: ReactNode;
};

function micros(time: string) {
  if (!instant.safeParse(time).success) return null;
  return (
    BigInt(Date.parse(time)) * 1000n +
    BigInt((time.match(/\.(\d+)/)?.[1] ?? "").padEnd(6, "0").slice(3))
  );
}

function surprise(event: Release) {
  const published = micros(event.time);
  const earlier = event.consensus.filter((f) => {
    const time = micros(f.time);
    return time !== null && published !== null && time < published;
  });
  if (!earlier.length) return "No earlier consensus";
  const eligible = earlier
    .filter(
      (f) =>
        f.definition === event.definition &&
        f.period === event.period &&
        f.unit === event.unit,
    )
    .sort((a, b) => Number(micros(b.time)! - micros(a.time)!));
  const forecast = eligible[0];
  if (!forecast) return "Definition mismatch";
  if (eligible[1] && micros(forecast.time) === micros(eligible[1].time))
    return "Ambiguous consensus";
  const checked = event.checkedSurprise;
  if (
    !checked ||
    !amount.safeParse(checked).success ||
    !amount.safeParse(forecast.value).success
  )
    return "Unchecked difference";
  const result = difference(exact(event.actual), exact(forecast.value));
  const value = exact(checked);
  if (result.n * value.d !== value.n * result.d) return "Inconsistent difference";
  const unit = event.unit === "Percent" ? "percentage points" : event.unit;
  return (
    <>
      {forecast.value} at {forecast.time} · {value.n > 0n ? "+" : ""}
      {checked} {unit}
    </>
  );
}
function releases(events: readonly Release[], window: Window) {
  const cutoff = micros(window.cutoff);
  return events
    .filter((event) => {
      const time = micros(event.time);
      if (
        time === null ||
        cutoff === null ||
        time > cutoff ||
        !amount.safeParse(event.actual).success
      )
        return false;
      const day = new Intl.DateTimeFormat("sv-SE", { timeZone: window.zone }).format(
        new Date(event.time),
      );
      return window.start <= day && day <= window.end;
    })
    .sort((a, b) => Number(micros(a.time)! - micros(b.time)!));
}
function Calendar({ events }: { events: Release[] }) {
  return (
    <table aria-label="Economic releases">
      <thead>
        <tr>
          {[
            "Event time",
            "Series",
            "Period",
            "Unit",
            "Initial",
            "Prior",
            "Revision",
            "Consensus · surprise",
          ].map((label) => (
            <th key={label}>{label}</th>
          ))}
        </tr>
      </thead>
      <tbody>
        {events.map((e) => (
          <tr key={[e.time, e.series, e.period, e.definition].join("/")}>
            <th scope="row">{e.time}</th>
            <td>
              {e.series} · {e.definition}
            </td>
            <td>{e.period}</td>
            <td>{e.unit}</td>
            <td>{e.actual}</td>
            <td>{e.prior ?? "—"}</td>
            <td>{e.revision ?? "—"}</td>
            <td>{surprise(e)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function curves(data: VerifiedMacro, window: Window) {
  if (data.basis !== "nominal" || !data.day) return [];
  const grid = [...new Set(data.tenors.map((t) => t.months))]
    .filter((m) => Number.isSafeInteger(m) && m > 0)
    .sort((a, b) => a - b);
  function points(day: string) {
    const cutoff = new Intl.DateTimeFormat("sv-SE", { timeZone: window.zone }).format(
      new Date(window.cutoff),
    );
    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(day) ||
      day < window.start ||
      day > window.end ||
      day > cutoff
    )
      return null;
    const values = grid.map((months) => {
      const rows = data.tenors.filter((t) => t.months === months && t.day === day);
      const t = rows[0];
      return rows.length === 1 &&
        t.basis === data.basis &&
        amount.safeParse(t.percent).success
        ? t.percent
        : null;
    });
    return values.filter((v) => v !== null).length >= 2 ? { day, grid, values } : null;
  }
  const current = points(data.day);
  if (!current) return [];
  const prior =
    data.comparisonDay && data.comparisonDay < data.day && points(data.comparisonDay);
  return prior ? [current, prior] : [current];
}
export function MacroContext({ verified, evaluationId, window, children }: Props) {
  const [mode, setMode] = useState("Curve");
  const data =
    verified?.evaluationId === evaluationId && verified.receipt.trim()
      ? verified
      : null;
  const lines = data ? curves(data, window) : [];
  const events = data ? releases(data.releases, window) : [];
  const options = [
    ...(lines.length ? ["Curve"] : []),
    "Changes",
    ...(events.length ? ["Releases"] : []),
  ];
  const active = options.includes(mode) ? mode : "Changes";
  return (
    <div className="macro-changes">
      {options.length > 1 &&
        options.map((name) => (
          <button
            type="button"
            key={name}
            aria-pressed={active === name}
            onClick={() => setMode(name)}
          >
            {name}
          </button>
        ))}
      {active === "Curve" ? (
        <MacroCurve
          key={JSON.stringify([evaluationId, data?.receipt])}
          lines={lines}
          receipt={data!.receipt}
        />
      ) : active === "Releases" ? (
        <Calendar events={events} />
      ) : (
        <>
          <p>
            {!lines.length && "No matched nominal tenors on a verified common date. "}
            {!events.length &&
              "Release events and pre-release consensus are unverified."}
          </p>
          {children}
        </>
      )}
    </div>
  );
}
