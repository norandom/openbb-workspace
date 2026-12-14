import { useCallback, useEffect, useMemo } from "react";
import { useSearchParams } from "react-router-dom";
import { v4 as uuidv4 } from "uuid";
import { useTabHighlight } from "~/components/AI/contexts/TabHighlightContext";
import { useWidgetContext } from "~/components/Widget.context";
import { useStateReducer } from "~/hooks/useStateReducer";
import { type InnerTab, useShallowAppStore } from "~/lib/state/app";
import { useShallowThemeStore } from "~/lib/state/theme";
import {
  beautifySlug,
  cn,
  dispatchSaveState,
  isInputFocused,
  slugify,
} from "~/lib/utils";
import {
  NotificationId,
  showNotification,
  showNotificationWithRememberMe,
} from "~/lib/utils/toast";
import { type NavigationBarState, NavigationTabsDialog } from "./NavigationTabsDialog";
import Icon from "../../Icon";
import Tooltip from "../../Tooltip";

const countWidgetsPerTab = (widgets: any[]) => {
  const count = {};
  for (const widget of widgets) {
    if (widget.widgetId !== "navigation_bar") {
      const tabId = widget.innerTab;
      if (!count[tabId]) {
        count[tabId] = 0;
      }
      count[tabId]++;
    }
  }
  return count;
};

type TabT = InnerTab & { new?: boolean };
type UpdatedTabs = Record<"deleted" | "newTabs", TabT[]> & { newIds: string[] };

export default function NavigationBar() {
  const { widget, widgetRef, activeDashboardId, updateWidget, isShared } =
    useWidgetContext();
  const [searchParams, setSearchParams] = useSearchParams();

  const { lastInnerTab, widgetCount, ...appStore } = useShallowAppStore((state) => ({
    lastInnerTab: state.getLastInnerTab(activeDashboardId),
    widgetCount: countWidgetsPerTab(
      state.getTabById(activeDashboardId)?.data?.widgets || [],
    ),
    removeWidget: state.removeWidget,
    addWidget: state.addWidget,
    updateInnerTabs: state.updateInnerTabs,
  }));

  const showWidgetControlsEllipsis = useShallowThemeStore(
    (state) => state.showWidgetControlsEllipsis,
  );

  // Get highlighted tab ID from context for cross-tab widget highlighting
  const { hoveredWidgetTabId } = useTabHighlight();

  const currentTab = useMemo(
    () => searchParams.get("tab") || lastInnerTab,
    [lastInnerTab, searchParams.get("tab")],
  );

  const [state, dispatch] = useStateReducer<NavigationBarState>({
    isChanged: false,
    tabsInStorage: {},
    open: false,
    inputValues: {},
    errorValues: {},
  });

  const handleClose = useCallback(
    (e: any) => {
      const isLastTab = typeof e === "boolean" && e;
      const widget = widgetRef.current;
      if (!widget?.id) return;
      if (!activeDashboardId) return;
      const toastProps = {
        message: `Delete ${widget?.name}?`,
        description: `If you wish to proceed, all the widgets that are within the current tab - in this case '${beautifySlug(currentTab)}' - will remain. However, all the widgets on the other tabs (along with their grouping) will be lost. Do you wish to continue?`,
        toastType: "warning",
        cancel: { label: "Cancel", onClick: () => {} },
        action: {
          label: "Delete",
          onClick: () => {
            appStore.removeWidget(activeDashboardId, widget?.id);
            setSearchParams({});
            dispatch({ isChanged: false });
          },
        },
      } as const;

      if (isLastTab) {
        Object.assign(toastProps, {
          message: "Are you sure you want to delete this tab?",
          description: `This is the last tab remaining, so deleting it will remove the entire navigation bar widget. All the widgets that are within the current tab - in this case '${beautifySlug(currentTab)}' - will remain on the dashboard. Do you wish to continue?`,
        });
      }

      showNotification(toastProps);
    },
    [widgetRef, activeDashboardId, currentTab],
  );

  useEffect(() => {
    if (!state.open) {
      const tabs = Object.fromEntries(
        widget?.storage?.tabs?.map((tab: any) => [uuidv4(), tab]) || [],
      );
      const tabsInStorage = Object.fromEntries(
        Object.entries(tabs).filter(
          ([_, tab]) => tab.name !== "" && tab.name !== undefined,
        ),
      );

      dispatch({
        tabsInStorage,
        inputValues: Object.fromEntries(
          Object.entries(tabsInStorage).map(([id, tab]) => [id, tab.name || ""]),
        ),
      });
    }
  }, [state.open]);

  const handleSave = useCallback(() => {
    const innerTabs = {} as { [tabId: string]: InnerTab & { new?: boolean } };
    const updatedTabs = { deleted: [], newTabs: [], newIds: [] } as UpdatedTabs;

    for (let tab of Object.values(state.tabsInStorage)) {
      if (tab.name === "" || tab.name === undefined) continue;

      if (tab.new) {
        tab = { id: slugify(tab.name), name: tab.name, new: true };
      } else if (tab.newId) {
        updatedTabs.newIds.push(tab.id);
      }

      innerTabs[tab.id] = tab as InnerTab;
      updatedTabs.newTabs.push({ id: tab.id, name: tab.name });
    }

    for (const tab of widget?.storage?.tabs || []) {
      if (!innerTabs?.[tab.id]) {
        updatedTabs.deleted.push(tab);
      }
    }

    if (Object.values(updatedTabs).every((tab) => tab.length === 0)) {
      dispatch({ isChanged: false, open: false });
      return;
    }

    const newCurrentTabId = innerTabs[currentTab]?.newId;
    const newTabs = updatedTabs.newTabs.map((tab) => ({
      id: innerTabs[tab.id]?.newId || tab.id,
      name: tab.name,
    }));

    updateWidget((prev) => ({
      ...prev,
      storage: { ...prev.storage, tabs: newTabs },
    }));

    if (newCurrentTabId) dispatchSaveState();

    queueMicrotask(() => appStore.updateInnerTabs(activeDashboardId, innerTabs));

    if (updatedTabs.newIds.length > 0 || updatedTabs.deleted.length > 0) {
      setTimeout(() => {
        if (updatedTabs.deleted.length === 0) return;

        const deletedTabNames = updatedTabs.deleted.map((tab) => tab.name).join(", ");
        showNotificationWithRememberMe({
          id: NotificationId.NavTabsDeleted,
          message: "Deleted tabs",
          description: `The tabs ${deletedTabNames} were successfully deleted along with the widgets within.`,
          toastType: "success",
        });
      }, 100);
    }

    dispatch({ isChanged: false, open: false });
  }, [
    state.tabsInStorage,
    widget?.storage?.tabs,
    widgetRef,
    activeDashboardId,
    currentTab,
    setSearchParams,
    updateWidget,
  ]);

  useEffect(() => {
    const handleKeyPress = (event: KeyboardEvent) => {
      if (isInputFocused(event.target)) return;

      if (
        (event.ctrlKey || event.metaKey) &&
        !event.shiftKey &&
        (event.key === "ArrowRight" || event.key === "ArrowLeft")
      ) {
        const tabs = (widget?.storage?.tabs || []) as { id: string; name: string }[];

        const currentIndex = tabs.findIndex((tab) => tab.id === currentTab);

        const index =
          event.key === "ArrowRight"
            ? currentIndex + 1
            : currentIndex - 1 + tabs.length;

        const nextIndex = index % tabs.length;

        const nextTab = tabs[nextIndex];
        if (nextTab) {
          setSearchParams({ tab: nextTab.id });
        }
      }
    };

    document.addEventListener("keydown", handleKeyPress, { passive: true });
    return () => {
      document.removeEventListener("keydown", handleKeyPress);
    };
  }, [widget?.storage?.tabs, searchParams, setSearchParams]);

  return (
    <>
      <NavigationTabsDialog
        state={state}
        dispatch={dispatch}
        widgetCount={widgetCount}
        handleClose={handleClose}
        handleSave={handleSave}
      />
      <div className="group/widget flex overflow-auto h-full relative bg-general-bg-primary shadow-xs rounded gap-3 text-sm p-2.5">
        {widget?.storage?.tabs.map((tab) => {
          const isCurrentTab = currentTab === tab.id;
          const isHighlighted = hoveredWidgetTabId === tab.id;

          return (
            <button
              onClick={() => {
                setSearchParams({ tab: tab.id });
              }}
              aria-current={isCurrentTab ? "page" : undefined}
              key={tab.id}
              className={cn(
                "workspace-dashboard-tab whitespace-nowrap p-1.5 text-sm rounded transition-colors duration-200",
                {
                  "outline-2 outline-brand-main": isHighlighted && !isCurrentTab,
                },
              )}
            >
              {tab.name}
            </button>
          );
        })}
        <div
          className={cn(
            "right-2 items-center flex gap-2.5 text-light-500 z-20 ml-auto",
            {
              "opacity-0 transition-opacity group-hover/widget:opacity-100":
                showWidgetControlsEllipsis,
            },
          )}
        >
          <button
            aria-label="Manage tabs"
            className={cn("obb-small-navbar-btn", {
              "opacity-40 cursor-not-allowed": isShared,
            })}
            disabled={isShared}
            onClick={() => {
              if (!isShared) {
                dispatch({ open: true });
              }
            }}
          >
            <Icon id="edit-05" />
          </button>
          <Tooltip
            message={
              isShared
                ? "You can't remove this widget"
                : "This widget will be removed from the dashboard"
            }
          >
            <button
              aria-label="Remove navigation bar"
              disabled={isShared}
              onClick={handleClose}
              className={cn("obb-small-navbar-btn", {
                "opacity-40 cursor-not-allowed": isShared,
              })}
            >
              <Icon id="cross-icon" className="" />
            </button>
          </Tooltip>
        </div>
      </div>
    </>
  );
}
