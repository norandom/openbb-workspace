import isEqual from "lodash.isequal";
import { getOwnedDashboards, postDashboards } from "~/api/dashboard.api";
import type { WidgetT } from "~/components/types";
import { type Item, useAppStore } from "~/lib/state/app";
import { useAuthStore } from "~/lib/state/auth";
import type { SharedItem } from "~/lib/state/sharedApp";
import { getGridData } from "~/lib/utils/app";
import { PERSONAL_WIDGET } from "./recipe";
import { readPersonalRecipe, type PersonalRecipe } from "./personalRecipe";

async function owned() {
  const result = (await getOwnedDashboards()) as unknown as {
    owned?: Record<string, SharedItem>;
  };
  if (!result?.owned)
    throw new Error("Could not verify access to personal dashboards.");
  return result.owned;
}

export function sessionCheck(signal: AbortSignal) {
  const user = useAuthStore.getState().user;
  return () => {
    signal.throwIfAborted();
    if (!user?.token || useAuthStore.getState().user !== user)
      throw new Error("The opening session has changed.");
  };
}

function ownedRecipe(items: Record<string, SharedItem>, id: string) {
  const record = items[id];
  const content = record?.content;
  const widgets = content?.data?.widgets;
  if (
    record?.creator !== true ||
    record.is_shared !== false ||
    content?.index !== id ||
    content.data?.type !== "custom" ||
    widgets?.length !== 1 ||
    widgets[0].widgetId !== PERSONAL_WIDGET
  )
    throw new Error("This personal investigation is unavailable.");
  return readPersonalRecipe(widgets[0].storage?.investigation);
}

export async function loadPersonal(id: string, signal: AbortSignal) {
  const check = sessionCheck(signal);
  check();
  const items = await owned();
  check();
  return ownedRecipe(items, id);
}

export function newPersonal(
  recipe: PersonalRecipe,
  parentId: string,
  id: string,
  widgetId: string,
): Item {
  const widget: WidgetT = {
    id: widgetId,
    widgetId: PERSONAL_WIDGET,
    name: "Personal investigation",
    type: "table",
    innerTab: "",
    params: [],
    disableRetrievalForCopilot: true,
    storage: { investigation: readPersonalRecipe(recipe) },
  };
  return {
    index: id,
    isFolder: false,
    parentId,
    data: {
      name: "Personal investigation",
      type: "custom",
      currentTab: "",
      groups: [],
      widgets: [widget],
      gridLayout: { "": [{ ...getGridData(), i: widgetId }] },
    },
  };
}

function verifyRoot(items: Record<string, SharedItem>) {
  const record = Object.entries(items).find(
    ([id, i]) => i.creator === true && i.content?.index === id && i.content?.isRoot,
  )?.[1];
  const root = record?.content;
  if (
    !root?.isFolder ||
    !root.index ||
    !Array.isArray(root.children) ||
    !useAppStore.getState().items?.[root.index]?.isRoot
  )
    throw new Error("The personal dashboard folder is unavailable.");
  return { ...root, index: root.index, children: root.children };
}

type CreateRequest = {
  recipe: PersonalRecipe;
  id: string;
  widgetId: string;
  signal: AbortSignal;
};
export async function createPersonal({ recipe, id, widgetId, signal }: CreateRequest) {
  const check = sessionCheck(signal);
  check();
  const items = await owned();
  check();
  const root = verifyRoot(items);
  const item = newPersonal(recipe, root.index, id, widgetId);
  // A retry can recover a committed save whose acknowledgement was lost.
  if (items[id] && !isEqual(ownedRecipe(items, id), recipe))
    throw new Error("A different investigation already uses this identifier.");
  if (!items[id]) {
    const result = await postDashboards({ [id]: item });
    check();
    if (result?.success !== true)
      throw new Error("Workspace could not save the investigation.");
  }
  const receipt = await owned();
  check();
  if (
    receipt[id]?.content.parentId !== root.index ||
    !isEqual(ownedRecipe(receipt, id), recipe)
  )
    throw new Error("Workspace could not confirm the personal copy. Try again.");
  const app = useAppStore.getState();
  if (!app.items[id]) app.addTab(item, true);
  const saved = useAppStore.getState().items[id];
  if (!saved) throw new Error("Reopen Workspace to load the saved investigation.");
  app.updateItemsStoredInCloud({
    ...app.itemsStoredInCloud,
    [id]: saved,
    [root.index]: {
      ...(app.itemsStoredInCloud?.[root.index] ?? root),
      children: [
        ...new Set([
          ...(app.itemsStoredInCloud?.[root.index]?.children ?? root.children),
          id,
        ]),
      ],
    },
  });
  return id;
}
