import { type MutableRefObject, useCallback, useEffect, useMemo } from "react";
import type { TreeItemIndex } from "react-complex-tree";
import { useNavigate, useParams } from "react-router-dom";
import { useCreateRef } from "~/hooks/useRefHooks";
import {
  type SideBarItem,
  type SideBarItems,
  useShallowAppStore,
} from "~/lib/state/app";
import { useShallowSidebarStore } from "~/lib/state/sidebar";
import { isInputFocused, useEventListener } from "~/lib/utils";

export function recursiveChildrenIds(item: string, items: SideBarItems): string[] {
  if (!items[item]?.isFolder) return [item];
  const children = items[item]?.children ?? [];
  return children.flatMap((child) => recursiveChildrenIds(child, items));
}

export function useTabsItems(
  tabsRef: MutableRefObject<HTMLDivElement | null | undefined>,
) {
  const id = useParams()?.id;
  const tabId = useMemo(() => id, [id]);

  const rootItem = useShallowAppStore((state) => state.rootItem);
  const { currentItems, getLastInnerTab } = useShallowAppStore((state) => ({
    currentItems: state.sideBarItems,
    getLastInnerTab: state.getLastInnerTab,
  }));

  const expandedItems = useShallowSidebarStore((state) => state.expandedItems);
  const sideBarStore = useShallowSidebarStore((state) => ({
    isActive: state.activeItem === tabId,
    setActiveItem: state.setActiveItem,
    setExpandedItems: state.setExpandedItems,
    setSelectedItems: state.setSelectedItems,
  }));

  const currentItemsRef = useCreateRef(currentItems);
  const expandedItemsRef = useCreateRef(expandedItems);

  const itemsArray = useMemo(
    () =>
      rootItem?.children?.flatMap((child) => recursiveChildrenIds(child, currentItems)),
    [rootItem?.children, currentItems],
  );

  const navigate = useNavigate();

  const scrollIntoView = useCallback(
    async (item: TreeItemIndex, setActive = true) => {
      if (!tabsRef.current) return;

      const elem = tabsRef.current.querySelector(
        `[data-rct-item-id="${item}"]`,
      ) as HTMLElement;

      if (!elem) return;
      const { scrollTop, clientHeight } = tabsRef.current;

      const elemBottom = elem.offsetTop + elem.clientHeight <= scrollTop + clientHeight;
      const elemInView = elemBottom && elem.offsetTop >= scrollTop;

      setActive && sideBarStore.setActiveItem(item);
      if (elemInView) return;
      elem.scrollIntoView({
        behavior: "auto",
        block: "nearest",
        inline: "nearest",
      });
    },
    [tabsRef],
  );

  const handleKeyboardNavigation = useCallback(
    (event: KeyboardEvent) => {
      if (isInputFocused(event?.target)) return;

      if (
        (event.metaKey || event.ctrlKey) &&
        (event.key === "ArrowUp" || event.key === "ArrowDown")
      ) {
        event.preventDefault();
        if (!(itemsArray?.length && tabId)) return;

        const currentIndex = itemsArray.indexOf(tabId);

        const index =
          event.key === "ArrowDown"
            ? currentIndex + 1
            : currentIndex - 1 + itemsArray.length;

        const nextIndex = index % itemsArray.length;

        const newFocusedItemId = itemsArray[nextIndex];

        scrollIntoView(newFocusedItemId);
        const innerTab = getLastInnerTab(newFocusedItemId);
        // Navigate to the new item
        navigate(`/app/${newFocusedItemId}${innerTab ? `?tab=${innerTab}` : ""}`);
      }
    },
    [tabId, itemsArray, navigate],
  );

  useEffect(() => {
    if (sideBarStore.isActive) return;
    sideBarStore.setActiveItem(tabId);
    if (!tabId) return;
    const timeout = setTimeout(() => scrollIntoView(tabId, false), 300);
    return () => clearTimeout(timeout);
  }, [tabId]);

  useEffect(() => {
    const ctrl = new AbortController();
    window.addEventListener("keydown", handleKeyboardNavigation, {
      signal: ctrl.signal,
    });
    return () => ctrl.abort();
  }, [handleKeyboardNavigation]);

  useEventListener("scrollToTabItem", (detail) => {
    if (detail?.tabId)
      queueMicrotask(() => setTimeout(() => scrollIntoView(detail.tabId), 300));
  });

  useEffect(() => {
    if (tabId) {
      const currentItems = currentItemsRef.current;
      const findParents = (
        itemId: TreeItemIndex,
        itemsMap: Record<string, SideBarItem>,
      ): TreeItemIndex[] => {
        const parentId = currentItems[itemId]?.parentId;

        return parentId ? [parentId, ...findParents(parentId, itemsMap)] : [];
      };

      const item = currentItems[tabId];
      if (item) {
        // Find all parent IDs
        const parentIds = findParents(tabId, currentItems);
        if (parentIds.some((parentId) => !expandedItemsRef.current.includes(parentId)))
          // Ensure all parents are expanded
          sideBarStore.setExpandedItems((prevExpandedItems) =>
            Array.from(new Set([...prevExpandedItems, ...parentIds])),
          );
      }
    }
  }, [tabId, currentItemsRef]);
}
