import isEqual from "lodash.isequal";
import { useContext, useLayoutEffect, useState } from "react";
import { getOwnedDashboards } from "~/api/dashboard.api";
import { useWidgetContext } from "~/components/Widget.context";
import { TabContext } from "~/lib/contexts/TabContext";
import { captureTable } from "~/lib/exploration/journey/capture";
import type { Inputs, Listing } from "~/lib/exploration/journey/types";
import type { SpecialistSource } from "~/lib/exploration/recipe";
import type { ResearchAccess } from "~/lib/exploration/research";
import type { SourceRow } from "~/lib/exploration/selection";
import { specialistSelection } from "~/lib/exploration/specialist";
import { useAuthStore } from "~/lib/state/auth";
import { useBackendConnectorStore } from "~/lib/state/backendConnector";
import { usePermissionsStore } from "~/lib/state/permissions";
import type { SharedItem } from "~/lib/state/sharedApp";
import { ExploreEntry } from "./ExploreEntry";

interface Props {
  listing?: Listing;
  inputs?: Inputs;
  rows: readonly SourceRow[];
  source: SpecialistSource;
  title: string;
  savedTarget?: boolean;
  captureReturn?: (mode?: "journey") => () => boolean | void;
}
type Origin = { dashboard: string; widget: string; sourceId: string; kind: string };

async function stillInstalled({ dashboard, widget, sourceId, kind }: Origin) {
  const response = (await getOwnedDashboards()) as unknown as {
    owned?: Record<string, SharedItem>;
  };
  const widgets = response?.owned?.[dashboard]?.content?.data?.widgets;
  return !!widgets?.some(
    (w) =>
      w.id === widget && w.widgetId === kind && w.sourceId === sourceId && !w.disabled,
  );
}

function useGrant(kind: string, rows: readonly SourceRow[]) {
  const tab = useContext(TabContext);
  const {
    widget,
    activeDashboardId: dashboard,
    isPreview,
    isShared,
  } = useWidgetContext();
  const owner = useAuthStore((s) => s.user);
  const sourceId = widget?.sourceId ?? "";
  const id = widget?.id;
  const installed = useBackendConnectorStore((s) => s.getApiSourceById(sourceId));
  const granted = usePermissionsStore(
    (s) =>
      (!installed?.isSharedSource && !widget?.isSharedWidget) ||
      (s.permissions.backends.some(
        (b) => b.uuid === sourceId && b.access === "access",
      ) &&
        s.hasAccess(sourceId, kind)),
  );
  const allowed =
    !!owner?.token &&
    !!sourceId &&
    !!installed?.widgets?.[kind] &&
    !!id &&
    tab?.tabId === dashboard &&
    !isPreview &&
    !isShared &&
    widget.widgetId === kind &&
    !widget.disabled &&
    granted;
  const [grant, set] = useState<ResearchAccess>();
  // Parent widgets rerender during grid interaction. Only changed evidence invalidates an opening.
  const edition = JSON.stringify(rows);
  useLayoutEffect(() => {
    set(undefined);
    if (!allowed || !dashboard) return;
    const scope = new AbortController();
    const originals: SourceRow[] = JSON.parse(edition);
    const index = new Map(originals.map((row) => [row.ref.rowId, row]));
    const access = (scope: AbortController): ResearchAccess => ({
      independent: access,
      signal: scope.signal,
      async authorize(_, selected, signal) {
        if (
          signal.aborted ||
          scope.signal.aborted ||
          !selected.length ||
          selected.some((row) => !isEqual(row, index.get(row.ref.rowId)))
        )
          return false;
        const permitted = await stillInstalled({
          dashboard,
          widget: id,
          sourceId,
          kind,
        });
        if (!permitted || useAuthStore.getState().user !== owner) scope.abort();
        return !scope.signal.aborted && !signal.aborted;
      },
    });
    set(access(scope));
    return () => scope.abort();
  }, [allowed, owner, edition, dashboard, id, sourceId, kind]);
  return allowed && !grant?.signal.aborted ? grant : undefined;
}

export function SpecialistEntry({
  rows,
  source,
  title,
  listing,
  inputs,
  savedTarget,
  captureReturn,
}: Props) {
  const selection = specialistSelection(rows, source);
  const research = useGrant(source.widget, rows);
  if (!selection || !research)
    return (
      <span role="status">
        Explore unavailable ·{" "}
        {selection ? "Check source access" : "Check source identities and dates"}
      </span>
    );
  return (
    <ExploreEntry
      capture={
        listing && captureTable(selection, source, source.field, listing, inputs)
      }
      frame={{ selection, title, cutoff: source.cutoff, research }}
      source={source}
      savedTarget={savedTarget}
      captureReturn={captureReturn}
    />
  );
}
