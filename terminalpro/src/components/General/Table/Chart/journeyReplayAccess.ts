import { getOwnedDashboards, getSharedDashboards } from "~/api/dashboard.api";
import type { SharedItem } from "~/lib/state/sharedApp";
import { installedCatalog } from "~/lib/exploration/journey/catalog";
import type { SavedTree } from "~/lib/exploration/journey/types";
import { useAppStore } from "~/lib/state/app";
import { useAuthStore } from "~/lib/state/auth";
import { useBackendConnectorStore } from "~/lib/state/backendConnector";
import { usePermissionsStore } from "~/lib/state/permissions";
import { useSharedAppStore } from "~/lib/state/sharedApp";

export function replayAccess(recipe: SavedTree, destination: string) {
  const { dashboard, widget } = recipe.origin;
  const shared = useSharedAppStore.getState().sharedItems?.[dashboard];
  const owned = useAppStore.getState().items?.[dashboard];
  const data = (owned ?? shared)?.data;
  const mounted = data?.widgets?.find((w) => w.id === widget);
  const stores = useBackendConnectorStore.getState();
  const candidates = mounted?.sourceId
    ? [stores.getApiSourceById(mounted.sourceId)]
    : stores.apiSources.filter((s) => !s.isSharedSource && s.widgets?.[destination]);
  const source = candidates.length === 1 ? candidates[0] : undefined;
  const raw = source?.widgets?.[destination];
  if (
    !useAuthStore.getState().user?.token ||
    !source?.id ||
    !raw ||
    raw.disabled ||
    source.status === "error" ||
    source.status === "pending"
  )
    return;
  const restricted = !!shared || source.isSharedSource || mounted?.isSharedWidget;
  const permissions = usePermissionsStore.getState();
  const backend = permissions.permissions.backends.find((b) => b.uuid === source.id);
  if (
    restricted &&
    (backend?.access !== "access" || !permissions.hasAccess(source.id, destination))
  )
    return;
  const catalog = installedCatalog(source, (id) => ({
    discoverable: id === destination,
    available: id === destination,
  }));
  const accessRevision = JSON.stringify([
    source.id,
    source.updatedDate,
    source.url,
    catalog,
  ]);
  const originAvailable =
    mounted && !mounted.disabled && mounted.widgetId === recipe.source.widget;
  return {
    source,
    context: { catalog, accessRevision, localAccess: {} },
    originAvailable,
    data,
  };
}

export async function freshOrigin(recipe: SavedTree, signal: AbortSignal) {
  const { dashboard, widget } = recipe.origin;
  const access = replayAccess(recipe, recipe.source.widget);
  if (!access?.originAvailable) return;
  const shared = !!useSharedAppStore.getState().sharedItems?.[dashboard];
  const owner = useAuthStore.getState().user;
  let record: SharedItem | undefined;
  if (shared) {
    const remote = await getSharedDashboards();
    record = remote.shared?.[dashboard] ?? remote.entity_shared?.[dashboard];
    if (!record?.is_shared) return;
  } else {
    const remote = (await getOwnedDashboards()) as unknown as {
      owned?: Record<string, SharedItem>;
    };
    record = remote.owned?.[dashboard];
    if (!record?.creator) return;
  }
  signal.throwIfAborted();
  const data = record.content.data;
  if (useAuthStore.getState().user !== owner || record.content.index !== dashboard)
    return;
  if (
    data?.widgets?.some(
      (w) =>
        w.id === widget &&
        !w.disabled &&
        w.sourceId === access.source.id &&
        w.widgetId === recipe.source.widget,
    )
  )
    return data;
}
