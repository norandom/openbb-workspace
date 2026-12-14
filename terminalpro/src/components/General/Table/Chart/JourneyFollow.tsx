import {
  useCallback,
  useContext,
  useLayoutEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from "react";
import { useWidgetContext } from "~/components/Widget.context";
import { createFollowMember } from "~/lib/exploration/journey/follow";
import { news, price } from "~/lib/exploration/journey/mappings";
import type { Inputs } from "~/lib/exploration/journey/types";
import {
  acquireMember,
  memberBinding,
  memberPlan,
  verifyDetached,
  type ConfirmedMember,
  type FollowRead,
  type MemberId,
} from "./followAcquisition";
import { controlEdits } from "./journeyAcquisition";
import type { JourneyDestinationProps } from "./JourneyHost";
import { JourneyWidget } from "./JourneyWidget";
import {
  MonitorFollowContext,
  type FollowOpening,
} from "./MonitorFollowContext";

const labels = { [price]: "Historical", [news]: "Company News" };
const problems: Record<string, string> = {
  denied: "Access to these observations is unavailable.",
  invalid: "The provider response could not be verified.",
  changed: "The listing, widget inputs or access changed.",
  temporary: "The provider request failed.",
  empty: "The provider returned no observations for these inputs.",
};
type Monitor = NonNullable<React.ContextType<typeof MonitorFollowContext>>;
type Props = { id: MemberId; monitor: Monitor; read: FollowRead };
const idleSubscribe = () => () => {};
function FollowMember({ id, monitor, read }: Props) {
  const [member] = useState(createFollowMember<ConfirmedMember>);
  const [local, link] = useState<Inputs>();
  const [detached, setDetached] = useState(false);
  const [retained, retain] = useState<ConfirmedMember>();
  const [verified, verify] =
    useState<Awaited<ReturnType<typeof verifyDetached>>>();
  useLayoutEffect(() => {
    if (!detached || !retained) return;
    const scope = new AbortController();
    void verifyDetached(retained, read, scope).then((value) => {
      if (scope.signal.aborted) return;
      if (value === "denied") {
        member.dispose();
        retain(undefined);
      }
      verify(value);
    });
    return () => scope.abort();
  }, [detached, retained, read, member]);
  const readEvent = useCallback(
    () => (detached ? undefined : monitor.read()),
    [detached, monitor],
  );
  const event = useSyncExternalStore(
    detached ? idleSubscribe : monitor.subscribe,
    readEvent,
  );
  const plan = useMemo(
    () => event && memberPlan(event, id, read, local ?? {}),
    [event, id, read, local],
  );
  const binding = plan && memberBinding(plan, read);
  const [result, receive] = useState<{
    event: FollowOpening;
    value: Awaited<ReturnType<typeof acquireMember>>;
  }>();
  useLayoutEffect(() => () => member.dispose(), [member]);
  useLayoutEffect(() => {
    if (!local || !plan || !event || detached) return;
    const job = member.begin();
    const current = () => monitor.read() === event && !job.signal.aborted;
    void acquireMember(event, plan, read, current, job.signal).then((value) => {
      if (!current()) return;
      if (value === "denied") member.dispose();
      if (typeof value !== "string" && !member.confirm(job, value)) return;
      receive({ event, value });
    });
    return member.cancel;
  }, [event, plan, read, member, detached, local, monitor]);
  const value = detached
    ? verified
    : local && result?.event === event && binding
      ? result?.value
      : undefined;
  const shown = typeof value === "object" ? value : undefined;
  const shownBinding = detached
    ? shown && memberBinding(shown.binding.plan, read)
    : binding;
  const listing = shownBinding?.plan.subject;
  const symbol =
    listing?.kind === "listing"
      ? listing.symbol
      : !detached && event?.listing.symbol;
  return (
    <section aria-label={labels[id] + " companion"}>
      <h3>
        {labels[id]} · {symbol || "Unselected"}
      </h3>
      <p>
        {local && !detached
          ? "Following monitor listing"
          : detached
            ? "Detached"
            : "Available to link"}
      </p>
      {shownBinding && (
        <p>
          {Object.entries(shownBinding.params)
            .map(([k, v]) => k + " " + v)
            .join(" · ")}
        </p>
      )}
      {local && !detached ? (
        <button
          onClick={() => {
            verify(value === "denied" ? "denied" : undefined);
            receive(undefined);
            retain(member.detach());
            setDetached(true);
          }}
        >
          Detach {labels[id]}
        </button>
      ) : detached ? (
        <button
          onClick={() => {
            verify(undefined);
            retain(undefined);
            receive(undefined);
            link(undefined);
            setDetached(false);
          }}
        >
          Review link to monitor
        </button>
      ) : (
        <>
          {!binding && (
            <p role="status">
              {event
                ? "This listing or widget binding is unavailable."
                : "Waiting for a verified monitor listing…"}
            </p>
          )}
          <p>
            {plan?.inputs.cutoff && (
              <>Availability as of {plan.inputs.cutoff} is unverified. </>
            )}
            Open current provider data. Dates and filters stay local to this
            view.
          </p>
          <button
            disabled={!binding || !plan}
            onClick={() => {
              if (binding && plan)
                link(
                  controlEdits(
                    plan,
                    binding.widget.params?.map((p) => p.paramName) ?? [],
                  ),
                );
            }}
          >
            Link current-data {labels[id]}
          </button>
        </>
      )}
      {local && !detached && !shown && (
        <p role="status">
          {typeof value === "string"
            ? problems[value]
            : !event
              ? "Waiting for a verified monitor listing…"
              : !binding
                ? "Compatible listing or widget binding unavailable."
                : "Acquiring observations…"}
        </p>
      )}
      {detached && (retained || verified) && !shown && (
        <p role="status">
          {typeof verified === "string"
            ? problems[verified]
            : "Checking retained selection…"}
        </p>
      )}
      {shown && shownBinding && (
        <>
          <p>
            Current provider edition ·{" "}
            {shown.receipt.status === "numeric"
              ? shown.receipt.stamp.revision
              : shown.receipt.revision}
          </p>
          <JourneyWidget
            key={JSON.stringify([
              shown.binding.url,
              shown.binding.plan.source.stamp.revision,
            ])}
            binding={shown.binding}
            receipt={shown.receipt}
          />
        </>
      )}
    </section>
  );
}
export function JourneyFollow({
  readContext,
}: Pick<JourneyDestinationProps, "readContext">) {
  const monitor = useContext(MonitorFollowContext);
  const sourceId = useWidgetContext().widget.sourceId;
  const read = useMemo(
    () => ({ readContext, sourceId, groupId: monitor?.groupId ?? "" }),
    [readContext, sourceId, monitor],
  );
  const { catalog, accessRevision } = readContext();
  if (!monitor) return null;
  return (
    <section aria-label="Monitor companions">
      <h2>Monitor companions</h2>
      {([price, news] as const).map((id) => {
        const def = catalog.find((d) => d.id === id && d.discoverable);
        return (
          def &&
          (def.available ? (
            <FollowMember
              key={id + def.revision + accessRevision}
              id={id}
              monitor={monitor}
              read={read}
            />
          ) : (
            <p key={id} role="status">
              {labels[id]} · {problems.denied}
            </p>
          ))
        );
      })}
    </section>
  );
}
