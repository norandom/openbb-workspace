import {
  Children,
  cloneElement,
  isValidElement,
  type ReactElement,
  type ReactNode,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { useTabContext } from "~/lib/contexts/TabContext";
import { type MonitorSlot, monitorSlot } from "~/lib/monitor/slot";
import { useShallowAppStore } from "~/lib/state/app";
import { useShallowSharedAppStore } from "~/lib/state/sharedApp";
import { FocusContext } from "./focus";
import { navigate } from "./keys";
import { RepairMonitor, SlotContext } from "./Surface";

function useBounds() {
  const ref = useRef<HTMLDivElement>(null);
  const [bounds, setBounds] = useState<{ width: number; height: number }>();
  useLayoutEffect(() => {
    const node = ref.current;
    if (!node) return;
    function measure() {
      const { width, height } = node!.getBoundingClientRect();
      if (width > 0 && height > 0)
        setBounds((last) =>
          last?.width === width && last.height === height ? last : { width, height },
        );
    }
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    document.addEventListener("visibilitychange", measure);
    window.addEventListener("resize", measure);
    measure();
    return () => {
      observer.disconnect();
      document.removeEventListener("visibilitychange", measure);
      window.removeEventListener("resize", measure);
    };
  }, []);
  return { ref, bounds };
}

type Cell = ReactElement<{
  "data-widget-id": string;
  style?: { width: number; height: number };
}>;
function MeasuredSlot({ children, slot }: { children: ReactNode; slot: MonitorSlot }) {
  const { ref, bounds } = useBounds();
  const cells = Children.toArray(children).filter((child): child is Cell =>
    isValidElement(child),
  );
  const nav = cells.find((c) => c.props["data-widget-id"] === slot.navId);
  const current = cells.find(
    (c) => c.props["data-widget-id"] === slot.active.widget_id,
  );
  if (!nav || !current || cells.length !== 2) return <RepairMonitor />;
  return (
    <SlotContext.Provider value={slot}>
      <div className="monitor-grid">
        <div className="monitor-navigation" onKeyDown={navigate}>
          <strong>
            <span>QOpenBB</span> MARKET MONITOR
          </strong>
          {nav}
        </div>
        <div ref={ref} className="monitor-content">
          {bounds && cloneElement(current, { style: bounds })}
        </div>
      </div>
    </SlotContext.Provider>
  );
}

export function useMonitorGrid(saveTab: boolean | undefined, children: ReactNode) {
  const { tabId, currentTab, isShared } = useTabContext();
  const local = useShallowAppStore((s) =>
    saveTab && !isShared ? s.items?.[tabId]?.data : undefined,
  );
  const shared = useShallowSharedAppStore((s) =>
    saveTab && isShared ? s.sharedItems?.[tabId]?.data : undefined,
  );
  const dashboard = isShared ? shared : local;
  const slot = monitorSlot(dashboard, currentTab);
  if (slot === undefined) return null;
  if (!slot) return <RepairMonitor />;
  return (
    <FocusContext.Provider value={dashboard ?? null}>
      <MeasuredSlot
        key={JSON.stringify([tabId, currentTab, slot.active.widget_id])}
        slot={slot}
      >
        {children}
      </MeasuredSlot>
    </FocusContext.Provider>
  );
}
