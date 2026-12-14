import type { ReactNode } from "react";
import { useMobile } from "~/lib/providers/MobileProvider";
import { TickersProvider } from "~/lib/contexts/CachedTickers";
import { ResizablePanelGroup } from "../ui/Resizable";
import { MobileSearchDrawer } from "./AppLayout/CenterPanel";
import { CombinedCenterRightPanel } from "./AppLayout/CombinedCenterRightPanel";
import { LeftSidePanel, MobileLeftSidePanel } from "./AppLayout/LeftSidePanel";
import { MobileRightSidePanel } from "./AppLayout/RightSidePanel";
import BottomTabBar from "./Mobile/BottomTabBar";
import OuterComponents from "./OuterComponents";

export function WorkspaceLayout({ children }: { children?: ReactNode }) {
  const isMobile = useMobile((state) => state.isMobile);
  return (
    <TickersProvider>
      <div
        id="app-layout"
        className="flex h-dvh bg-surface-page"
        data-mobile-shell={isMobile || undefined}
      >
        <OuterComponents />
        <ResizablePanelGroup
          direction="horizontal"
          id="group"
          autoSaveId="persistence-1"
        >
          <LeftSidePanel />
          <CombinedCenterRightPanel>{children}</CombinedCenterRightPanel>
        </ResizablePanelGroup>
        {isMobile && (
          <>
            <MobileLeftSidePanel />
            <MobileSearchDrawer />
            <MobileRightSidePanel />
            <BottomTabBar />
          </>
        )}
      </div>
    </TickersProvider>
  );
}
