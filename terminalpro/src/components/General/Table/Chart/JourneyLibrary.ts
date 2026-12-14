import { useCallback, useRef, useSyncExternalStore } from "react";
import { useWidgetContext } from "~/components/Widget.context";
import { subscribeStoryAccess } from "~/lib/eventsDocuments/access";
import { installedCatalog } from "~/lib/exploration/journey/catalog";
import type { TransferContext } from "~/lib/exploration/journey/transfer";
import { useAppStore } from "~/lib/state/app";
import { useAuthStore } from "~/lib/state/auth";
import { useBackendConnectorStore } from "~/lib/state/backendConnector";
import { usePermissionsStore } from "~/lib/state/permissions";
import { useSharedAppStore } from "~/lib/state/sharedApp";
import type { JourneyEntry } from "./JourneyEntryContext";

const denied: TransferContext = { catalog: [], localAccess: {}, accessRevision: "" };
const allowed = { discoverable: true, available: true };
const localAccess = {
  "chart-editor": allowed,
  "research-chart": allowed,
  "dated-evidence": allowed,
};

export function useJourneyLibrary(entry: JourneyEntry) {
  const context = useWidgetContext();
  const grant = useRef({ key: "", revision: 0 });
  const owner = useRef(useAuthStore.getState().user);
  const { activeDashboardId, isShared, isPreview, widget } = context;
  const { sourceId } = widget;
  const readContext = useCallback((): TransferContext => {
    const deny = () => {
      grant.current.key = "";
      return denied;
    };
    const { user } = useAuthStore.getState();
    if (
      !owner.current ||
      user !== owner.current ||
      !user.token ||
      isPreview ||
      !sourceId ||
      entry.frame.research.signal.aborted ||
      activeDashboardId !== entry.origin.dashboard
    )
      return deny();
    const dashboard = isShared
      ? useSharedAppStore.getState().sharedItems?.[activeDashboardId]
      : useAppStore.getState().items?.[activeDashboardId];
    const mounted = dashboard?.data?.widgets?.find((w) => w.id === entry.origin.widget);
    const source = useBackendConnectorStore.getState().getApiSourceById(sourceId);
    if (
      !mounted ||
      mounted.disabled ||
      mounted.widgetId !== entry.source.widget ||
      mounted.sourceId !== sourceId ||
      source?.id !== sourceId ||
      !source.widgets?.[entry.source.widget] ||
      source.widgets[entry.source.widget].disabled ||
      source.status === "error" ||
      source.status === "pending"
    )
      return deny();
    const restricted = isShared || source.isSharedSource || mounted.isSharedWidget;
    const permissions = usePermissionsStore.getState();
    const backend = permissions.permissions.backends.find((b) => b.uuid === sourceId);
    if (
      restricted &&
      (backend?.access !== "access" ||
        !permissions.hasAccess(sourceId, entry.source.widget))
    )
      return deny();
    const catalog = installedCatalog(source, (id) =>
      restricted
        ? {
            discoverable: !!backend?.widgets.some((w) => w.widgetId === id),
            available: permissions.hasAccess(sourceId, id),
          }
        : allowed,
    );
    const key = JSON.stringify([
      user.uuid,
      sourceId,
      source.url,
      source.endpointHeaders,
      source.updatedDate,
      !!restricted,
      catalog.map((d) => [d.id, d.available]),
    ]);
    // Regranting access starts a new scope even if the same credentials or URL return.
    if (key !== grant.current.key)
      grant.current = { key, revision: grant.current.revision + 1 };
    return { catalog, localAccess, accessRevision: String(grant.current.revision) };
  }, [entry, activeDashboardId, isPreview, isShared, sourceId]);
  const revision = useCallback(() => JSON.stringify(readContext()), [readContext]);
  useSyncExternalStore(subscribeStoryAccess, revision);
  return readContext;
}
