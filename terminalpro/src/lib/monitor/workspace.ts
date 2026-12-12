import type { TabData, Widget } from "~/lib/state/app";
import { monitorSlot } from "./slot";
import { MONITOR_TEMPLATE, monitorSession } from "./state";

export function monitorRoute(data: TabData | undefined, params: URLSearchParams) {
  const tabs = params.getAll("tab");
  const slot = monitorSlot(data, tabs[0]);
  return slot && tabs.length > 1 ? null : slot;
}

type Session = ReturnType<typeof monitorSession<Widget>>;
// Shared tabs remount the grid at every navigation. Only the same authorized
// dashboard object can reuse the reader's changes, which never enter storage.
const readers = new WeakMap<TabData, Session>();

export function workspaceSession(
  outer: string,
  shared: boolean,
  read: (id: string) => TabData | undefined,
  update: (id: string, widget: Widget) => void,
) {
  const data = shared && read(outer);
  const previous = data && readers.get(data);
  if (previous) return previous;

  const session = monitorSession<Widget>({
    read(id) {
      if (id !== outer) return;
      const copy = read(id);
      const slot = monitorSlot(copy);
      if (!slot || (shared && copy !== data)) return;
      return {
        id,
        template: MONITOR_TEMPLATE,
        access: shared ? "view" : "edit",
        tabs: slot.state.views.map(({ tab_id, widget_id }) => ({
          id: tab_id,
          widgets: (copy?.widgets ?? []).filter((w) => w.id === widget_id),
        })),
      };
    },
    updateWidget(_inner, widget) {
      if (!shared) update(outer, widget);
    },
  });
  if (data) readers.set(data, session);
  return session;
}
