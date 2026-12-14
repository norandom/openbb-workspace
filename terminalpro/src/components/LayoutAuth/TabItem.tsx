import { getItemTooltip, SelectionDropdown } from "./TabItemDetails";
import {
  forwardRef,
  memo,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
  useCallback,
  useMemo,
  useState,
} from "react";
import type { TreeItem, TreeItemRenderContext } from "react-complex-tree";
import { useNavigate } from "react-router-dom";
import { useMobile } from "~/lib/providers/MobileProvider";
import { TOOLTIP_OPEN_DELAY_MS } from "~/lib/constants";
import { type SideBarItem, useShallowAppStore } from "~/lib/state/app";
import { useShallowSidebarStore } from "~/lib/state/sidebar";
import { useToastStore } from "~/lib/state/toast";
import { cn } from "~/lib/utils";
import { NotificationId, showNotificationWithRememberMe } from "~/lib/utils/toast";
import Icon from "../Icon";
import Tooltip, { TooltipProvider } from "../Tooltip";

function getNotificationId(isFolder: boolean, isShared: boolean): NotificationId {
  // First we check if the item is shared
  if (isShared) {
    const result = isFolder ? undefined : NotificationId.DeleteDashboardShared;
    // If the item is shared, we check if the item is marked do not show again
    const toastDontShowAgain = useToastStore.getState().getToastDontShowAgain(result);
    if (!toastDontShowAgain) return result;
  }

  // We return non-shares IDs if the item is not shared, or if the shared has already
  // been marked 'do not show again'
  return isFolder ? undefined : NotificationId.DeleteDashboard;
}

export const TabItem = forwardRef<
  HTMLLIElement,
  {
    item: TreeItem<any>;
    depth: number;
    children: ReactNode;
    title: ReactNode;
    arrow: ReactNode;
    context: Partial<TreeItemRenderContext<never>>;
  }
>((props, _ref) => {
  const isMobile = useMobile((s) => s.isMobile);
  const collapsed = useShallowSidebarStore((state) => !state.effectiveExpanded);

  const { title, arrow, depth, context, children, item } = props;

  const navigate = useNavigate();
  const { removeTab, deleteFolder } = useShallowAppStore((state) => ({
    removeTab: state.removeTab,
    deleteFolder: state.deleteFolder,
  }));

  const isActive = useShallowSidebarStore(
    (s) => !item.isFolder && s.activeItem === item.index,
  );

  const [open, setOpen] = useState(false);

  const handleContextMenu = useCallback((e: ReactMouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setOpen(true);
  }, []);

  const itemData = useMemo(() => item as SideBarItem, [Object.values(item || {})]);

  const handleDelete = useCallback(() => {
    if (item.isFolder) {
      deleteFolder(item.index as string);
      navigate("/app");
    } else {
      removeTab(item.index as string, navigate);
    }
  }, [item.index, item.isFolder, deleteFolder, removeTab, navigate]);

  const deleteItem = useCallback(
    (item: TreeItem<any>) => {
      if (
        !item?.data?.hasChanges &&
        (item.isFolder ? item.children.length === 0 : true)
      ) {
        if (item.isFolder) {
          deleteFolder(item.index as string);
          navigate("/app");
        } else {
          removeTab(item.index as string, navigate);
        }
        return;
      }

      const currentId = getNotificationId(item.isFolder, itemData.isShared);
      const isShared = currentId === NotificationId.DeleteDashboardShared;

      showNotificationWithRememberMe({
        id: currentId,
        message: `Delete ${isShared ? "shared" : ""} ${
          item.isFolder ? "folder" : "dashboard"
        }?`,
        description: `Are you sure you want to delete this ${isShared ? "shared" : ""} ${
          item.isFolder ? "folder and all its contents" : "dashboard"
        }? This action is permanent and cannot be undone.`,
        cancel: {
          label: "Cancel",
          onClick: () => setOpen(false),
        },
        action: {
          label: "Yes, delete",
          onClick: () => {
            if (item.isFolder) {
              deleteFolder(item.index as string);
              navigate("/app");
              return;
            }
            handleDelete();
          },
        },
        toastType: "warning",
      });
    },
    [itemData, getNotificationId, handleDelete, deleteFolder, removeTab, navigate],
  );

  const onClickDelete = useCallback(
    (e: ReactMouseEvent) => {
      e.preventDefault();
      e.stopPropagation();
      deleteItem(item);
    },
    [deleteItem, item],
  );

  const tooltipMessage = useMemo(
    () => itemData && getItemTooltip(itemData, collapsed),
    [itemData, collapsed],
  );
  const selectionMemo = useMemo(
    () => (
      <SelectionDropdown
        key={`selection-dropdown-${item.index}`}
        open={open}
        setOpen={setOpen}
        item={item}
        depth={depth}
        deleteItem={deleteItem}
        collapsed={collapsed}
      />
    ),
    [open, setOpen, item, depth, deleteItem, collapsed],
  );

  const tooltipContent = useMemo(
    () => (
      <li
        {...context.itemContainerWithChildrenProps}
        style={{
          paddingLeft: `${(collapsed ? 1 : depth + 1) * 0.5}rem`,
        }}
        onContextMenu={handleContextMenu}
        id={`tab-${item.index}`}
        {...context.itemContainerWithoutChildrenProps}
        {...context.interactiveElementProps}
        role="treeitem"
        aria-label={item.data?.name || "Untitled"}
        aria-current={isActive ? "page" : undefined}
        className={cn(
          "obb-navigation-item group relative w-full justify-between",
          "@min-[100px]:title-container @max-[100px]:h-8 @max-[100px]:w-8!",
          {
            "bg-general-bg-secondary": open,
            "obb-navigation-item-active": isActive,
            "folder-drop-target":
              context.isDraggingOver && context.canDropOn && item.isFolder,
          },
        )}
      >
        <span className="flex items-center gap-0.5 w-full overflow-hidden">
          {item.isFolder ? (
            context.isExpanded ? (
              <Icon id="folder-open" className="h-4 min-w-[16px] flex-shrink-0" />
            ) : (
              <Icon id="folder-closed" className="h-4 min-w-[16px] flex-shrink-0" />
            )
          ) : (
            <Icon
              id={itemData.isShared ? "dashboard-shared" : "file-04"}
              className="min-w-[16px] flex-shrink-0"
            />
          )}
          <span
            className={cn(
              "@max-[100px]:hidden flex flex-col gap-0.5 pl-1 overflow-hidden",
              { "w-full": !item.isFolder },
            )}
          >
            <span
              className={cn(
                "truncate select-none",
                "@min-[100px]:mr-4 w-full max-w-[calc(100%-10px)]",
                {
                  "max-md:max-w-[calc(100%-36px)] group-hover:max-w-[calc(100%-36px)]":
                    !item.isFolder,
                  "max-w-[calc(100%-36px)]": !item.isFolder && open,
                },
              )}
            >
              {title}
            </span>
          </span>
          <span className="@max-[100px]:hidden flex items-center justify-center flex-shrink-0">
            {arrow}
          </span>
        </span>

        <span className="@max-[100px]:invisible @max-[100px]:pointer-events-none absolute right-1 flex gap-1 z-50">
          {selectionMemo}
          <button
            aria-label={`Delete ${item.data?.name || "Untitled"}`}
            className={cn(
              "transition-opacity duration-200 group-hover:opacity-100 focus-visible:opacity-100",
              {
                "opacity-100": open,
                "opacity-0 max-md:opacity-100": !open,
              },
            )}
            onClick={onClickDelete}
          >
            <Icon id="trash-04" className="w-4" />
          </button>
        </span>
      </li>
    ),
    [
      item,
      depth,
      collapsed,
      itemData,
      isActive,
      context.isExpanded,
      context.isDraggingOver,
      context.canDropOn,
      context.interactiveElementProps,
      context.itemContainerWithoutChildrenProps,
      context.itemContainerWithChildrenProps,
      title,
      arrow,
      selectionMemo,
      open,
      onClickDelete,
      handleContextMenu,
    ],
  );

  const hasData = itemData !== undefined;

  const tooltipMemo = useMemo(
    () => (
      // Own provider with skipDelayDuration={0} so closing the row's dropdown
      // never leaves us in the global skip window — the tooltip always waits the
      // full delay instead of showing instantly after the menu closes.
      <TooltipProvider delayDuration={TOOLTIP_OPEN_DELAY_MS} skipDelayDuration={0}>
        <Tooltip
          id={`tab-${item.index}-tooltip`}
          key={`tab-${item.index}-tooltip`}
          message={tooltipMessage}
          hide={open || isMobile}
          position="right"
        >
          {tooltipContent}
        </Tooltip>
      </TooltipProvider>
    ),
    [tooltipMessage, open, isMobile, tooltipContent, item.index],
  );
  return useMemo(
    () =>
      hasData ? (
        <div
          className={cn({
            "border dark:border-dark-500 border-light-200 bg-light-100 dark:bg-dark-750 rounded p-0.5":
              item.isFolder && collapsed && context.isExpanded,
          })}
        >
          {tooltipMemo}

          {children}
        </div>
      ) : null,
    [hasData, context.isExpanded, collapsed, item?.isFolder, tooltipMemo, children],
  );
});

TabItem.displayName = "TabItem";

export default memo(TabItem);
