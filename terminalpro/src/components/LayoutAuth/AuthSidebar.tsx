import { memo, useMemo } from "react";
import { NavLink } from "react-router-dom";
import useDetectOS from "~/hooks/useDetectOS";
import { useShallowSidebarStore } from "~/lib/state/sidebar";
import { useShallowThemeStore } from "~/lib/state/theme";
import {
  useShallowWorkspaceBridgeStore,
  type WorkspaceBridgeStatus,
} from "~/lib/state/workspaceBridge";
import { cn } from "~/lib/utils";
import SidebarItems from "./SidebarItems";
import "./sidebar-navigation.css";
import FeatureLock from "../General/FeatureLock";
import Sidebar from "../General/Sidebar";
import SnowflakeHide from "../General/SnowflakeHide";
import Icon from "../Icon";
import Tooltip from "../Tooltip";
import HamburgerMenu from "./HamburgerMenu";
import { McpCompanionModal } from "./McpCompanionModal";
import { SidebarSection } from "./SidebarSection";

type TabLinkProps = {
  id: string;
  href: string;
  label: string;
  icon: string;
  locked?: boolean;
  lockMessage?: string;
};

const TABS_LINKS: Record<string, TabLinkProps[]> = {
  apps: [
    {
      id: "apps",
      href: "/app",
      label: "Apps",
      icon: "grid-01",
    },
  ],
  connections: [
    {
      id: "connections",
      href: "/app/connections",
      label: "Connections",
      icon: "terminal-browser",
    },
  ],
  library: [
    {
      id: "widgets",
      href: "/app/widgets",
      label: "Widgets",
      icon: "layout-top",
    },
    {
      id: "ai",
      href: "/app/ai",
      label: "AI",
      icon: "stars-02",
    },
  ],
};

const MCP_STATUS_MAP: Record<
  Exclude<WorkspaceBridgeStatus, "disabled">,
  { messageSuffix: string; color?: string }
> = {
  connected: { messageSuffix: "active", color: "text-green-500" },
  attempting: { messageSuffix: "attempting to connect" },
  reconnecting: { messageSuffix: "reconnecting" },
};

function McpStatusIndicator() {
  const status = useShallowWorkspaceBridgeStore((state) => state.status);

  return useMemo(() => {
    if (status === "disabled") return null;
    const { color = "text-yellow-500", messageSuffix } = MCP_STATUS_MAP[status];
    return (
      <Tooltip message={`Workspace MCP Companion is ${messageSuffix}`}>
        <div className="flex items-center justify-center size-6 p-1">
          <Icon
            id="mcp"
            className={cn("size-4", color, { "animate-pulse": status !== "connected" })}
          />
        </div>
      </Tooltip>
    );
  }, [status]);
}

function AuthSidebar({ isMobile }: { isMobile?: boolean }) {
  const { changeSearch, setInitialSelectedSearchTab } = useShallowThemeStore(
    (state) => ({
      changeSearch: state.changeSearch,
      setInitialSelectedSearchTab: state.setInitialSelectedSearchTab,
    }),
  );

  const isMacOS = useDetectOS()?.isMacOS;
  const hamburgerMemo = useMemo(
    () => <HamburgerMenu isMobile={isMobile} key="auth-sidebar-hamburger-menu" />,
    [isMobile],
  );

  const headerMemo = useMemo(() => {
    return (
      <div
        key="auth-sidebar-header"
        className="@max-[100px]:flex-col flex items-center justify-center dark:text-light-500 text-light-600"
      >
        <McpStatusIndicator />
        {hamburgerMemo}
        <McpCompanionModal />
      </div>
    );
  }, [hamburgerMemo]);

  const collapsed = useShallowSidebarStore((state) => !state.effectiveExpanded);
  const searchLabel = isMacOS ? "Search (⌘+K)" : "Search (Ctrl+K)";
  const search = (
    <Tooltip message={searchLabel} position="right" hide={!collapsed}>
      <button
        type="button"
        aria-label={searchLabel}
        className="workspace-sidebar-search obb-navigation-item @max-[100px]:w-8!"
        onClick={() => {
          setInitialSelectedSearchTab("widgets");
          changeSearch(true);
        }}
      >
        <Icon id="magnifying-glass-icon" className="size-4" />
        <span className="@max-[100px]:hidden">{searchLabel}</span>
      </button>
    </Tooltip>
  );

  return (
    <Sidebar header={headerMemo} search={search}>
      <LinksNav />
      <SidebarItems />
    </Sidebar>
  );
}

function TabLink(props: TabLinkProps) {
  const collapsed = useShallowSidebarStore((state) => !state.effectiveExpanded);

  const { id, href, label, icon, locked, lockMessage } = props;

  const linkContent = (
    <Tooltip message={label} hide={!collapsed} position="right">
      <NavLink
        to={href}
        id={id}
        aria-label={label}
        end
        className="obb-navigation-item @max-[100px]:w-8!"
      >
        <Icon id={icon as Parameters<typeof Icon>[0]["id"]} className="h-4 min-w-4" />
        <span className="truncate @max-[100px]:hidden">{label}</span>
      </NavLink>
    </Tooltip>
  );

  if (locked) {
    return collapsed ? (
      <Tooltip id={`links-${id}-lock-tooltip`} message={lockMessage} position="right">
        <span
          aria-label={label}
          aria-disabled="true"
          tabIndex={0}
          className="obb-navigation-item opacity-50"
        >
          <Icon id={icon as Parameters<typeof Icon>[0]["id"]} className="size-4" />
        </span>
      </Tooltip>
    ) : (
      <FeatureLock isLocked={true} message={lockMessage} className="max-w-[220px]">
        {linkContent}
      </FeatureLock>
    );
  }

  return linkContent;
}

function LinksNav() {
  const linksMemo = useMemo(
    () => (
      <div key="auth-links" className="mt-4">
        <div className="flex flex-col gap-0.5">
          {TABS_LINKS.apps.map((link) => (
            <TabLink key={`auth-link-${link.id}`} {...link} />
          ))}

          <SnowflakeHide>
            {TABS_LINKS.connections.map((link) => (
              <TabLink key={`auth-link-${link.id}`} {...link} />
            ))}
          </SnowflakeHide>
        </div>

        <SidebarSection className="mt-4" id="library" title="Library">
          <div className="flex flex-col gap-0.5 mt-2">
            {TABS_LINKS.library.map((link) => (
              <TabLink key={`auth-link-${link.id}`} {...link} />
            ))}
          </div>
        </SidebarSection>
      </div>
    ),
    [],
  );

  return (
    <div
      key="auth-links-container"
      className="@max-[100px]:items-center flex flex-col gap-0.5"
    >
      {linksMemo}
    </div>
  );
}
export default memo(AuthSidebar);
