import { z } from "zod";
import { hasMonitorIdentity } from "./catalog";
import { monitorStorage, roles, type SavedMonitor, savedMonitor } from "./saved";
import { MONITOR_TEMPLATE, MONITOR_WIDGET } from "./state";

const id = z.string().min(1);
const navigation = z.object({
  id,
  widgetId: z.literal("navigation_bar"),
  storage: z.object({ tabs: z.array(z.object({ id, name: id })).length(3) }),
});
const instance = z.object({
  id,
  innerTab: id,
  sourceId: id,
  widgetId: z.literal(MONITOR_WIDGET),
  type: z.literal(MONITOR_WIDGET),
  endpoint: z.undefined().optional(),
  fileEndpoint: z.undefined().optional(),
  wsEndpoint: z.undefined().optional(),
  disabled: z.literal(false).optional(),
  storage: z.object({ monitor: monitorStorage }),
});
const dashboard = z.object({
  template: z.literal(MONITOR_TEMPLATE).optional(),
  templateId: id,
  widgets: z.array(z.union([navigation, instance])).length(4),
  gridLayout: z.record(id, z.array(z.object({ i: id })).length(2)),
});

export type MonitorSlot = {
  navId: string;
  active: SavedMonitor["views"][number];
  state: SavedMonitor;
};

export function monitorSlot(
  raw: unknown,
  currentTab?: string,
): MonitorSlot | null | undefined {
  if (!raw || typeof raw !== "object") return;
  const data = raw as { template?: unknown; widgets?: unknown };
  if (
    data.template !== MONITOR_TEMPLATE &&
    !(Array.isArray(data.widgets) && data.widgets.some(hasMonitorIdentity))
  )
    return;

  const parsed = dashboard.safeParse(raw);
  if (!parsed.success) return null;
  const { widgets, gridLayout, templateId } = parsed.data;
  const nav = widgets.find((w) => w.widgetId === "navigation_bar");
  const monitors = widgets.filter((w) => w.widgetId === MONITOR_WIDGET);
  if (
    !nav ||
    monitors.length !== 3 ||
    Object.keys(gridLayout).length !== 3 ||
    new Set(widgets.map((w) => w.id)).size !== 4
  )
    return null;
  const views: SavedMonitor["views"][number][] = [];
  let shared: object | undefined;
  for (const [index, tab] of nav.storage.tabs.entries()) {
    const widget = monitors.find((w) => w.innerTab === tab.id);
    const layout = gridLayout[tab.id];
    if (
      !widget ||
      templateId !== `custom-${widget.sourceId}-${MONITOR_TEMPLATE}` ||
      !layout?.some((cell) => cell.i === nav.id) ||
      !layout.some((cell) => cell.i === widget.id)
    )
      return null;
    const { role, view, ...owner } = widget.storage.monitor;
    if (role !== roles[index]) return null;
    if (role === "macro") shared = owner;
    views.push({ tab_id: tab.id, widget_id: widget.id, role, view });
  }
  const result = savedMonitor.safeParse({ ...shared, views });
  if (!result.success) return null;
  const active = result.data.views.find((view) =>
    currentTab === undefined
      ? view.role === result.data.active_role
      : view.tab_id === currentTab,
  );
  return active
    ? { navId: nav.id, active, state: { ...result.data, active_role: active.role } }
    : null;
}
