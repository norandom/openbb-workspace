import { Reorder } from "framer-motion";
import { useRef } from "react";
import { v4 as uuidv4 } from "uuid";
import { Button } from "~/components/ds/atoms/Button";
import { Input } from "~/components/ds/atoms/Input";
import { BaseDialog } from "~/components/ds/dialogs/BaseDialog";
import { DialogFooter, DialogTitle } from "~/components/ds/dialogs/Dialog";
import type { StateDispatch } from "~/hooks/useStateReducer";
import type { InnerTab } from "~/lib/state/app";
import { cn, slugify } from "~/lib/utils";
import {
  NotificationId,
  showNotification,
  showNotificationWithRememberMe,
} from "~/lib/utils/toast";
import Icon from "../../Icon";
import Tooltip from "../../Tooltip";

export type NavigationBarState = {
  isChanged: boolean;
  tabsInStorage: { [tabId: string]: InnerTab & { new?: boolean } };
  open: boolean;
  inputValues: Record<string, string>;
  errorValues: Record<string, boolean>;
};

export function NavigationTabsDialog({
  state,
  dispatch,
  widgetCount,
  handleSave,
  handleClose,
}: {
  state: NavigationBarState;
  dispatch: StateDispatch<NavigationBarState>;
  widgetCount: Record<string, number>;
  handleSave: () => void;
  handleClose: (isLastTab: boolean) => void;
}) {
  const inputRef = useRef<Record<string, HTMLInputElement | null>>({});
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  return (
    <BaseDialog
      onPointerDownOutside={(e) => {
        e.preventDefault();
      }}
      open={state.open}
      onClose={() => dispatch({ open: false })}
    >
      <DialogTitle>Manage Tabs</DialogTitle>
      <Reorder.Group
        ref={scrollContainerRef}
        axis="y"
        values={Object.keys(state.tabsInStorage)}
        onReorder={(newOrder) => {
          dispatch({
            tabsInStorage: (prev) => {
              const newTabs = Object.fromEntries(newOrder.map((id) => [id, prev[id]]));
              return newTabs;
            },
            isChanged: true,
          });
        }}
        className="flex flex-col gap-2 items-start max-h-[300px] overflow-y-auto pr-4 py-2"
      >
        {Object.keys(state.tabsInStorage).map((tabUuid) => {
          const tab = state.tabsInStorage[tabUuid];
          return (
            <Reorder.Item
              value={tabUuid}
              key={tabUuid}
              layout="position"
              className="flex gap-2 items-center w-full"
            >
              <Tooltip message="Drag to reorder">
                <button tabIndex={-1} className="obb-small-navbar-btn">
                  <Icon id="drag-handle" />
                </button>
              </Tooltip>
              <div className="flex-1">
                <Input
                  ref={(el) => (inputRef.current[tabUuid] = el)}
                  onChange={(value) => {
                    const valueId = slugify(value as string);
                    const updateState = { isChanged: true } as typeof state;

                    if (
                      Object.entries(state.tabsInStorage).find(([key, t]) => {
                        if (key === tabUuid) return false;
                        if (t.newId && t.newId !== valueId) return false;
                        if (!t.newId && t.id !== valueId) return false;

                        return [t.id, t.name, t.newId].some((t) => t === valueId);
                      })
                    ) {
                      showNotification({
                        message: "Duplicate tab name",
                        description: "Please choose a unique tab name.",
                        toastType: "error",
                      });
                      updateState.isChanged = false;
                    }
                    dispatch((prev) => ({
                      ...prev,
                      ...updateState,
                      inputValues: {
                        ...prev.inputValues,
                        [tabUuid]: value as string,
                      },
                      errorValues: {
                        ...prev.errorValues,
                        [tabUuid]: !updateState.isChanged,
                      },
                    }));

                    if (inputRef.current[tabUuid]) {
                      inputRef.current[tabUuid].value = value as string;
                    }
                  }}
                  onBlur={() => {
                    dispatch((prev) => {
                      const newTabs = { ...prev.tabsInStorage };

                      const newId = slugify(prev.inputValues[tabUuid]);

                      newTabs[tabUuid] = {
                        ...newTabs[tabUuid],
                        name: prev.inputValues[tabUuid],
                        newId: newId !== tab.id ? newId : undefined,
                      };

                      return { ...prev, tabsInStorage: newTabs };
                    });
                  }}
                  placeholder="Enter tab name"
                  type="text"
                  defaultValue={state.inputValues[tabUuid]}
                  className={cn("h-8 [&_input]:h-full", {
                    "error-border": state.errorValues[tabUuid],
                  })}
                />
              </div>
              <Tooltip
                message={`Delete ${tab.name} tab - contains ${widgetCount[tab.id] || 0} widget${
                  widgetCount[tab.id] === 1 ? "" : "s"
                }`}
              >
                <Button
                  onClick={() => {
                    const isLastTab = Object.keys(state.tabsInStorage).length === 1;

                    const toastProps = {
                      cancel: { label: "Cancel", onClick: () => {} },
                      action: {
                        label: "Delete",
                        onClick: () => {
                          dispatch((prev) => {
                            const tabsInStorage = { ...prev.tabsInStorage };
                            delete tabsInStorage[tabUuid];
                            delete prev.inputValues[tabUuid];
                            return { ...prev, tabsInStorage, isChanged: true };
                          });
                        },
                      },
                    };
                    if (widgetCount[tab.id] > 0) {
                      if (isLastTab) return handleClose(true);
                      showNotificationWithRememberMe({
                        id: NotificationId.NavTabRemoved,
                        message: "Are you sure you want to delete this tab?",
                        description: `This tab contains ${widgetCount[tab.id]} widget(s). If you wish to proceed, all the widgets within this tab will be lost. Do you wish to continue?`,
                        toastType: "warning",
                        ...toastProps,
                      });
                    } else {
                      toastProps.action.onClick();
                    }
                  }}
                  size="sm"
                  variant="secondary"
                  className="h-8"
                >
                  <Icon id="trash-02" />
                </Button>
              </Tooltip>
            </Reorder.Item>
          );
        })}
      </Reorder.Group>
      <DialogFooter className="flex justify-between">
        <Button
          type="button"
          variant="secondary"
          size="sm"
          onClick={() => {
            const id = uuidv4();
            dispatch((prev) => {
              return {
                ...prev,
                isChanged: true,
                inputValues: { ...prev.inputValues, [id]: "" },
                tabsInStorage: {
                  ...prev.tabsInStorage,
                  [id]: { id, name: "", new: true },
                },
              };
            });

            setTimeout(() => {
              if (scrollContainerRef.current) {
                scrollContainerRef.current.scrollTo({
                  top: scrollContainerRef.current.scrollHeight,
                  behavior: "smooth",
                });
              }

              if (inputRef.current[id]) {
                inputRef.current[id]?.focus();
              }
            }, 0);
          }}
        >
          + Add New Tab
        </Button>
        <div className="flex gap-2">
          <Button
            type="button"
            variant="outlined"
            size="sm"
            onClick={() => dispatch({ open: false })}
          >
            Cancel
          </Button>
          <Button
            disabled={!state.isChanged}
            type="button"
            variant="primary"
            size="sm"
            onClick={handleSave}
          >
            Save
          </Button>
        </div>
      </DialogFooter>
    </BaseDialog>
  );
}
