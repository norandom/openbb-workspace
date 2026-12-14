import { instrumentLabel } from "./exploreProjection";
import { useJourneyWorkspace } from "./JourneyWorkspace";
import { useMemo } from "react";
import { seriesKey } from "~/lib/exploration/alignment";
import type { MarkBinding, ObservationRef } from "~/lib/exploration/selection";

function describePeriods(periods: Set<string>) {
  const values = [...periods];
  if (values.length < 2) return values[0];
  if (!values.every((period) => /^\d{4}-\d{2}-\d{2}$/.test(period)))
    return values.join(", ");
  values.sort();
  return `${values[0]} – ${values.at(-1)}`;
}

export function groupSeriesSources(bindings: readonly MarkBinding[]) {
  const series = new Map<string, { ref: ObservationRef; periods: Set<string> }>();
  for (const binding of bindings) {
    for (const ref of binding.refs) {
      const key = seriesKey(ref);
      const entry = series.get(key) ?? { ref, periods: new Set<string>() };
      entry.periods.add(ref.period);
      series.set(key, entry);
    }
  }
  return [...series].map(([key, { ref, periods }]) => ({
    key,
    ref,
    dates: describePeriods(periods),
  }));
}

export function ExploreSources({ bindings }: { bindings: readonly MarkBinding[] }) {
  const subject = useJourneyWorkspace()?.step.selection.subject;
  const series = useMemo(() => groupSeriesSources(bindings), [bindings]);
  if (!series.length) return null;
  return (
    <section aria-label="Series sources" className="explore-sources">
      {series.map(({ key, ref, dates }) => (
        <details key={key}>
          <summary>
            <strong>
              {instrumentLabel(ref.instrument, subject)} · {ref.field}
            </strong>
            <span>
              {[ref.source, ref.institution !== ref.source && ref.institution]
                .filter(Boolean)
                .join(" / ")}
            </span>
            <span>
              {[
                ref.currency !== ref.unit && ref.currency,
                ref.unit,
                `Scale ${ref.scale}`,
                ref.basis,
              ]
                .filter(Boolean)
                .join(" · ")}
            </span>
            <span>{dates}</span>
          </summary>
          <p>
            Instrument {ref.instrument} · Dataset {ref.dataset} · Revision{" "}
            {ref.revision}
          </p>
        </details>
      ))}
    </section>
  );
}
