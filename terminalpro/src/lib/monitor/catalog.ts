import { z } from "zod";
import { monitorStorage, roles } from "./saved";
import { MONITOR_TEMPLATE, MONITOR_WIDGET } from "./state";

export const monitorDeclaration = z.strictObject({
  widgetId: z.literal(MONITOR_WIDGET),
  type: z.literal(MONITOR_WIDGET),
  name: z.literal("Market Monitor"),
  category: z.literal("Markets"),
  description: z.literal(
    "Review macro series, equity funds and commodity exposures over one shared window.",
  ),
  disableRetrievalForCopilot: z.literal(true),
  showTitle: z.literal(false),
  gridData: z.strictObject({ w: z.literal(40), h: z.literal(25) }),
  params: z.array(z.never()).max(0),
});

export function hasMonitorIdentity(
  widget?: { widgetId?: unknown; type?: unknown; defaultViz?: unknown } | null,
) {
  return (
    widget?.widgetId === MONITOR_WIDGET ||
    widget?.type === MONITOR_WIDGET ||
    widget?.defaultViz === MONITOR_WIDGET
  );
}

type Tab = {
  id: string;
  layout: { i: string; state?: { storage?: Record<string, unknown> } }[];
};

function initialWindow() {
  const now = new Date();
  const cutoff = now.toISOString();
  const start = new Date(now.getTime() - 89 * 86400000).toISOString().slice(0, 10);
  return { start, end: cutoff.slice(0, 10), cutoff, zone: "UTC" };
}

// Direct Apps imports skip setup. Only the new Macro owner can lack a window.
export function initializeMonitor(template: {
  template?: string;
  name: string;
  tabs: Record<string, Tab>;
}) {
  const entries = Object.entries(template.tabs);
  if (template.template !== MONITOR_TEMPLATE)
    return !entries.some(([, tab]) =>
      tab.layout.some((item) => item.i === MONITOR_WIDGET),
    );
  if (template.name !== "Market Monitor" || entries.length !== roles.length)
    return false;
  return entries.every(([key, tab], index) => {
    const [item] = tab.layout;
    const storage = item?.state?.storage;
    if (
      key !== tab.id ||
      tab.layout.length !== 1 ||
      item.i !== MONITOR_WIDGET ||
      !storage
    )
      return false;
    const raw = storage.monitor;
    if (!raw || typeof raw !== "object") return false;
    const monitor =
      "role" in raw &&
      raw.role === "macro" &&
      "version" in raw &&
      raw.version === 0 &&
      !("window" in raw)
        ? { ...raw, window: initialWindow() }
        : raw;
    const parsed = monitorStorage.safeParse(monitor);
    if (!parsed.success || parsed.data.role !== roles[index]) return false;
    storage.monitor = parsed.data;
    return true;
  });
}
