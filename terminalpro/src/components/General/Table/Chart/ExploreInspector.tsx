import type { SourceRow } from "~/lib/exploration/selection";
import type { ReadyInspection } from "./ExploreLinks";

function sourceLink(link: string) {
  try {
    const parsed = new URL(link, window.location.origin);
    if (parsed.protocol === "https:" || parsed.protocol === "http:") return parsed.href;
  } catch {
    return undefined;
  }
}

function SourceRecord({ row: { ref, amount, sourceLink: href } }: { row: SourceRow }) {
  return (
    <article className="explore-record">
      <header>
        <strong>
          {ref.instrument} · {ref.field}
        </strong>
        <b>{amount}</b>
      </header>
      <dl>
        <dt>Period</dt>
        <dd>{ref.period}</dd>
        <dt>Basis</dt>
        <dd>{ref.basis}</dd>
        <dt>Units</dt>
        <dd>
          {[ref.currency !== ref.unit && ref.currency, ref.unit, `Scale ${ref.scale}`]
            .filter(Boolean)
            .join(" · ")}
        </dd>
        <dt>Source</dt>
        <dd>
          <a href={sourceLink(href)} target="_blank" rel="noopener noreferrer">
            {[
              ref.source,
              ref.institution !== ref.source && ref.institution,
              ref.dataset,
            ]
              .filter(Boolean)
              .join(" · ")}
          </a>
        </dd>
        <dt>Row ID</dt>
        <dd>{ref.rowId}</dd>
        <dt>Revision</dt>
        <dd>{ref.revision}</dd>
      </dl>
    </article>
  );
}

export function ExploreInspector({
  inspection,
  label,
}: {
  inspection: ReadyInspection | null;
  label?: string;
}) {
  const proof = inspection?.derivation;
  return (
    <section aria-label="Observation inspector">
      <h3>Observation inspector</h3>
      {label && inspection && <p>{label}</p>}
      {!inspection && <p>Select a chart mark or source row.</p>}
      {inspection?.rows.map((row) => (
        <SourceRecord key={row.ref.rowId} row={row} />
      ))}
      {proof && (
        <div>
          <span>{proof.formula}</span> <span>{proof.substitution}</span>{" "}
          <span>{proof.result}</span> <span>Check {proof.check}</span>
          <a
            href={sourceLink(proof.methodLink)}
            target="_blank"
            rel="noopener noreferrer"
          >
            {proof.method.id} · {proof.method.digest}
          </a>
        </div>
      )}
    </section>
  );
}
