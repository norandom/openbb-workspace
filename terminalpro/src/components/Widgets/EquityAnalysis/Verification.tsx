import type { Snapshot, USReview } from "./snapshot";
import { amount, Citation } from "./Values";

const panels = [
  [
    "Continuing operating cash flow",
    [
      ["As first published", "operating"],
      ["Interest received in operations", "received"],
      ["Interest paid in operations", "paid"],
      ["Excluding operating interest", "restated"],
    ],
    "Subtract both signed interest lines from the original amount. Check the classification of receipts and payments in each linked report.",
  ],
  [
    "Share-based awards",
    [
      ["Equity-settled expense", "equity"],
      ["Cash-settled expense", "cash"],
      ["Total expense", "total"],
    ],
    "Compare the provider adjustment with the equity-settled charge and total expense separately.",
  ],
  [
    "Investment and leases",
    [
      ["Combined asset purchases", "capex"],
      ["Lease principal", "lease"],
    ],
    "Check for separate tangible and intangible cash outflows and depreciation of owned assets before using the combined amount.",
  ],
] as const;

export function Ledgers({ checks, billions, unit }: Pick<Snapshot, "checks"> & {
  billions: boolean;
  unit: string;
}) {
  return (
    <div className="ledgers">
      {panels.map(([title, items, note], i) => (
        <article key={title}>
          <h2>
            <b>0{i + 4}</b>
            {title}
          </h2>
          <table>
            <thead>
              <tr>
                <th>{unit}</th>
                {checks.map((c) => (
                  <th key={c.year}>FY{c.year}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {items.map(([label, field]) => (
                <tr key={field}>
                  <th>{label}</th>
                  {checks.map((c) => (
                    <td key={c.year}>{amount(c[field] / (billions ? 1000 : 1))}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          <p>{note}</p>
          <div className="refs">
            {checks.map((c) => (
              <Citation
                key={c.year}
                year={c.year}
                page={i === 1 ? c.awards_page : c.operating_page}
              />
            ))}
            {i === 0 && <Citation year={2025} page={219} />}
          </div>
        </article>
      ))}
    </div>
  );
}

function Steps({ row }: { row: Snapshot["checks"][number] }) {
  return (
    <details>
      <summary>Recalculate operating cash flow and awards · EUR million (report scale)</summary>
      <p>Operating cash flow excluding signed interest lines</p>
      <code>
        {amount(row.operating)} − ({amount(row.received)}) − ({amount(row.paid)}
        ) = {amount(row.restated)}
      </code>
      <p>Sum of printed operating lines less the original subtotal</p>
      <code>
        {amount(Object.values(row.components).reduce((a, b) => a + b, 0))} −{" "}
        {amount(row.operating)} = {amount(row.sum_difference, true)}
      </code>
      <details>
        <summary>Inspect all operating lines · FY{row.year}</summary>
        <table>
          <tbody>
            {Object.entries(row.components).map(([field, value]) => (
              <tr key={field}>
                <th scope="row">{field.replaceAll("_", " ")}</th>
                <td>{amount(value, true)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <Citation year={row.year} page={row.operating_page} />
      </details>
      <p>Equity-settled plus cash-settled expense</p>
      <code>
        {amount(row.equity)} + {amount(row.cash)} = {amount(row.total)}
      </code>
    </details>
  );
}

function Reasons({ text }: { text: string }) {
  return (
    <ul>
      {text.split("; ").map((part, i) => (
        <li key={i}>{part}</li>
      ))}
    </ul>
  );
}

export function Verification({
  data,
  frozen,
}: {
  data: Snapshot | USReview;
  frozen: string;
}) {
  return (
    <section className="record">
      <h2>
        <b>{"checks" in data ? "07" : "04"}</b>Model decisions{" "}
        <small>Frozen {frozen}</small>
      </h2>
      {data.runs.map((r, i) => (
        <details key={r.inputs}>
          <summary>
            FY{r.year}{" "}
            {r.output === "equity_fcf_yield" ? "equity yield" : "FCF"} ·{" "}
            {r.status}
          </summary>
          {"checks" in data ? (
            r.output === "fcf" ? (
              <Steps row={data.checks[i]} />
            ) : (
              <p>
                The numerator depends on the FY{r.year} annual cash flow
                decision above.
              </p>
            )
          ) : (
            <p>
              {data.periodEnds[i]} · {data.standard} · The comparison source
              is separate from the model’s annual report anchors.
            </p>
          )}
          <details>
            <summary>Inputs and method decision</summary>
            <Reasons text={r.reason} />
          </details>
          {r.rules.map((rule) => (
            <details key={rule.rule_id}>
              <summary>
                {rule.rule_id} · v{rule.rule_version} · {rule.status} ·{" "}
                {rule.severity}
              </summary>
              <code>
                {rule.input_ids.join(" + ")} → {rule.output_ids.join(", ")}
              </code>
              <p>{rule.expected}</p>
              <p>
                Model residuals use the report less the house amount in{" "}
                {data.unit.slice(0, 3)}. The table shows the opposite sign in{" "}
                {data.unit.slice(0, 3)} millions.
              </p>
              <Reasons text={rule.observed} />
            </details>
          ))}
          <code>Input SHA-256 {r.inputs}</code>
          <code>Output SHA-256 {r.fingerprint}</code>
        </details>
      ))}
      <code>Bundle SHA-256 {data.digest}</code>
    </section>
  );
}
