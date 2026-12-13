import type { ReadyInspection } from "./ExploreLinks";

function sourceLink(link: string) {
  try {
    const parsed = new URL(link, window.location.origin);
    if (parsed.protocol === "https:" || parsed.protocol === "http:") return parsed.href;
  } catch {
    return undefined;
  }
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
      {inspection?.rows.map(({ ref, amount, sourceLink: href }) => (
        <div key={ref.rowId} className="flex flex-wrap gap-2">
          <span>{ref.instrument}</span>
          <span>{ref.field}</span>
          <span>{ref.period}</span>
          <strong>{amount}</strong>
          <span>
            {[
              ref.currency === ref.unit ? null : ref.currency,
              ref.unit,
              ref.scale,
              ref.basis,
            ]
              .filter(Boolean)
              .join(" · ")}
          </span>
          <span>{ref.rowId}</span>
          <span>{ref.revision}</span>
          <a href={sourceLink(href)} target="_blank" rel="noopener noreferrer">
            {ref.source} · {ref.dataset}
          </a>
        </div>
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
