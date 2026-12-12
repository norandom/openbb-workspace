import { createContext, useContext } from "react";
import type { MonitorSlot } from "~/lib/monitor/slot";

export const SlotContext = createContext<MonitorSlot | null>(null);

export function RepairMonitor() {
  return (
    <div role="alert">
      Reopen Market Monitor from Apps to repair the tab and widget mapping.
    </div>
  );
}

export function Surface({ instanceId }: { instanceId: string }) {
  const slot = useContext(SlotContext);
  if (!slot || slot.active.widget_id !== instanceId) return <RepairMonitor />;
  const {
    active,
    state: { window },
  } = slot;
  return (
    <section
      className="monitor-surface"
      aria-label={active.role}
      data-role={active.role}
    >
      <header>
        {active.view.selected} · {window.start} – {window.end} · {window.zone}
      </header>
    </section>
  );
}
