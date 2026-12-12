import {
  changeSchema,
  type MonitorChange,
  monitorStorage,
  roles,
  type SavedMonitor,
  savedMonitor,
} from "./saved";

export const MONITOR_WIDGET = "qopenbb_market_monitor";
export const MONITOR_TEMPLATE = "market-monitor";

type Widget = { id: string; type: string; widgetId?: string; storage?: object };
export type MonitorCopy<W extends Widget> = {
  id: string;
  template: string;
  access: "edit" | "view" | "denied";
  tabs: readonly { id: string; widgets: readonly W[] }[];
};

type Shell<W extends Widget> = {
  read: (dashboardId: string) => MonitorCopy<W> | undefined;
  updateWidget: (tabId: string, widget: W) => void;
};

const invalid = {
  error: "invalid_copy",
  message:
    "Check access, the tab link and the saved monitor version. Reopen this copy before editing.",
} as const;

function load<W extends Widget>(shell: Shell<W>, id: string) {
  const copy = shell.read(id);
  if (
    !copy ||
    copy.id !== id ||
    !["edit", "view"].includes(copy.access) ||
    copy.template !== MONITOR_TEMPLATE ||
    copy.tabs.length !== 3
  )
    return;
  const widgets = new Map<string, W>();
  const views: SavedMonitor["views"][number][] = [];
  let shared: object | undefined;
  for (const tab of copy.tabs) {
    const [widget] = tab.widgets;
    if (
      tab.widgets.length !== 1 ||
      widget?.widgetId !== MONITOR_WIDGET ||
      widget.type !== MONITOR_WIDGET ||
      !widget.storage ||
      !("monitor" in widget.storage)
    )
      return;
    const parsed = monitorStorage.safeParse(widget.storage.monitor);
    if (!parsed.success) return;
    const { role, view, ...owner } = parsed.data;
    if (role === "macro") shared = owner;
    widgets.set(tab.id, widget);
    views.push({ role, view, tab_id: tab.id, widget_id: widget.id });
  }
  const state = savedMonitor.safeParse({
    ...shared,
    views: roles.map((role) => views.find((t) => t.role === role)),
  });
  if (state.success) return { state: state.data, widgets, access: copy.access };
}

function apply(state: SavedMonitor, id: string, input: MonitorChange) {
  const change = changeSchema.safeParse(input);
  const target = state.views.find((t) => t.tab_id === id);
  if (!target || !change.success) return;
  const { desktopEdit, window, view } = change.data;
  const result = savedMonitor.safeParse({
    ...state,
    version: state.version + 1,
    active_role: target.role,
    window: window ?? state.window,
    views: state.views.map((tab) =>
      tab === target
        ? {
            ...tab,
            view: { ...tab.view, ...view, desktop: desktopEdit ?? tab.view.desktop },
          }
        : tab,
    ),
  });
  return result.success ? result.data : undefined;
}

function persist<W extends Widget>(
  shell: Shell<W>,
  widgets: Map<string, W>,
  next: SavedMonitor,
) {
  const { views, ...shared } = next;
  // Publish the shared revision last, after any local selection change.
  for (const tab of [...views].reverse()) {
    if (tab.role !== "macro" && tab.role !== next.active_role) continue;
    const widget = widgets.get(tab.tab_id)!;
    const monitor = {
      role: tab.role,
      view: tab.view,
      ...(tab.role === "macro" ? shared : {}),
    };
    shell.updateWidget(tab.tab_id, {
      ...widget,
      storage: { ...widget.storage, monitor },
    });
  }
}

type Session = { id: string; base: SavedMonitor; state: SavedMonitor; access: string };

export function monitorSession<W extends Widget>(shell: Shell<W>) {
  let session: Session | undefined;

  function restore(id: string, routeTabId?: string) {
    const previous = session;
    session = undefined;
    const copy = load(shell, id);
    if (!copy) return invalid;
    const linked = copy.state.views.find((t) => t.tab_id === routeTabId);
    if (routeTabId !== undefined && !linked) return invalid;
    const local =
      previous?.id === id &&
      previous.access === "view" &&
      copy.access === "view" &&
      JSON.stringify(previous.base) === JSON.stringify(copy.state)
        ? previous.state
        : copy.state;
    const state = { ...local, active_role: linked?.role ?? local.active_role };
    session = { id, base: copy.state, state, access: copy.access };
    return structuredClone(state);
  }

  function commit(tabId: string, change: MonitorChange, expectedVersion: number) {
    if (!session) return invalid;
    const { id, base, state, access } = session;
    const copy = load(shell, id);
    if (!copy) {
      session = undefined;
      return invalid;
    }
    if (access !== copy.access || JSON.stringify(base) !== JSON.stringify(copy.state)) {
      session = { id, base: copy.state, state: copy.state, access: copy.access };
      return { error: "conflict", current: structuredClone(copy.state) } as const;
    }
    if (expectedVersion !== state.version)
      return { error: "conflict", current: structuredClone(state) } as const;
    const next = apply(state, tabId, change);
    if (!next) return { error: "invalid_change" } as const;
    if (access === "edit") persist(shell, copy.widgets, structuredClone(next));
    session = { id, base: access === "edit" ? next : base, state: next, access };
    return structuredClone(next);
  }
  return { restore, commit };
}
