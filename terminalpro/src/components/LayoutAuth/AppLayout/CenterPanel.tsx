import { forwardRef, type ReactNode, useEffect, useMemo, useRef } from "react";
import type { ImperativePanelHandle } from "react-resizable-panels";
import { useMobile } from "~/lib/providers/MobileProvider";
import "./responsive-shell.css";
import GroupContext from "~/components/General/GroupContext";
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerTitle,
} from "~/components/ui/Drawer";
import { ResizablePanel } from "~/components/ui/Resizable";
import { useShallowCopilotStore } from "~/lib/state/copilot";
import { useShallowThemeStore } from "~/lib/state/theme";
import { cn } from "~/lib/utils";
import BottomRightButtons from "../BottomRightButtons";
import SearchDialog from "../Search/SearchDialog";
import { usePanelsState } from "./hooks/usePanelsState";

export const CenterPanel = forwardRef<HTMLDivElement, { children?: ReactNode }>(
  ({ children }, _ref) => {
    const childrenMemo = useMemo(() => children, [children]);
    const mobile = useMobile((state) => state.isMobile);
    const collapsedRight = usePanelsState("collapsedRight");
    const isFullscreen = useShallowCopilotStore((state) => state.isFullscreen);
    const centerPanelRef = useRef<ImperativePanelHandle>(null);

    useEffect(() => {
      if (mobile) return;
      if (isFullscreen) {
        // When entering fullscreen, collapse center panel
        if (centerPanelRef.current && !centerPanelRef.current.isCollapsed()) {
          centerPanelRef.current.collapse();
        }
      } else if (centerPanelRef.current?.isCollapsed()) {
        // When exiting fullscreen, expand center panel
        centerPanelRef.current.expand();
      }
    }, [isFullscreen, mobile]);

    return useMemo(
      () => (
        <ResizablePanel
          ref={centerPanelRef}
          minSize={25}
          defaultSize={62}
          id="middle-panel"
          collapsible={true}
          collapsedSize={0}
          className={cn("relative overflow-y-auto h-screen", {
            "workarea-scroll": collapsedRight,
          })}
        >
          {!mobile && !isFullscreen && <BottomRightButtons />}
          <GroupContext disabled={mobile}>
            <main
              id="workarea"
              className={cn(
                "h-screen w-full overflow-x-hidden overflow-y-auto dark:bg-black bg-light-100",
                { "sr-only": !mobile && isFullscreen },
              )}
            >
              {childrenMemo}
            </main>
          </GroupContext>
        </ResizablePanel>
      ),
      [childrenMemo, collapsedRight, isFullscreen, mobile],
    );
  },
);

export function MobileSearchDrawer() {
  const { search, changeSearch } = useShallowThemeStore((state) => ({
    search: state.search,
    changeSearch: state.changeSearch,
  }));

  return useMemo(
    () => (
      <Drawer
        direction="bottom"
        open={search}
        onOpenChange={(val) => changeSearch(val)}
      >
        <DrawerContent
          className="mx-2 mt-0 mb-2 w-[calc(100%-1rem)] overflow-hidden rounded-md p-2
                h-[calc(var(--mobile-viewport-height,100dvh)_-_4.5rem)]
                max-h-[calc(var(--mobile-viewport-height,100dvh)_-_4.5rem)]"
        >
          <DrawerTitle className="sr-only">Search</DrawerTitle>
          <DrawerDescription className="sr-only">
            Search for widgets, securities, templates.
          </DrawerDescription>
          <SearchDialog isMobile={true} />
        </DrawerContent>
      </Drawer>
    ),
    [search, changeSearch],
  );
}
