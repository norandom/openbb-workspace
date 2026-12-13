import { createContext, useContext, useLayoutEffect, useRef, useState } from "react";
import {
  type ResearchAccess,
  type ResearchWidget,
  researchChart,
  researchWidgets,
} from "~/lib/exploration/research";
import type { SourceRow } from "~/lib/exploration/selection";
import { ExploreInspector } from "./ExploreInspector";
import type { ReadyInspection } from "./ExploreLinks";
import { ExploreResearchWidget } from "./ExploreResearchWidget";

type Scope = ResearchAccess & { cutoff: string; benchmark?: string };
export const ResearchContext = createContext<Scope | undefined>(undefined);

type Props = {
  rows: readonly SourceRow[];
  count: number;
  inspection?: ReadyInspection | null;
  previous?: ResearchWidget;
};
const destinations = Object.keys(researchWidgets) as ResearchWidget[];

function Preview({
  rows,
  count,
  scope,
}: Pick<Props, "rows" | "count"> & { scope: Scope }) {
  const details = [
    ...new Set(
      rows.map(({ ref }) =>
        [
          ref.instrument,
          ref.field,
          ref.period,
          ref.basis,
          ref.unit,
          ref.currency,
          `Scale ${ref.scale}`,
          ref.source,
          ref.institution,
          ref.dataset,
          ref.frequency,
          ref.revision,
        ]
          .filter(Boolean)
          .join(" · "),
      ),
    ),
  ];
  return (
    <section aria-label="Inherited context">
      <p>
        {rows.length} of {count} observations · Original basis and edition · Already
        loaded
      </p>
      <p>
        Cutoff {scope.cutoff}
        {scope.benchmark && ` · Benchmark ${scope.benchmark}`}
      </p>
      <ul>
        {details.map((detail) => (
          <li key={detail}>{detail}</li>
        ))}
      </ul>
    </section>
  );
}

type Visit = Props & { scope: Scope; back: () => void };
function ResearchVisit({ scope, rows, count, inspection, previous, back }: Visit) {
  const dialog = useRef<HTMLDialogElement>(null);
  const close = useRef<HTMLButtonElement>(null);
  const [choice, choose] = useState<ResearchWidget>();
  const [widget, open] = useState<ResearchWidget>();
  const [message, report] = useState("");
  const [waiting, wait] = useState(false);
  const pending = useRef<AbortController | null>(null);
  useLayoutEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => {
      pending.current?.abort();
      element.close();
    };
  }, []);
  useLayoutEffect(() => {
    if (widget) close.current?.focus();
  }, [widget]);
  const projection = researchChart(rows);
  const reason = projection.status === "unavailable" ? projection.reason : undefined;
  async function apply() {
    if (!choice || pending.current || scope.signal.aborted) return;
    const request = new AbortController();
    const abort = () => request.abort();
    scope.signal.addEventListener("abort", abort, {
      once: true,
      signal: request.signal,
    });
    pending.current = request;
    wait(true);
    report("");
    try {
      const allowed = await scope.authorize(choice, rows, request.signal);
      if (request.signal.aborted || scope.signal.aborted) return;
      if (allowed === true) open(choice);
      else report("Permission denied for this widget.");
    } catch {
      if (!request.signal.aborted && !scope.signal.aborted)
        report("Could not check widget permission. Try again.");
    } finally {
      scope.signal.removeEventListener("abort", abort);
      if (!request.signal.aborted && !scope.signal.aborted) wait(false);
      pending.current = null;
    }
  }
  return (
    <dialog
      ref={dialog}
      aria-label={widget ? researchWidgets[widget] : "Research widgets"}
      className="explore-research"
      onCancel={(event) => {
        event.stopPropagation();
        event.preventDefault();
        back();
      }}
    >
      <header className="explore-heading">
        <button ref={close} type="button" onClick={back}>
          Back
        </button>
        <h2>{widget ? researchWidgets[widget] : "Research widgets"}</h2>
      </header>
      {widget ? (
        <>
          <p>
            Cutoff {scope.cutoff}
            {scope.benchmark && ` · Benchmark ${scope.benchmark}`}
          </p>
          {inspection && (
            <details>
              <summary>Inspected source and method</summary>
              <ExploreInspector inspection={inspection} />
            </details>
          )}
          <ExploreResearchWidget
            widget={widget}
            rows={rows}
            cutoff={scope.cutoff}
            next={(selected) =>
              previous ? null : (
                <ResearchActions
                  rows={selected}
                  count={rows.length}
                  previous={widget}
                  inspection={
                    inspection?.rows.every((row) => selected.includes(row))
                      ? inspection
                      : null
                  }
                />
              )
            }
          />
        </>
      ) : (
        <>
          {destinations
            .filter((id) => id !== previous)
            .map((id) => (
              <div key={id}>
                <button
                  type="button"
                  disabled={waiting || (id === "research-chart" && !!reason)}
                  onClick={() => {
                    choose(id);
                    report("");
                  }}
                >
                  Preview {researchWidgets[id]}
                </button>
                {id === "research-chart" && reason && <p>{reason}</p>}
              </div>
            ))}
          {choice && (
            <>
              <Preview rows={rows} count={count} scope={scope} />
              {inspection?.derivation && <ExploreInspector inspection={inspection} />}
              <button type="button" disabled={waiting} onClick={apply}>
                Open widget
              </button>
            </>
          )}
          {waiting && <p role="status">Checking widget permission…</p>}
          {message && <p role="alert">{message}</p>}
        </>
      )}
    </dialog>
  );
}

export function ResearchActions(props: Props) {
  const scope = useContext(ResearchContext);
  const [visiting, visit] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  const restore = useRef(false);
  useLayoutEffect(() => {
    if (!visiting && restore.current) opener.current?.focus({ preventScroll: true });
  }, [visiting]);
  if (!scope) return null;
  return (
    <>
      <button
        type="button"
        ref={opener}
        disabled={!props.rows.length}
        onClick={() => visit(true)}
      >
        Research widgets
      </button>
      {visiting && (
        <ResearchVisit
          {...props}
          scope={scope}
          back={() => {
            restore.current = true;
            visit(false);
          }}
        />
      )}
    </>
  );
}
