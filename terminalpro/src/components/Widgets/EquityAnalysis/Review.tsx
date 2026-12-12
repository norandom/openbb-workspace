import { Fragment, useId, useState } from "react";
import Chart from "./Chart";
import { Ledgers, Verification } from "./Verification";
import type { Snapshot, Line } from "./snapshot";
import "./review.css";

import { amount, Citation } from "./Values";

function Inspector({ line }: { line: Line }) {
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
            <i /> FMP <i /> SAP report
          </small>
        </h2>
        <Chart points={line.points} />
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
            · EUR m
          </small>
        </h2>
        <div className="explain">
          <div className="equation" aria-live="polite">
            {amount(p.provider)} − ({amount(p.report)}) ={" "}
            <strong>{amount(p.delta, true)}</strong>
          </div>
          <p>{line.note}</p>
          <code>FMP / {p.field}</code>
          <div className="refs">
            {line.points.map((point) => (
              <Citation key={point.year} {...point} />
            ))}
          </div>
        </div>
      </aside>
    </section>
  );
}

type Selection = { lines: Line[]; selected: Line; select: (id: string) => void };
function Matrix({ lines, selected, select }: Selection) {
  const group = useId();
  return (
    <section>
      <h2>
        <b>03</b>Statement comparison <small>Select a row to update the chart</small>
      </h2>
      <div
        className="scroll"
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
              <th>EUR million</th>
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

export function Review({ data }: { data: Snapshot }) {
  const [id, select] = useState(data.lines[0].id);
  const selected = data.lines.find((line) => line.id === id) ?? data.lines[0];
  const points = data.lines.flatMap((line) => line.points);
  return (
    <div className="sap-review">
      <main>
        <header>
          <span className="brand">
            <em />
            QOPENBB
          </span>
          <strong>SAP.DE</strong> SAP SE
          <small>XETRA &nbsp; / &nbsp; IFRS &nbsp; / &nbsp; EUR m</small>
          <span className="stamp">
            {data.close
              ? "Retrospective close · " + date(data.close)
              : "Close unavailable"}
          </span>
        </header>
        <div className="headline">
          <h1>Annual cash flow</h1>
          <span>FY2023 to FY2025</span>
          <span className="status">FCF &amp; yield withheld</span>
          <span>
            {points.filter((p) => p.delta).length} differences / {points.length} checks
          </span>
        </div>
        <Inspector key={selected.id} line={selected} />
        <Matrix lines={data.lines} selected={selected} select={select} />
        <div className="foot">
          Δ = FMP less SAP report · Signed amounts in EUR millions · Open and close
          refer to fiscal year balances
        </div>
        <Ledgers checks={data.checks} />
        <Verification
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
