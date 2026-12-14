import { createContext, useContext, useLayoutEffect } from "react";
import type { Snapshot, Window } from "~/lib/exploration/journey/types";
import type { EditorCapture } from "~/lib/exploration/recipeFields";
import type { useExploreLinks } from "./ExploreLinks";
import { useCapture } from "./ExplorePersonal";
import { branchSource, useJourneyBranch, type BranchSource } from "./JourneyBranch";
import { useJourneyWorkspace } from "./JourneyWorkspace";
export const JourneyEditorContext = createContext<{
  window: Window;
  source: BranchSource;
} | null>(null);
export function useJourneyInitial(): EditorCapture | undefined {
  const snapshot = useJourneyWorkspace()?.step.snapshot;
  if (!snapshot?.chart) return;
  return {
    family: snapshot.chart,
    columns: [...(snapshot.axes.x ? [snapshot.axes.x] : []), ...snapshot.axes.y],
    filters: Object.fromEntries(snapshot.filters.map((f) => [f.column, f.model])),
  };
}
export function JourneyEditorActions({
  links,
}: {
  links: ReturnType<typeof useExploreLinks>;
}) {
  const workspace = useJourneyWorkspace();
  const context = useContext(JourneyEditorContext);
  const read = useCapture();
  const branch = useJourneyBranch();
  const rows = links.inspection?.rows ?? links.view.rows;
  useLayoutEffect(() => {
    if (!workspace || !context) return;
    workspace.capture.current = () => {
      if (workspace.page) {
        workspace.page.inspection = links.inspection;
        workspace.page.markSelected = links.inspectedAs !== "row";
      }
      const result: Partial<Snapshot> = {
        selectedKeys: rows.map((r) => r.ref.rowId),
        window: context.window,
      };
      try {
        const { columns, family, filters } = read();
        return {
          ...result,
          chart: family,
          axes: { x: columns[0] ?? null, y: columns.slice(1) },
          filters: Object.entries(filters).map(([column, model]) => ({
            column,
            model: model as Snapshot["filters"][number]["model"],
          })),
        };
      } catch {
        return result;
      }
    };
    return () => {
      workspace.capture.current = undefined;
    };
  });
  if (!context || !workspace) return null;
  const source = branchSource(
    context.source.selection.subject,
    { ...context.source.selection.inputs, window: context.window },
    links.view,
    rows,
    workspace.page?.nativeOwner,
    links.inspectedAs === "row" ? null : links.inspection,
  );
  if (!source || !branch) return null;
  return (
    <button onClick={() => branch(source)}>Explore selected observations</button>
  );
}
