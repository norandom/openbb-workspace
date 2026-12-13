import { useMemo, useSyncExternalStore } from "react";
import { useWidgetContext } from "~/components/Widget.context";
import { subscribeStoryAccess } from "~/lib/eventsDocuments/access";
import {
  canReadEventsDocuments,
  type EventsDocumentsAccess,
} from "~/lib/eventsDocuments/reader";
import type { Snapshot } from "~/lib/monitor/contract";
import type { ReportingTopic } from "~/lib/monitor/explorationInputs";
import type { Session } from "~/lib/monitor/session";
import { MONITOR_WIDGET } from "~/lib/monitor/state";
import { useAppStore } from "~/lib/state/app";
import { useAuthStore } from "~/lib/state/auth";
import { useBackendConnectorStore } from "~/lib/state/backendConnector";
import { usePermissionsStore } from "~/lib/state/permissions";
import { useSharedAppStore } from "~/lib/state/sharedApp";
import { Reporting } from "./Reporting";
import { eligibleListing } from "./ReportingProxy";

type Binding = {
  copy: string;
  shared: boolean;
  id: string;
  sourceId: string;
  owner?: string;
  token?: string | null;
};
export function monitorNewsAccess({
  copy,
  shared,
  id,
  sourceId,
  owner,
  token,
}: Binding) {
  const source = () => useBackendConnectorStore.getState().getApiSourceById(sourceId);
  const permissions = () => usePermissionsStore.getState();
  const dashboard = () =>
    shared
      ? useSharedAppStore.getState().sharedItems?.[copy]?.data
      : useAppStore.getState().items?.[copy]?.data;
  const widget = () => dashboard()?.widgets?.find((w) => w.id === id);
  const needsGrant = () =>
    shared || source()?.isSharedSource || widget()?.isSharedWidget;
  const access: EventsDocumentsAccess = {
    hasDashboardAccess() {
      const current = useAuthStore.getState().user;
      const item = widget();
      return (
        !!owner &&
        !!token &&
        current?.uuid === owner &&
        current.token === token &&
        !!item &&
        !item.disabled &&
        item.sourceId === sourceId &&
        item.widgetId === MONITOR_WIDGET &&
        item.type === MONITOR_WIDGET
      );
    },
    getSource: source,
    hasSourceAccess(sourceId) {
      return (
        source()?.id === sourceId &&
        (!needsGrant() ||
          (permissions().permissions.backends.some(
            (b) => b.uuid === sourceId && b.access === "access",
          ) &&
            permissions().hasAccess(sourceId, MONITOR_WIDGET)))
      );
    },
    hasWidgetAccess(sourceId, widgetId) {
      const installed = source();
      return (
        installed?.id === sourceId &&
        !!installed.widgets?.[widgetId] &&
        (!needsGrant() || permissions().hasAccess(sourceId, widgetId))
      );
    },
  };
  function availability() {
    let absent = false;
    const readable = canReadEventsDocuments(
      {
        ...access,
        // The reader checks the owner, source mount and backend grant before inspecting the catalog.
        hasWidgetAccess(id, widgetId) {
          const registered = source();
          absent = registered?.id === id && !registered.widgets?.[widgetId];
          return access.hasWidgetAccess(id, widgetId);
        },
      },
      "news",
    );
    return readable ? "available" : absent ? "unavailable" : "denied";
  }
  return { ...access, availability };
}
type Props = Pick<ReportingTopic, "role" | "instrument" | "window"> & {
  copy: string;
  resolve: Session["resolve"];
  snapshot?: Snapshot;
};
function Bound(props: Props & Binding) {
  const { copy, shared, id, sourceId, owner, token } = props;
  const access = useMemo(
    () => monitorNewsAccess({ copy, shared, id, sourceId, owner, token }),
    [copy, shared, id, sourceId, owner, token],
  );
  const availability = useSyncExternalStore(subscribeStoryAccess, access.availability);
  const candidate = props.snapshot?.observations.find(
    (o) => o.candidate.key === props.instrument,
  )?.candidate;
  const selected =
    candidate && eligibleListing(candidate)
      ? { kind: "direct" as const, key: candidate.key, symbol: candidate.ticker }
      : undefined;
  return (
    <Reporting
      key={JSON.stringify([props.instrument, props.role, availability, selected?.key])}
      {...props}
      direct={selected}
      blocked={availability === "available" ? undefined : availability}
      access={access}
      resolve={
        availability === "available" &&
        (props.role === "macro" || props.role === "commodities")
          ? props.resolve
          : undefined
      }
    />
  );
}
export function MonitorReporting(props: Props) {
  const context = useWidgetContext();
  const user = useAuthStore((s) => s.user);
  const widget = context.widget;
  if (
    !widget?.sourceId ||
    context.isPreview ||
    props.copy !== context.activeDashboardId
  )
    return (
      <section aria-label="Related news">
        <strong>Related news</strong>
        <p>News access denied.</p>
      </section>
    );
  return (
    <Bound
      {...props}
      key={JSON.stringify([user?.uuid, widget.id, widget.sourceId, context.isShared])}
      shared={!!context.isShared}
      id={widget.id}
      sourceId={widget.sourceId}
      owner={user?.uuid}
      token={user?.token}
    />
  );
}
