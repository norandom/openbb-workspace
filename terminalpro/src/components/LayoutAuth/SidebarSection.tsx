import { type ReactNode, useId } from "react";
import { Link, useLocation, useParams } from "react-router-dom";
import Icon from "~/components/Icon";
import Tooltip from "~/components/Tooltip";
import { useShallowAppStore } from "~/lib/state/app";
import { useShallowSharedAppStore } from "~/lib/state/sharedApp";
import { useShallowSidebarStore } from "~/lib/state/sidebar";
import { cn } from "~/lib/utils";

interface SidebarSectionProps {
  title: string;
  children: ReactNode;
  disabled?: boolean;
  className?: string;
  actions?: ReactNode;
  tooltipMessage?: string;
  id?: "dev" | "library" | "tabs" | "shared-tabs";
  "data-section"?: string;
}

function CurrentDashboard({ shared }: { shared: boolean }) {
  const { id } = useParams();
  const location = useLocation();
  const personal = useShallowAppStore((s) => s.getTabById(id));
  const sharedItem = useShallowSharedAppStore((s) => s.getDashboardById(id));
  const dashboard = shared ? sharedItem : personal;
  const compact = useShallowSidebarStore((s) => !s.effectiveExpanded);
  if (!dashboard || dashboard.isFolder) return null;
  const name = dashboard.data?.name || "Untitled";
  return (
    <Tooltip message={name} position="right" hide={!compact}>
      <Link
        to={location}
        aria-current="page"
        aria-label={name}
        className="obb-navigation-item @max-[100px]:w-8!"
      >
        <Icon id={shared ? "dashboard-shared" : "file-04"} className="size-4" />
        <span className="truncate @max-[100px]:hidden">{name}</span>
      </Link>
    </Tooltip>
  );
}

export function SidebarSection({
  title,
  children,
  disabled = false,
  className,
  actions,
  tooltipMessage,
  id,
  ...props
}: SidebarSectionProps) {
  const region = useId();
  const { expanded, compact, toggle } = useShallowSidebarStore((s) => ({
    expanded: s.sectionIsExpanded(id) && !disabled,
    compact: !s.effectiveExpanded,
    toggle: s.toggleExpanded,
  }));
  const dashboards = id === "tabs" || id === "shared-tabs";
  return (
    <div id={id} className={className} {...props}>
      <div
        data-section-header
        className="flex items-center justify-between @max-[100px]:flex-col"
      >
        <Tooltip message={tooltipMessage || title} position="right" hide={!compact}>
          <button
            type="button"
            aria-label={title}
            aria-expanded={expanded}
            aria-controls={region}
            disabled={disabled}
            onClick={() => toggle(id)}
            className="workspace-sidebar-disclosure flex items-center gap-1 min-w-0 px-1"
          >
            <Icon
              id="chevron-right"
              className={cn("size-4", expanded && "rotate-90")}
            />
            <span className="truncate @max-[100px]:hidden">{title}</span>
          </button>
        </Tooltip>
        {actions}
      </div>
      <div
        id={region}
        hidden={!expanded}
        className={expanded && dashboards ? "flex flex-col flex-1 min-h-0" : undefined}
      >
        {children}
      </div>
      {dashboards && !expanded && !disabled && (
        <CurrentDashboard shared={id === "shared-tabs"} />
      )}
    </div>
  );
}
