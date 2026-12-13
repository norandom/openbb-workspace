import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { Layout } from "react-grid-layout";
import { useShallowAppStore, type Widget } from "~/lib/state/app";
import { useShallowSharedAppStore } from "~/lib/state/sharedApp";

export type TabProviderProps = {
  currentTab: string;
  tabId: string;
  layouts: Layout[];
  isShared?: boolean;
  controlled?: boolean;
  recordVisit?: boolean;
  setLayouts?: (layouts: Layout[]) => void;
  children: ReactNode;
};

type TabContextType = Omit<TabProviderProps, "children"> & {
  getWidget: (widgetId: string) => Widget | null;
};

export const TabContext = createContext<TabContextType | null>(null);

export function useTabContext() {
  const context = useContext(TabContext);
  if (!context) {
    throw new Error("useTabContext must be used within a TabProvider");
  }
  return context;
}

export function TabProvider(props: TabProviderProps) {
  const { children, currentTab, tabId, layouts, isShared } = props;
  const [internalLayouts, setInternalLayouts] = useState(layouts);

  const getSharedWidgetById = useShallowSharedAppStore((state) => state.getWidgetById);
  const { getWidgetById, updateTabData } = useShallowAppStore((state) => ({
    getWidgetById: state.getWidgetById,
    updateTabData: state.updateTabData,
  }));

  const setLayoutsCb = useCallback(
    (layouts: Layout[]) => {
      if (props.setLayouts) {
        props.setLayouts(layouts);

        console.log("setLayoutsCb called");
      }
      setInternalLayouts(layouts);
    },
    [props.setLayouts],
  );

  const getWidget = useCallback(
    (widgetId: string) => {
      if (!isShared) {
        return getWidgetById(widgetId);
      }
      return getSharedWidgetById(widgetId);
    },
    [isShared, getWidgetById, getSharedWidgetById, tabId],
  );

  const visited = useRef<string>();
  useEffect(() => {
    // Clearing a personal replay on its origin ends the investigation within the same visit.
    if (!tabId || visited.current === tabId) return;
    visited.current = tabId;
    if (props.recordVisit !== false) updateTabData(tabId, { lastUpdated: Date.now() });
  }, [tabId, props.recordVisit, updateTabData]);

  // Dashboard routes own their grid. Reusing the last tab's widget IDs makes
  // the responsive grid synthesize 1x1 cells for every new child.
  const activeLayouts = props.controlled ? layouts : internalLayouts;
  const propsMemo = useMemo(
    () => ({
      currentTab,
      tabId,
      layouts: activeLayouts,
      isShared,
      setLayouts: setLayoutsCb,
      getWidget,
    }),
    [currentTab, tabId, activeLayouts, isShared, setLayoutsCb, getWidget],
  );

  const childrenMemo = useMemo(() => children, [children]);

  return <TabContext.Provider value={propsMemo}>{childrenMemo}</TabContext.Provider>;
}
