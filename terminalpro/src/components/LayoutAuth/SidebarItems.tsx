import {
  memo,
  type MutableRefObject,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
} from "react";
import { type StateDispatch, useStateReducer } from "~/hooks/useStateReducer";
import { ENABLE_SHARING } from "~/lib/constants";
import { useMobile } from "~/lib/providers/MobileProvider";
import { useShallowSharedAppStore } from "~/lib/state/sharedApp";
import { useShallowSidebarStore, useSidebarStore } from "~/lib/state/sidebar";
import { cn } from "~/lib/utils";
import { usePanelsState } from "./AppLayout/hooks/usePanelsState";
import PlusMenu from "./PlusMenu";
import SharedDashboardsSidebar from "./SharedDashboardsSidebar";
import { SidebarSection } from "./SidebarSection";
import TabsItems from "./TabsItems";
const RENDER_COLLAPSED_LEFT_SIDEBAR_WHEN_WIDTH_LESS_THAN = 100;

type ResizeObserverState = {
  myDashboards: number | null;
  sharedDashboards: number | null;
};

function useResizeObserver(
  sidebarRef: MutableRefObject<HTMLDivElement | null>,
  tabsRef: MutableRefObject<HTMLDivElement | null>,
) {
  const isMobile = useMobile((state) => state.isMobile);
  const sidebarExpanded = usePanelsState("left");
  const { setEffectiveExpanded, expandedMyDashboards, expandedShared } =
    useShallowSidebarStore((state) => ({
      setEffectiveExpanded: state.setEffectiveExpanded,
      expandedMyDashboards: state.expandedMyDashboards,
      expandedShared: state.expandedShared,
    }));

  const [maxHeights, dispatch] = useStateReducer<ResizeObserverState>({
    myDashboards: null,
    sharedDashboards: null,
  });

  useLayoutEffect(() => {
    if (!expandedMyDashboards || !(sidebarExpanded || isMobile)) return;
    const scrollY = useSidebarStore.getState().scrollY;
    tabsRef.current?.scrollTo({ top: scrollY, behavior: "auto" });
  }, [tabsRef, sidebarExpanded, isMobile, expandedMyDashboards]);

  useEffect(() => {
    if (isMobile) return;
    if (!sidebarRef.current) return;

    const resizeObserver = new ResizeObserver((entries) => {
      calculateHeights(sidebarRef, dispatch);
      for (const entry of entries) {
        const { width } = entry.contentRect;
        const shouldRenderCollapsed =
          !isMobile &&
          sidebarExpanded &&
          Math.floor(width) < RENDER_COLLAPSED_LEFT_SIDEBAR_WHEN_WIDTH_LESS_THAN;

        setEffectiveExpanded(
          isMobile || shouldRenderCollapsed ? false : sidebarExpanded,
        );
      }
    });

    resizeObserver.observe(sidebarRef.current);

    const timeoutId = setTimeout(() => {
      calculateHeights(sidebarRef, dispatch);
    }, 100);

    return () => {
      resizeObserver.disconnect();
      clearTimeout(timeoutId);
    };
  }, [sidebarRef, sidebarExpanded, expandedMyDashboards, expandedShared]);

  return maxHeights;
}

const calculateHeights = (
  sidebarRef?: MutableRefObject<HTMLDivElement | null>,
  dispatch?: StateDispatch<ResizeObserverState>,
) => {
  const container = sidebarRef.current;
  if (!container) return;

  const availableHeight = container.clientHeight;
  const myDashboardsSection = container.querySelector('[data-section="my-dashboards"]');
  const sharedDashboardsSection = container.querySelector(
    '[data-section="shared-dashboards"]',
  );
  const dividers = container.querySelectorAll(".obb-divider");

  let totalDividerHeight = 0;
  dividers.forEach((divider) => {
    totalDividerHeight += (divider as HTMLElement).offsetHeight;
  });

  const myDashboardsHeader = myDashboardsSection?.querySelector(
    "[data-section-header]",
  );
  const sharedDashboardsHeader = sharedDashboardsSection?.querySelector(
    "[data-section-header]",
  );

  const myDashboardsHeaderHeight = myDashboardsHeader
    ? (myDashboardsHeader as HTMLElement).offsetHeight
    : 0;
  const sharedDashboardsHeaderHeight = sharedDashboardsHeader
    ? (sharedDashboardsHeader as HTMLElement).offsetHeight
    : 0;

  const myDashboardsContent = myDashboardsSection?.querySelector(
    "[data-content]",
  ) as HTMLElement;
  const sharedDashboardsContent = sharedDashboardsSection?.querySelector(
    "[data-content]",
  ) as HTMLElement;

  const contentAreaHeight =
    availableHeight -
    totalDividerHeight -
    myDashboardsHeaderHeight -
    sharedDashboardsHeaderHeight;

  if (contentAreaHeight > 0) {
    const sharedContentNaturalHeight = sharedDashboardsContent?.scrollHeight || 0;

    const MIN_HEIGHT = 48;
    const SHARED_MAX_PROPORTION = 0.45;
    const SPACING_BUFFER = 32;

    let sharedMaxHeight: number | null = null;
    let myDashboardsMaxHeight: number | null = null;

    if (sharedContentNaturalHeight > 0) {
      const sharedContentWithBuffer = sharedContentNaturalHeight + SPACING_BUFFER;
      const maxAllowedForShared = Math.floor(contentAreaHeight * SHARED_MAX_PROPORTION);

      if (sharedContentWithBuffer <= maxAllowedForShared) {
        sharedMaxHeight = null;
        myDashboardsMaxHeight = Math.max(
          MIN_HEIGHT,
          contentAreaHeight - sharedContentWithBuffer,
        );
      } else {
        sharedMaxHeight = maxAllowedForShared;
        myDashboardsMaxHeight = Math.max(
          MIN_HEIGHT,
          contentAreaHeight - maxAllowedForShared,
        );
      }
    } else {
      myDashboardsMaxHeight = Math.max(MIN_HEIGHT, contentAreaHeight - SPACING_BUFFER);
    }

    dispatch((prev) => {
      //  only update if values have changed to prevent re-renders
      if (
        prev.myDashboards !== myDashboardsMaxHeight ||
        prev.sharedDashboards !== sharedMaxHeight
      ) {
        return {
          myDashboards: myDashboardsMaxHeight,
          sharedDashboards: sharedMaxHeight,
        };
      }
      return prev;
    });
  }
};

export default function SidebarItems() {
  const sidebarRef = useRef<HTMLDivElement>(null);
  const tabsRef = useRef<HTMLDivElement>(null);
  const maxHeights = useResizeObserver(sidebarRef, tabsRef);

  return useMemo(
    () => (
      <div
        key="auth-sidebar-items"
        id="dashboards"
        ref={sidebarRef}
        className="flex flex-col flex-1 min-h-0"
      >
        <MyDashboards
          key="auth-sidebar-my-dashboards"
          tabsRef={tabsRef}
          maxHeight={maxHeights.myDashboards}
        />
        <SharedDashboards
          key="auth-sidebar-shared-dashboards"
          maxHeight={maxHeights.sharedDashboards}
        />
      </div>
    ),
    [sidebarRef, tabsRef, maxHeights],
  );
}

type SharedDashboardsProps = {
  maxHeight: number | null;
};

function SharedDashboards(props: SharedDashboardsProps) {
  const { maxHeight } = props;
  const hasSharedItems = useShallowSharedAppStore(
    (state) => Object.keys(state.sharedItems ?? {}).length > 0,
  );
  const { expandedShared, expandedMyDashboards } = useShallowSidebarStore((state) => ({
    expandedShared: state.expandedShared,
    expandedMyDashboards: state.expandedMyDashboards,
  }));

  const sharedSectionMemo = useMemo(
    () => (
      <SidebarSection
        id="shared-tabs"
        title="Shared with me"
        disabled={!hasSharedItems}
        tooltipMessage={
          hasSharedItems ? "Toggle Shared Dashboards" : "No shared dashboards"
        }
        className={cn("flex-shrink-0", {
          "flex flex-col flex-[0_1_auto] min-h-0 overflow-hidden":
            expandedShared && hasSharedItems,
          "mt-4": !expandedMyDashboards,
          "pt-2.5": expandedMyDashboards,
        })}
        data-section="shared-dashboards"
      >
        {hasSharedItems && (
          <div
            data-content={true}
            style={
              expandedShared && maxHeight ? { maxHeight: `${maxHeight}px` } : undefined
            }
            className={cn({
              "overflow-y-auto overflow-x-hidden": expandedShared && maxHeight,
            })}
          >
            <SharedDashboardsSidebar />
          </div>
        )}
      </SidebarSection>
    ),
    [hasSharedItems, expandedShared, maxHeight, expandedMyDashboards],
  );

  return ENABLE_SHARING !== "true" ? null : sharedSectionMemo;
}

type MyDashboardsProps = {
  tabsRef: MutableRefObject<HTMLDivElement | null>;
  maxHeight: number | null;
};

const MyDashboards = memo((props: MyDashboardsProps) => {
  const { tabsRef, maxHeight } = props;
  const isMobile = useMobile((state) => state.isMobile);
  const { expandedMyDashboards, setScrollY } = useShallowSidebarStore((state) => ({
    expandedMyDashboards: state.expandedMyDashboards,
    setScrollY: state.setScrollY,
  }));

  const contentMemo = useMemo(
    () => (
      <div
        key="auth-sidebar-tabs-content"
        data-content={true}
        className={cn(
          "overflow-y-auto overflow-x-hidden",
          "[&::-webkit-scrollbar]:hidden hover:[&::-webkit-scrollbar]:block",
          {
            "min-h-[48px] @max-[100px]:min-h-[32px]": expandedMyDashboards,
          },
        )}
        style={
          expandedMyDashboards && maxHeight
            ? { maxHeight: `${maxHeight}px` }
            : undefined
        }
        ref={(el) => (tabsRef.current = el)}
        onScroll={(e) => {
          if (
            expandedMyDashboards &&
            e.currentTarget.clientHeight &&
            e.currentTarget.clientWidth
          ) {
            setScrollY(e.currentTarget.scrollTop);
          }
        }}
      >
        <TabsItems key="auth-sidebar-tab-items" tabsRef={tabsRef} />
      </div>
    ),
    [expandedMyDashboards, tabsRef, maxHeight, setScrollY],
  );

  const myDashboardsSectionMemo = useMemo(
    () => (
      <SidebarSection
        id="tabs"
        key="auth-sidebar-tabs-root"
        title="My Dashboards"
        actions={<PlusMenu isMobile={isMobile} />}
        className={cn("flex-shrink-0 mt-4", {
          "flex flex-col flex-[0_1_auto] min-h-0 overflow-hidden": expandedMyDashboards,
        })}
        data-section="my-dashboards"
      >
        {contentMemo}
      </SidebarSection>
    ),
    [isMobile, contentMemo, expandedMyDashboards],
  );

  return myDashboardsSectionMemo;
});
