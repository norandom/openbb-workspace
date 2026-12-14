import type { ReactNode } from "react";
import type {
  Definition,
  Step,
  Subject,
  Window,
} from "~/lib/exploration/journey/types";
import type { JourneyEntry } from "./JourneyEntryContext";
import type { JourneyWorkspace } from "./JourneyWorkspace";

export function subjectLabel(subject: Subject) {
  return subject.kind === "listing" ? subject.symbol : subject.seriesKey;
}

const labels: Record<string, string> = {
  qopenbb_market_monitor: "Market Monitor",
  "chart-editor": "Chart editor",
  "dated-evidence": "Dated evidence",
  "research-chart": "Research chart",
};

export function journeyTitle(
  entry: JourneyEntry,
  catalog: readonly Definition[],
  workspace: JourneyWorkspace,
) {
  return (step: Step) => {
    const id = step.destination;
    const widget =
      labels[id] ??
      catalog.find((d) => d.id === id)?.title ??
      (step.id === workspace.tree.rootId ? entry.frame.title : id);
    if (step.id === workspace.tree.rootId) return widget;
    if (id === "chart-editor") return step.selection.field;
    return workspace.pages.get(step.id)?.separateCurrent
      ? widget + " · Current data"
      : widget;
  };
}

export function JourneyHeading({
  step,
  period,
  children,
}: {
  step: Step;
  period: Window;
  children: ReactNode;
}) {
  return (
    <header className="qopenbb-journey-heading">
      <div>
        <h2 tabIndex={-1}>
          {subjectLabel(step.selection.subject)} · {step.selection.field}
        </h2>
        <span>
          {period.start ?? "—"} – {period.end ?? "—"}
        </span>
      </div>
      <details>
        <summary>Source details</summary>
        <p>
          {step.stamp.source} · {step.stamp.dataset} · {step.stamp.revision}
        </p>
      </details>
      <div className="qopenbb-journey-actions">{children}</div>
    </header>
  );
}
