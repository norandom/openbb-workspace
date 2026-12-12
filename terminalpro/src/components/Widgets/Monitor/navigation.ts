import { useLayoutEffect, useMemo, useState } from "react";
import { useTabContext } from "~/lib/contexts/TabContext";
import type { MonitorChange } from "~/lib/monitor/saved";
import type { MonitorSlot } from "~/lib/monitor/slot";
import { workspaceSession } from "~/lib/monitor/workspace";
import { useAppStore } from "~/lib/state/app";
import { useSharedAppStore } from "~/lib/state/sharedApp";

function connect(id: string, shared: boolean, tab: string) {
  const local = () => useAppStore.getState();
  const read = (key: string) => {
    const reader = useSharedAppStore.getState().sharedItems?.[key];
    if (shared) return reader?.data;
    if (!reader) return local().items?.[key]?.data;
  };
  const session = workspaceSession(id, shared, read, (outer, widget) =>
    local().updateWidget(outer, widget),
  );
  const saved = session.restore(id);
  if ("error" in saved) return;
  const active = saved.views.find((v) => v.tab_id === tab);
  if (!active) return;
  let state = saved;
  function commit(change: MonitorChange) {
    const next = session.commit(tab, change, state.version);
    if ("error" in next) {
      if ("current" in next && next.current) state = next.current;
      return next.error;
    }
    state = next;
  }
  return {
    get current() {
      return state;
    },
    commit,
    activate() {
      if (state.active_role !== active.role) return commit({});
    },
  };
}

export function useNavigation(base: MonitorSlot) {
  const { tabId, currentTab, isShared } = useTabContext();
  const session = useMemo(
    () => connect(tabId, !!isShared, currentTab),
    [tabId, isShared, currentTab, base],
  );
  const [, refresh] = useState(0);
  const [error, setError] = useState<string>();
  function publish(reason?: string) {
    setError(reason);
    refresh((i) => i + 1);
  }
  useLayoutEffect(() => {
    if (!session) return;
    if (session.current.active_role !== base.active.role) publish(session.activate());
    if (
      !isShared &&
      useAppStore.getState().items?.[tabId]?.data?.currentTab !== currentTab
    )
      useAppStore.getState().updateTabData(tabId, { currentTab });
  }, [session, base.active.role, tabId, currentTab, isShared]);
  if (!session || error === "invalid_copy") return;
  const state = session.current;
  const active = state.views.find((v) => v.tab_id === currentTab);
  if (!active || active.widget_id !== base.active.widget_id) return;
  const change = (input: MonitorChange) => publish(session.commit(input));
  const select = (selected: string) =>
    change({ view: { selected, last_focus: selected } });
  return { copy: tabId, slot: { ...base, state, active }, change, select, error };
}
