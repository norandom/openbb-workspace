import type { SharedItem } from "~/lib/state/sharedApp";
import { PERSONAL_WIDGET } from "./recipe";

type Owned = Record<string, SharedItem>;
const loginPaths = new Set([
  "/pro/login",
  "/pro/google-auth",
  "/pro/snowflake-auth",
  "/pro/microsoft-auth",
  "/pro/okta-auth",
]);
const dashboardReads = new Set([
  "/pro/dash/sync",
  "/pro/dash/sync/owned",
  "/pro/dash/validate-and-sync",
]);

function personalChildren(items: Owned, rootId: string) {
  const linked = new Set(
    Object.values(items).flatMap(({ content }) =>
      content?.isFolder && Array.isArray(content.children) ? content.children : [],
    ),
  );
  return Object.entries(items).flatMap(([id, record]) => {
    const child = record.content;
    const widgets = child?.data?.widgets;
    return record.creator === true &&
      record.is_shared === false &&
      child?.index === id &&
      child.isFolder === false &&
      child.parentId === rootId &&
      child.data?.type === "custom" &&
      widgets?.length === 1 &&
      widgets[0].widgetId === PERSONAL_WIDGET &&
      widgets[0].type === "table" &&
      Number.isInteger(widgets[0].storage?.investigation?.version) &&
      !linked.has(id)
      ? [id]
      : [];
  });
}

// Each personal dashboard has its own server record and parentId. Derive missing
// folder links on the owned read so independent creates never replace a folder.
export function personalFolderLinks(items: Owned | undefined) {
  if (!items) return;
  const root = Object.entries(items).find(
    ([id, record]) =>
      record.creator === true &&
      record.content?.index === id &&
      record.content.isRoot === true &&
      record.content.isFolder === true,
  );
  if (!root || !Array.isArray(root[1].content.children)) return;
  const [id, record] = root;
  const missing = personalChildren(items, id);
  if (missing.length)
    record.content = {
      ...record.content,
      children: [...record.content.children!, ...missing],
    };
}

type SyncData = { owned?: Owned; dash_sync?: { owned?: Owned } };
export function restorePersonalFolders(
  path: string | undefined,
  data: SyncData | null | undefined,
) {
  if (!data || !path) return;
  if (loginPaths.has(path)) personalFolderLinks(data.dash_sync?.owned);
  else if (dashboardReads.has(path)) personalFolderLinks(data.owned);
}
