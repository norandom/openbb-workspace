import { Fragment, useId, useState } from "react";
import { type AnnualEvidence, historicalAnnual } from "./annualEvidence";
import Chart from "./Chart";
import { Ledgers, Verification } from "./Verification";
import "./review.css";
import type {
  Annual,
  DisplayPoint,
  Snapshot,
  DisplayLine as SourceLine,
} from "./snapshot";
import "./workspace.css";

import { amount, Citation, ScalePicker } from "./Values";

type DisplayLine = Omit<SourceLine, "points"> & { points: DisplayPoint[] };

function Inspector({
  line,
  unit,
  evidence,
}: {
  line: DisplayLine;
  unit: string;
  evidence?: AnnualEvidence;
}) {
  const last = line.points.findLastIndex((p) => p.delta !== 0);
  const [index, setIndex] = useState(last < 0 ? 2 : last);
  const p = line.points[index];
  return (
    <section className="pair">
      <article>
        <h2>
          <b>01</b>
          {line.label}
          <small className="legend">
            <i /> FMP <i /> Issuer report · {unit}
          </small>
        </h2>
        <Chart
          activeIndex={index}
          onInspect={setIndex}
          evidence={evidence}
          points={line.points.map((p) => ({
            year: p.year,
            provider: p.provider ?? null,
            report: p.report ?? null,
          }))}
          unit={unit}
        />
      </article>
      <aside>
        <h2>
          <b>02</b>Source check{" "}
          <small>
            <select
              aria-label="Source fiscal year"
              value={index}
              onChange={(event) => setIndex(Number(event.target.value))}
            >
              {line.points.map((point, i) => (
                <option value={i} key={point.year}>
                  FY{point.year}
                </option>
              ))}
            </select>{" "}
            · {unit}
          </small>
        </h2>
        <div className="explain">
          <div className="equation" aria-live="polite">
            {p.delta === null ? (
              <strong>
                {p.provider === null ? "FMP value missing" : "Report value missing"}
              </strong>
            ) : (
              <>
                {amount(p.provider)} − ({amount(p.report)}) ={" "}
                <strong>{amount(p.delta, true)}</strong>
              </>
            )}
          </div>
          <p>{line.note}</p>
          <code>FMP / {p.field}</code>
          <div className="refs">
            {line.points.map((point) =>
              "url" in point ? (
                point.url ? (
                  <a
                    key={point.year}
                    href={point.url}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    FY{point.year}
                    {point.page ? ` p.${point.page}` : " report"} ↗
                  </a>
                ) : (
                  <span key={point.year}>FY{point.year} unavailable</span>
                )
              ) : (
                <Citation key={point.year} {...point} />
              ),
            )}
          </div>
        </div>
      </aside>
    </section>
  );
}

type Selection = {
  lines: DisplayLine[];
  unit: string;
  selected: DisplayLine;
  select: (id: string) => void;
};
function Matrix({ lines, selected, select, unit }: Selection) {
  const group = useId();
  return (
    <section>
      <h2>
        <b>03</b>Statement comparison <small>Select a row to update the chart</small>
      </h2>
      <div
        className="scroll"
        // biome-ignore lint/a11y/noNoninteractiveTabindex: Keyboard users can move through the annual observations matrix.
        tabIndex={0}
        role="region"
        onKeyDown={(event) => {
          if (
            event.target !== event.currentTarget ||
            event.altKey ||
            event.metaKey ||
            event.ctrlKey
          )
            return;
          const direction =
            event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
          if (
            !direction ||
            event.currentTarget.scrollWidth <= event.currentTarget.clientWidth
          )
            return;
          event.stopPropagation();
          event.preventDefault();
          event.currentTarget.scrollLeft += direction * 96;
        }}
        aria-label="Statement observations"
      >
        <table className="matrix">
          <thead>
            <tr>
              <th>{unit}</th>
              {selected.points.map((p) => (
                <th key={p.year} colSpan={3} scope="colgroup">
                  FY{p.year}
                </th>
              ))}
            </tr>
            <tr>
              <th>Annual line</th>
              {selected.points.map((p) => (
                <Fragment key={p.year}>
                  <th>FMP</th>
                  <th>Report</th>
                  <th>Δ</th>
                </Fragment>
              ))}
            </tr>
          </thead>
          <tbody>
            {lines.map((line) => (
              <tr key={line.id}>
                <th scope="row">
                  <label>
                    <input
                      type="radio"
                      name={group}
                      checked={line.id === selected.id}
                      onChange={() => select(line.id)}
                    />
                    {line.label}
                  </label>
                </th>
                {line.points.map((p) => (
                  <Fragment key={p.year}>
                    <td>{amount(p.provider)}</td>
                    <td>{amount(p.report)}</td>
                    <td className={p.delta ? "gap" : "same"}>
                      {amount(p.delta, true)}
                    </td>
                  </Fragment>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function date(value: string) {
  return new Date(value).toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

type Props = {
  data: Snapshot | Annual;
  onSwitch?: (symbol: string) => void;
  method?: string;
  archiveUrl?: string;
  initialField?: string;
};

function ReviewHeader({
  data,
  onSwitch,
  method,
  unit,
  billions,
  change,
}: Props & {
  unit: string;
  billions: boolean;
  change: (value: boolean) => void;
}) {
  const view = "symbol" in data ? data : null;
  const points = data.lines.flatMap((line) => line.points.map((point) => point.delta));
  const years = data.lines[0].points.map((point) => point.year);
  return (
    <>
      <header>
        <span className="brand">
          <em />
          QOPENBB
        </span>
        {view && onSwitch ? (
          <select
            aria-label="Issuer"
            value={view.symbol}
            onChange={(event) => onSwitch(event.target.value)}
          >
            <option value="SAP.DE">SAP.DE</option>
            <option value="META">META</option>
            <option value="MSFT">MSFT</option>
          </select>
        ) : (
          <strong>{view?.symbol ?? "SAP.DE"}</strong>
        )}
        {view?.name ?? "SAP SE"}
        <small>
          {view?.exchange ?? "XETRA"} &nbsp; / &nbsp; {view?.standard ?? "IFRS"} &nbsp;
          / &nbsp; {unit}
        </small>
        {method && (
          <a href={method} target="_blank" rel="noopener noreferrer">
            Calculation guide ↗
          </a>
        )}
        <span className="stamp">
          {data.close
            ? `Retrospective close · ${date(data.close)}`
            : "Close unavailable"}
        </span>
      </header>
      <div className="headline">
        <h1>Annual Review</h1>
        <ScalePicker billions={billions} change={change} />
        <span>
          FY{years[0]} to FY{years[2]}
          {view && ` · year end ${date(view.periodEnds[2]).slice(0, 6)}`}
        </span>
        <span className="status">
          {[
            ...new Set(
              data.runs.map(
                (r) => `${r.output === "fcf" ? "FCF" : "Yield"} ${r.status}`,
              ),
            ),
          ].join(" · ")}
        </span>
        <span>
          {points.filter((delta) => delta !== null && delta !== 0).length} differences /{" "}
          {points.filter((d) => d !== null).length} checks
          {points.includes(null) &&
            ` · ${points.filter((d) => d === null).length} missing`}
        </span>
      </div>
    </>
  );
}

export function Review(props: Props) {
  const { data } = props;
  const [id, select] = useState(props.initialField ?? data.lines[0].id);
  const [billions, change] = useState(false);
  const unit = data.unit.slice(0, 3) + (billions ? " billion" : " million");
  // Scale signed residuals independently of rounded chart labels.
  const scale = (value: number | null) => (value === null ? null : value / 1000);
  const lines = !billions
    ? data.lines
    : data.lines.map((line) => ({
        ...line,
        points: line.points.map((p) =>
          "url" in p
            ? {
                ...p,
                provider: scale(p.provider),
                report: scale(p.report),
                delta: scale(p.delta),
              }
            : {
                ...p,
                provider: p.provider / 1000,
                report: p.report / 1000,
                delta: p.delta / 1000,
              },
        ),
      }));
  const selected = lines.find((line) => line.id === id) ?? lines[0];
  return (
    <div className="sap-review">
      <main>
        <ReviewHeader {...props} unit={unit} billions={billions} change={change} />
        <Inspector
          key={selected.id}
          line={selected}
          unit={unit}
          evidence={historicalAnnual(
            data,
            data.lines.find((line) => line.id === selected.id) ?? data.lines[0],
            props.archiveUrl,
          )}
        />
        <Matrix lines={lines} unit={unit} selected={selected} select={select} />
        <div className="foot">
          Δ = FMP less issuer report · Signed amounts in {unit} ·
          {"checks" in data
            ? " Open and close refer to fiscal year balances"
            : " Published totals for comparison only · See the guide for source editions"}
        </div>
        {"checks" in data && (
          <Ledgers checks={data.checks} billions={billions} unit={unit} />
        )}
        <Verification
          unit={unit}
          data={data}
          frozen={
            date(data.frozen) +
            " " +
            new Date(data.frozen).toISOString().slice(11, 16) +
            " UTC"
          }
        />
      </main>
    </div>
  );
}
