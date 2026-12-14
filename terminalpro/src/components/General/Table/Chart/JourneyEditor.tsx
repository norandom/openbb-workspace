import { createContext, useContext, useLayoutEffect } from "react";
import { Button } from "~/components/ds/atoms/Button";
import { seriesKey } from "~/lib/exploration/alignment";
import type { Snapshot, Window } from "~/lib/exploration/journey/types";
import type { EditorCapture } from "~/lib/exploration/recipeFields";
import type { useExploreLinks } from "./ExploreLinks";
import { useCapture } from "./ExplorePersonal";
import {
  branchSource,
  useJourneyBranch,
  type BranchSource,
} from "./JourneyBranch";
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
    columns: [
      ...(snapshot.axes.x ? [snapshot.axes.x] : []),
      ...snapshot.axes.y,
    ],
    filters: Object.fromEntries(
      snapshot.filters.map((f) => [f.column, f.model]),
    ),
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
      const editor = workspace.page ?? workspace.rootEditor.current;
      editor.inspection = links.inspection;
      editor.markSelected = links.inspectedAs !== "row";
      const original = new Set(
        workspace.step.selection.rows.map((ref) => ref.rowId),
      );
      const result: Partial<Snapshot> = {
        selectedKeys: rows
          .map((r) => r.ref.rowId)
          .filter((id) => original.has(id)),
        window: context.window,
      };
      try {
        const { columns, family, filters } = read();
        return {
          ...result,
          selectedKeys: rows
            .filter(
              ({ ref }) =>
                original.has(ref.rowId) ||
                columns.slice(1).includes(seriesKey(ref)),
            )
            .map(({ ref }) => ref.rowId),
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
    {
      ...context.source.selection.inputs,
      cutoff: context.source.selection.stamp.cutoff,
      window: context.window,
    },
    links.view,
    rows,
    workspace.page?.nativeOwner,
    links.inspectedAs === "row" ? null : links.inspection,
  );
  if (!branch) return null;
  const selected = source ?? {
    ...context.source,
    seriesOnly: true,
    owner: workspace.page?.nativeOwner,
  };
  return (
    <Button
      size="xs"
      variant="secondary"
      type="button"
      data-journey-add
      disabled={!rows.length}
      onClick={() => branch(selected)}
    >
      Add data
    </Button>
  );
}
