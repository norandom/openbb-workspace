import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { useAppStore } from "~/lib/state/app";
import { PERSONAL_WIDGET } from "~/lib/exploration/recipe";
import DevelopmentRoot from "../../src/routes/DevelopmentRoot";

const state = vi.hoisted(() => ({ restore: vi.fn(), updateOnboarding: vi.fn() }));
vi.mock("~/lib/state/auth", () => ({ useAuthStore: { getState: () => state } }));
vi.mock("../../src/routes/login", () => ({ loginSuccess: state.restore }));
vi.mock("../../src/components/RootLayout", () => ({ default: () => <div>Workspace</div> }));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

it("loads local state without any browser credentials or login request", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ uuid: "owner" })));
  render(<DevelopmentRoot />);
  expect(await screen.findByText("Workspace")).toBeTruthy();
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(fetch).toHaveBeenCalledWith("/api/pro/development", expect.objectContaining({
    credentials: "omit", mode: "same-origin", method: "POST",
  }));
  expect(state.restore).toHaveBeenCalledWith(expect.objectContaining({ access_token: "development" }));
});

it("offers retry instead of a login form if the owner context is unavailable", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(null, { status: 403 })));
  render(<DevelopmentRoot />);
  expect(await screen.findByRole("button", { name: /retry/i })).toBeTruthy();
  expect(document.querySelector("input")).toBeNull();
  expect(state.restore).not.toHaveBeenCalled();
});

it("restores both versions of unlinked private copies into the development sidebar and route store", async () => {
  const root = crypto.randomUUID();
  const ids = [crypto.randomUUID(), crypto.randomUUID()];
  const excluded = crypto.randomUUID();
  const personal = (id: string, version: number) => ({
    creator: true,
    is_shared: false,
    content: {
      index: id,
      parentId: root,
      isFolder: false,
      data: {
        name: "Personal investigation",
        type: "custom",
        widgets: [
          {
            id: crypto.randomUUID(),
            widgetId: PERSONAL_WIDGET,
            type: "table",
            storage: { investigation: { version } },
          },
        ],
      },
    },
  });
  const owned = {
    [root]: {
      creator: true,
      is_shared: false,
      content: {
        index: root,
        isRoot: true,
        isFolder: true,
        children: [],
        data: { name: "root" },
      },
    },
    [ids[0]]: personal(ids[0], 1),
    [ids[1]]: personal(ids[1], 2),
    [excluded]: { ...personal(excluded, 2), is_shared: true },
  };
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue(Response.json({ dash_sync: { owned } })),
  );
  state.restore.mockImplementationOnce((context) =>
    useAppStore.getState().updateRemoteItems(context.dash_sync.owned),
  );
  const previous = useAppStore.getState();
  try {
    render(<DevelopmentRoot />);
    await screen.findByText("Workspace");
    const { items, sideBarItems } = useAppStore.getState();
    expect(sideBarItems[root].children).toEqual(ids);
    ids.forEach((id, i) =>
      expect(items?.[id]?.data?.widgets?.[0]?.storage?.investigation?.version).toBe(
        i + 1,
      ),
    );
    expect(items?.[excluded]).toBeUndefined();
    expect(fetch).toHaveBeenCalledTimes(1);
  } finally {
    useAppStore.setState(previous);
  }
});
