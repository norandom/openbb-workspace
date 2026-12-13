import { useEffect, useId, useState } from "react";
import { type AnnualEvidence, liveAnnual } from "./annualEvidence";
import Chart from "./Chart";
import { cashCheck, type Live, type LiveLine, validateLive } from "./live";
import { amount, ScalePicker } from "./Values";

type Props = {
  base: string;
  symbol: string;
  method: string;
  expectedExchange?: string;
  initialField?: string;
};

export function LiveReview({
  base,
  symbol,
  method,
  expectedExchange,
  initialField,
}: Props) {
  const [data, setData] = useState<{ view: Live; revision: string }>();
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    const url = new URL("annual/live", base);
    url.searchParams.set("symbol", symbol);
    fetch(url, { signal: controller.signal, cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) {
          const failure = await response.json();
          if (typeof failure.detail !== "string" || failure.detail.length > 200)
            throw new Error();
          if (!controller.signal.aborted) setError(failure.detail);
          return;
        }
        const view = validateLive(await response.json(), symbol);
        const revision = response.headers.get("X-Method-Sha256");
        if (!revision || !/^[0-9a-f]{64}$/.test(revision)) throw new Error();
        if (!controller.signal.aborted) setData({ view, revision });
      })
      .catch(() => {
        if (!controller.signal.aborted)
          setError(
            "Annual observations unavailable or inconsistent. Check the listing and retry.",
          );
      });
    return () => controller.abort();
  }, [base, symbol]);
  if (error)
    return (
      <p role="alert">
        {symbol} · {error}
      </p>
    );
  if (!data || data.view.symbol !== symbol)
    return <p role="status">Loading {symbol} annual statements…</p>;
  if (expectedExchange !== undefined && data.view.exchange !== expectedExchange)
    return (
      <p role="alert">
        The annual response did not confirm the requested exchange. Statements withheld.
      </p>
    );
  return (
    <AnnualStatements
      view={data.view}
      revision={data.revision}
      initialField={initialField}
      base={base}
      method={`${method}?revision=${data.revision}`}
    />
  );
}

function StatementPlot({
  activeIndex,
  onInspect,
  line,
  billions,
  evidence,
}: {
  line: LiveLine;
  billions: boolean;
  evidence?: AnnualEvidence;
  activeIndex: number;
  onInspect: (index: number) => void;
}) {
  const reported = line.points.filter((p) => p.exact !== null);
  const currencies = new Set(reported.map((p) => p.currency));
  if (currencies.size !== 1 || !reported[0]?.currency)
    return (
      <p>
        Comparable reporting currency unavailable. Review the individual observations
        below.
      </p>
    );
  const unit = reported[0].currency + (billions ? " billion" : " million");
  const points = line.points.map((p) => ({
    year: Number(p.periodEnd.slice(0, 4)),
    label: p.periodEnd,
    provider: p.provider === null ? null : p.provider / (billions ? 1e9 : 1e6),
    report: null,
  }));
  return (
    <>
      <h2>
        <b>01</b>
        {line.label}
        <small>FMP · {unit}</small>
      </h2>
      <Chart
        activeIndex={activeIndex}
        onInspect={onInspect}
        evidence={evidence}
        points={points}
        unit={unit}
        single
      />
    </>
  );
}

function displayScaled(value: number, billions: boolean) {
  const scaled = value / (billions ? 1e9 : 1e6);
  return scaled && Math.abs(scaled) < 1e-8
    ? scaled.toExponential(3).replace("-", "−")
    : amount(scaled);
}

function rawAmount(value: string) {
  const [whole, fraction] = value.split(".");
  const formatted = BigInt(whole).toLocaleString("en-US");
  const sign = whole === "-0" ? "−" : "";
  return sign + formatted + (fraction ? `.${fraction}` : "");
}

function AnnualStatements({
  view,
  revision,
  initialField,
  base,
  method,
}: {
  view: Live;
  revision: string;
  initialField?: string;
  base: string;
  method: string;
}) {
  const [selected, select] = useState(
    view.lines.find((l) => l.id === (initialField ?? "free_cash_flow")) ??
      view.lines[0],
  );
  const [index, year] = useState(view.periodEnds.length - 1);
  const [billions, change] = useState(false);
  const point = selected.points[index];
  const group = useId();
  return (
    <div className="sap-review live-annual">
      <main>
        <header>
          <span className="brand">
            <em />
            QOPENBB
          </span>
          <strong>{view.symbol}</strong>
          {view.name}
          <small>
            {view.exchange ?? "Exchange unavailable"} ·{" "}
            {view.standard ?? "Accounting basis unverified"}
          </small>
          <a href={method} target="_blank" rel="noopener noreferrer">
            Calculation guide ↗
          </a>
          <span className="stamp">
            Requested{" "}
            {new Date(view.observedAt).toISOString().slice(0, 19).replace("T", " ")} UTC
          </span>
        </header>
        <div className="headline">
          <h1>Annual Review</h1>
          <ScalePicker billions={billions} change={change} />
          <span>FMP · {view.periodEnds.length} period ends</span>
          <span className="status">Provider statements · No report comparison</span>
        </div>
        <section className="pair">
          <article>
            <StatementPlot
              activeIndex={index}
              onInspect={year}
              evidence={liveAnnual(view, selected, revision)}
              line={selected}
              billions={billions}
            />
          </article>
          <aside>
            <h2>
              <b>02</b>Source observation · original units
              <small>
                <select
                  aria-label="Statement period end"
                  value={index}
                  onChange={(e) => year(Number(e.target.value))}
                >
                  {view.periodEnds.map((end, i) => (
                    <option key={end} value={i}>
                      {end}
                    </option>
                  ))}
                </select>
              </small>
            </h2>
            <div className="explain">
              <div
                className="equation"
                aria-live="polite"
                data-exact={point.exact ?? ""}
              >
                {point.exact === null
                  ? "Unavailable"
                  : `${rawAmount(point.exact)} ${point.currency ?? "unit unknown"}`}
              </div>
              <p>{selected.note}</p>
              <code>FMP / {point.field}</code>
              <div className="refs">
                <a
                  href={base + point.source.slice(1)}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Request current source rows ↗
                </a>
              </div>
            </div>
          </aside>
        </section>
        <section>
          <h2>
            <b>03</b>Statement observations{" "}
            <small>
              {billions ? "Billions" : "Millions"} · reporting currency per cell
            </small>
          </h2>
          <div
            className="scroll"
            // biome-ignore lint/a11y/noNoninteractiveTabindex: Keyboard users need to scroll the annual observations table.
            tabIndex={0}
            role="region"
            aria-label="Annual statement observations"
          >
            <table className="matrix">
              <thead>
                <tr>
                  <th>Annual line</th>
                  {view.periodEnds.map((end) => (
                    <th key={end}>{end}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {view.lines.map((line) => (
                  <tr key={line.id}>
                    <th scope="row">
                      <label>
                        <input
                          type="radio"
                          name={group}
                          checked={line.id === selected.id}
                          onChange={() => select(line)}
                        />
                        {line.label}
                      </label>
                    </th>
                    {line.points.map((p) => (
                      <td key={p.periodEnd} title={p.exact ?? "Missing"}>
                        {p.provider === null
                          ? "—"
                          : displayScaled(p.provider, billions) +
                            " " +
                            (p.currency ?? "unit unknown") +
                            (billions ? " bn" : " m")}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
        <Checks view={view} />
      </main>
    </div>
  );
}

function Checks({ view }: { view: Live }) {
  return (
    <section className="record">
      <h2>
        <b>04</b>FMP free cash flow check{" "}
        <small>Original units · reported less reconstructed</small>
      </h2>
      <p>
        Reconstruct FMP free cash flow by adding signed capital expenditure to operating
        cash flow.
      </p>
      {view.periodEnds.map((end, i) => {
        const result = cashCheck(view, i);
        return (
          <details key={end}>
            <summary>
              {end} · {result.status}
            </summary>
            <code>{result.equation}</code>
          </details>
        );
      })}
      <h2>
        <b>05</b>House annual cash flow <small>issuer_annual_fcf@1</small>
      </h2>
      {view.withholding && <p>{view.withholding}</p>}
      {view.runs.map((run) => (
        <details key={run.periodEnd}>
          <summary>
            {run.periodEnd} · {run.status}
          </summary>
          {run.value !== null && (
            <p>
              {run.value}{" "}
              {
                view.lines
                  .flatMap((l) => l.points)
                  .find((p) => p.periodEnd === run.periodEnd && p.currency)?.currency
              }
            </p>
          )}
          <p>{run.reason}</p>
          <code>Input SHA-256 {run.inputs}</code>
          <code>Output SHA-256 {run.fingerprint}</code>
        </details>
      ))}
      {view.limitations.map((item) => (
        <p key={item.route}>
          {item.route} · {item.reason}
        </p>
      ))}
    </section>
  );
}
