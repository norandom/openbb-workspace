import { expect, it, vi } from "vitest";
import { apiClient } from "~/api/api";
import { createPersonal } from "~/lib/exploration/personal";
import { type InvestigationRecipe, PERSONAL_WIDGET } from "~/lib/exploration/recipe";
import type { Item } from "~/lib/state/app";
import { useAppStore } from "~/lib/state/app";
import { useAuthStore } from "~/lib/state/auth";
import { getValidItems } from "~/lib/utils/app";

vi.unmock("~/api/api");
vi.mock("~/lib/state/auth", async () => {
  const { create } = await import("zustand");
  const useAuthStore = create(() => ({ user: null }));
  return { useAuthStore, useShallowAuthStore: useAuthStore };
});

const auth = () => ({ uuid: "analyst", token: crypto.randomUUID() }) as any;
const rootId = crypto.randomUUID();
const root = {
  index: rootId,
  isFolder: true,
  isRoot: true,
  children: [],
  data: { name: "root" },
};
const record = (content: Item) => ({ creator: true, is_shared: false, content });
const recipe: InvestigationRecipe = {
  version: 1,
  origin: {
    dashboard: crypto.randomUUID(),
    tab: "Search",
    widget: crypto.randomUUID(),
  },
  source: {
    widget: "economy_fred_series_fred_obb",
    symbol: "RSAFS",
    start: null,
    end: null,
    cutoff: "2025-03-01",
  },
  coverage: {
    digest: "a".repeat(64),
    count: 1,
    start: "2025-03-01",
    end: "2025-03-01",
  },
  chart: { family: "line", columns: ["period", "b".repeat(64)], filters: [] },
};
function storage(id: string, parentId = rootId) {
  return {
    index: id,
    parentId,
    isFolder: false,
    data: {
      type: "custom",
      name: "Personal investigation",
      widgets: [
        {
          id: crypto.randomUUID(),
          name: "Personal investigation",
          type: "table",
          widgetId: PERSONAL_WIDGET,
          storage: { investigation: recipe },
        },
      ],
    },
  } as Item;
}

it("keeps disjoint creates from the same root snapshot reachable through login and every owned sync", async () => {
  const remote: Record<string, ReturnType<typeof record>> = { [rootId]: record(root) };
  const { items, itemsStoredInCloud } = useAppStore.getState();
  const oldUser = useAuthStore.getState().user;
  const adapter = apiClient.defaults.adapter;
  const writes: string[][] = [];
  const dataFor = (path: string) =>
    path === "/pro/login"
      ? { dash_sync: { owned: structuredClone(remote) } }
      : { owned: structuredClone(remote) };
  apiClient.defaults.adapter = async (config) => {
    let data: unknown = dataFor(config.url!);
    if (config.method === "post" && config.url === "/pro/dash/sync") {
      const { items: posted } = JSON.parse(config.data);
      writes.push(Object.keys(posted));
      for (const [id, item] of Object.entries(posted))
        remote[id] = record(item as Item);
      data = { success: true };
    }
    return { config, data, status: 200, statusText: "OK", headers: {} };
  };
  try {
    useAuthStore.setState({ user: auth() });
    useAppStore.setState({
      items: { [rootId]: root },
      itemsStoredInCloud: { [rootId]: root },
    });
    const ids = [crypto.randomUUID(), crypto.randomUUID()];
    await Promise.all(
      ids.map((id) =>
        createPersonal({
          id,
          widgetId: crypto.randomUUID(),
          signal: new AbortController().signal,
          recipe,
        }),
      ),
    );
    expect(writes.map((keys) => keys.length)).toEqual([1, 1]);
    expect(writes.flat().sort()).toEqual([...ids].sort());
    expect(remote[rootId].content.children).toEqual([]);

    const moved = crypto.randomUUID();
    const shared = crypto.randomUUID();
    remote[moved] = record(storage(moved, crypto.randomUUID()));
    remote[shared] = { ...record(storage(shared)), creator: false };
    for (const path of [
      "/pro/login",
      "/pro/dash/sync",
      "/pro/dash/sync/owned",
      "/pro/dash/validate-and-sync",
    ]) {
      useAuthStore.setState({ user: auth() });
      const { data } =
        path === "/pro/login" ? await apiClient.post(path) : await apiClient.get(path);
      const synced = (data.dash_sync ?? data).owned as typeof remote;
      const directories = getValidItems(
        Object.fromEntries(
          Object.entries(synced).map(([id, row]) => [id, row.content]),
        ),
      );
      expect(directories[rootId].children?.sort()).toEqual([...ids].sort());
      expect(ids.every((id) => directories[id]?.data?.widgets?.length === 1)).toBe(
        true,
      );
      expect(directories[moved]).toBeUndefined();
      expect(directories[shared]).toBeUndefined();
    }
  } finally {
    apiClient.defaults.adapter = adapter;
    useAuthStore.setState({ user: oldUser });
    useAppStore.setState({ items, itemsStoredInCloud });
  }
});
