import { useLayoutEffect, useRef, useState } from "react";
import { pin } from "~/lib/monitor/contract";
import type { GroupState, Session } from "~/lib/monitor/session";
import { type Controls, Dialog } from "./Controls";
import type { Navigation } from "./Host";
import { instrumentLabel } from "./Tables";

type Options = {
  navigation: Navigation;
  session: Session;
  panels: GroupState[];
  eligible: number;
};
function Filter({ navigation: { slot, change } }: Pick<Options, "navigation">) {
  const { members, active, selected, comparison, scale, horizon } = slot.active.view;
  function toggle(key: string) {
    const ids = members.filter((id) =>
      id === key ? !active.includes(id) : active.includes(id),
    );
    change({
      view: {
        active: ids,
        filters: ids.length === members.length ? [] : ids,
        selected: selected && ids.includes(selected) ? selected : (ids[0] ?? null),
      },
    });
  }
  return (
    <>
      <label>
        Scale{" "}
        <select
          value={scale}
          onChange={(e) => change({ view: { scale: e.target.value as typeof scale } })}
        >
          {(["native", "million", "billion"] as const).map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
      </label>
      <label>
        Change{" "}
        <select
          value={horizon}
          onChange={(e) =>
            change({ view: { horizon: e.target.value as typeof horizon } })
          }
        >
          <option value="previous">Previous</option>
          <option value="window">Window</option>
        </select>
      </label>
      <label>
        Comparison{" "}
        <select
          value={comparison ?? ""}
          onChange={(e) => change({ view: { comparison: e.target.value || null } })}
        >
          <option value="">None</option>
          {members.map((id) => (
            <option key={id} value={id}>
              {instrumentLabel(id)} · {id}
            </option>
          ))}
        </select>
      </label>
      <strong>Visible instruments</strong>
      {members.map((id) => (
        <button
          type="button"
          aria-pressed={active.includes(id)}
          key={id}
          onClick={() => toggle(id)}
        >
          {active.includes(id) ? "✓ " : ""}
          {id}
        </button>
      ))}
    </>
  );
}

function Cadence({ session }: { session: Session }) {
  const { floor, interval, paused } = session.cadence;
  if (!floor) return <p>Manual refresh · provider budget unknown</p>;
  return (
    <>
      <label>
        Refresh interval{" "}
        <select
          value={interval ?? 0}
          onChange={(e) => session.schedule(Number(e.target.value))}
        >
          <option value="0">Manual</option>
          {[...new Set([60000, 300000, 900000].map((ms) => Math.max(floor, ms)))].map(
            (ms) => (
              <option key={ms} value={ms}>
                {ms / 1000} seconds
              </option>
            ),
          )}
        </select>
      </label>
      {interval && (
        <button type="button" onClick={session.toggle}>
          {paused ? "Resume" : "Pause"}
        </button>
      )}
    </>
  );
}
export function issues(panel: GroupState, id: string) {
  const { snapshot, status, error } = panel;
  if (status === "loading" || status === "updating") return "Updating";
  if (error) return error.replaceAll("_", " ");
  const failures = (panel.refreshFailures ?? snapshot?.failures)?.filter(
    (f) => f.instruments.includes(id) && f.scope === "history",
  );
  return failures?.map((f) => f.code.replaceAll("_", " ")).join(", ");
}
function PriorAcquisitions({
  snapshot,
}: {
  snapshot: NonNullable<GroupState["snapshot"]>;
}) {
  const acquired = new Map<string, Set<string>>();
  for (const row of snapshot.observations) {
    const id = row.candidate.key;
    const times = acquired.get(id) ?? new Set<string>();
    times.add(row.acquired);
    acquired.set(id, times);
  }
  return [...acquired].map(([id, times]) => (
    <p key={id}>
      Prior data · {instrumentLabel(id)} · acquired {[...times].join(", ")}
    </p>
  ));
}
function Report({ panel }: { panel: GroupState }) {
  const { snapshot, context, lastSuccess, retry, error } = panel;
  return (
    <section>
      <strong>{context.members.map(instrumentLabel).join(", ")}</strong>
      <p>Last success · {lastSuccess ? new Date(lastSuccess).toISOString() : "None"}</p>
      {panel.prior && snapshot && <PriorAcquisitions snapshot={snapshot} />}
      {error && <p>{error.replaceAll("_", " ")}</p>}
      {snapshot?.capabilities.map(
        (c) =>
          c.dimension === "timing" &&
          c.status === "unavailable" && (
            <p key={c.instrument}>
              {instrumentLabel(c.instrument)} · {c.reason}
            </p>
          ),
      )}
      {(panel.refreshFailures ?? snapshot?.failures)?.map((f) => (
        <p key={JSON.stringify(f)}>
          {f.instruments.map(instrumentLabel).join(", ")} · {f.scope} ·{" "}
          {f.code.replaceAll("_", " ")} {f.retry_at && `retry after ${f.retry_at}`}
        </p>
      ))}
      {error !== "access_denied" && (
        <button type="button" onClick={retry}>
          Retry {context.members.map(instrumentLabel).join(", ")}
        </button>
      )}
    </section>
  );
}
function Summary(options: Options) {
  const { navigation, session, panels, eligible } = options;
  const [dialog, open] = useState<"Filter" | "Coverage">();
  const { denied, interval, paused } = session.cadence;
  const pending = panels.some((p) => ["updating", "loading"].includes(p.status));
  const failures = panels.some(
    (p) =>
      p.error ||
      (p.refreshFailures ?? p.snapshot?.failures)?.some((f) => f.scope === "history"),
  );
  const status = pending
    ? "Updating"
    : denied
      ? "Sign in"
      : failures
        ? "Issues"
        : paused
          ? "Paused"
          : interval
            ? `${interval / 1000}s`
            : "Manual";
  const count = `${eligible}/${navigation.slot.active.view.active.length} eligible`;
  const priorLabel = `Prior data · ${status}`;
  const prior = panels.some((p) => p.prior && p.snapshot?.observations.length);
  return (
    <>
      <button type="button" onClick={() => open("Filter")}>
        Filter
      </button>{" "}
      <button
        type="button"
        onClick={() => open("Coverage")}
        aria-label={prior ? `${priorLabel} · ${count} · Coverage` : undefined}
      >
        {prior && <span>{priorLabel}</span>}
        <span className={prior ? "sr-only" : undefined}>
          {count} · {status}
        </span>
      </button>
      {dialog && (
        <Dialog title={dialog} close={() => open(undefined)}>
          {dialog === "Filter" ? (
            <Filter navigation={navigation} />
          ) : (
            <>
              <Cadence session={session} />
              {panels.map((panel) => (
                <Report key={JSON.stringify(panel.context.members)} panel={panel} />
              ))}
            </>
          )}
        </Dialog>
      )}
    </>
  );
}
export function useLiveControls(options: Options): Controls {
  const { navigation, session, panels } = options;
  const { role, view } = navigation.slot.active;
  const work = useRef<AbortController | null>(null);
  useLayoutEffect(() => () => work.current?.abort(), [session]);
  return {
    onSearch: async (text) => {
      work.current?.abort();
      const request = new AbortController();
      work.current = request;
      const result = await session.resolve(
        { ...pin, text, role, limit: 20 },
        request.signal,
      );
      return request.signal.aborted ? [] : result.candidates;
    },
    onAdd: ({ key }) => {
      const members = [...new Set([...view.members, key])];
      const active = members.filter((id) => id === key || view.active.includes(id));
      navigation.change({
        view: {
          members,
          active,
          selected: key,
          filters: active.length === members.length ? [] : active,
        },
      });
    },
    onRefresh: () => {
      for (const panel of panels) panel.retry();
    },
    freshness: <Summary {...options} />,
  };
}
