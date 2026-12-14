import * as DropdownMenuPrimitive from "@radix-ui/react-dropdown-menu";
import { memo } from "react";
import type { TreeItem } from "react-complex-tree";
import { type Item, useAppStore } from "~/lib/state/app";
import { formatDate, cn } from "~/lib/utils";
import DashboardPopup from "./DropdownSubs/DashboardPopup";
import FolderPopup from "./DropdownSubs/FolderPopup";
import Icon from "../Icon";

export function getItemTooltip(item: Item, collapsed: boolean) {
  if (!item) return "";
  if (!collapsed) {
    if (item.isFolder) return item.data?.name;

    // Show extended info for dashboards
    return <TooltipContent item={item} />;
  }
  // it should return the folder name if it's a folder
  // and the dashboard name if it's a dashboard
  // but they both need to include the folders path
  // e.g., "Folder 1 / Folder 2 / Dashboard 1"
  // or "Folder 1 / Dashboard 1"
  // or "Dashboard 1"
  let path = item.data?.name; // start with the current item's name
  const items = useAppStore.getState().items;
  // find the parent of the current item
  let parentItem = items[item.parentId];

  // while there is a parent item and it's not the root folder
  while (parentItem && !parentItem.isRoot) {
    // prepend the parent item's name to the path
    path = `${parentItem.data?.name} / ${path}`;

    // find the next parent
    parentItem = items[parentItem.parentId];
  }

  return path;
}

function TooltipContent({ item }: { item: Item }) {
  return (
    <div className="flex flex-col gap-0.5">
      <div>
        <strong>Created:</strong>{" "}
        {item.created_date ? formatDate(new Date(item.created_date)) : "N/A"}
      </div>
      {item.updated_date && (
        <div>
          <strong>Last update:</strong> {formatDate(new Date(item.updated_date))}
        </div>
      )}
    </div>
  );
}

export const SelectionDropdown = memo(
  ({
    open,
    setOpen,
    item,
    depth,
    deleteItem,
    collapsed,
  }: {
    open: boolean;
    setOpen: (open: boolean) => void;
    item: TreeItem<any>;
    depth: number;
    deleteItem: (item: TreeItem<any>) => void;
    collapsed: boolean;
  }) => {
    return (
      <DropdownMenuPrimitive.Root open={open} onOpenChange={setOpen} modal={true}>
        <DropdownMenuPrimitive.Trigger
          aria-label={`Actions for ${item.data?.name || "Untitled"}`}
          className={cn(
            "transition-opacity duration-200 group-hover:opacity-100 focus-visible:opacity-100 cursor-pointer",
            { "opacity-100": open, "opacity-0 max-md:opacity-100": !open },
          )}
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
          }}
        >
          <Icon id="dots-horizontal" className="w-4 text-light-600! dark:text-white!" />
        </DropdownMenuPrimitive.Trigger>
        <DropdownMenuPrimitive.Portal>
          <DropdownMenuPrimitive.Content
            align="start"
            side={collapsed ? "right" : undefined}
            sideOffset={collapsed ? 24 : undefined}
            collisionPadding={16}
            onCloseAutoFocus={(e) => e.preventDefault()}
            className={cn(
              "z-[60] radix-side-bottom:animate-slide-down radix-side-top:animate-slide-up",
              "w-48",
              "obb-dropdown-container",
            )}
          >
            {item.isFolder ? (
              <FolderPopup
                item={item}
                deleteItem={deleteItem}
                depth={depth}
                setOpen={setOpen}
              />
            ) : (
              <DashboardPopup
                item={item as TreeItem<any> & { index: string }}
                deleteItem={deleteItem}
                depth={depth}
                setOpen={setOpen}
              />
            )}
          </DropdownMenuPrimitive.Content>
        </DropdownMenuPrimitive.Portal>
      </DropdownMenuPrimitive.Root>
    );
  },
);

SelectionDropdown.displayName = "SelectionDropdown";
