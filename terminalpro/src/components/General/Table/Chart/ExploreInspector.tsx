import { instrumentLabel } from "./exploreProjection";
import { useJourneyWorkspace } from "./JourneyWorkspace";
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

function ObservationSource({
  row: { ref, amount, sourceLink: href },
}: {
  row: SourceRow;
}) {
  const attribution = [
    ref.source,
    ref.institution !== ref.source && ref.institution,
    ref.dataset,
  ]
    .filter(Boolean)
    .join(" · ");
  if (!href.startsWith("#monitor-evidence/")) {
    return (
      <a href={sourceLink(href)} target="_blank" rel="noopener noreferrer">
        {attribution}
      </a>
    );
  }
  // A provider can revise a dated value. Keep the evidence within this opening.
  const expected = `#monitor-evidence/${encodeURIComponent(ref.revision)}/${encodeURIComponent(ref.rowId)}`;
  if (href !== expected) return <span>{attribution} · Source edition unavailable</span>;
  return (
    <>
      {attribution}
      <details key={expected}>
        <summary>Checked observation</summary>
        <p>
          {ref.instrument} · {ref.field} · {ref.period} · {amount} {ref.currency}{" "}
          {ref.unit} · Scale {ref.scale} · {ref.basis}
        </p>
        <p>
          {ref.rowId} · {ref.revision}
        </p>
      </details>
    </>
  );
}

function SourceRecord({ row: { ref, amount, sourceLink: href } }: { row: SourceRow }) {
  const subject = useJourneyWorkspace()?.step.selection.subject;
  return (
    <article className="explore-record">
      <header>
        <strong>
          {instrumentLabel(ref.instrument, subject)} · {ref.field}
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
          <ObservationSource row={{ ref, amount, sourceLink: href }} />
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
