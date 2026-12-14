import { createContext, type ReactNode, useContext, useId } from "react";
import { JourneyHost } from "~/components/General/Table/Chart/JourneyHost";
import {
  MonitorFollowContext,
  MonitorFollowTarget,
  useMonitorFollow,
} from "~/components/General/Table/Chart/MonitorFollowContext";
import type { ChartWindow } from "~/lib/monitor/explorationInputs";
import type { MonitorSlot } from "~/lib/monitor/slot";
import { type Controls, Popover, Strip } from "./Controls";
import { useCommands } from "./focus";
import { actions } from "./keys";
import { arrangement, type Position, usePosition } from "./position";
import {
  instrumentLabel,
  type MonitorRow,
  type SourceRow,
  SourceTable,
  Watchlist,
} from "./Tables";
import type { MarketView } from "./view";
import "./commands.css";
import "./surface.css";
import "./tables.css";

export const SlotContext = createContext<MonitorSlot | null>(null);

export function RepairMonitor() {
  return (
    <div role="alert">
      Reopen Market Monitor from Apps to repair the tab and widget mapping.
    </div>
  );
}

type Props = Controls & {
  instanceId: string;
  market?: MarketView;
  rows?: readonly MonitorRow[];
  pendingIds?: readonly string[];
  sources?: readonly SourceRow[];
  source?: ReactNode;
  controls?: ReactNode;
  history?: ReactNode;
  rangeControls?: ReactNode;
  chartWindow?: ChartWindow;
  evidenceWindow?: ChartWindow;
  rowExplore?: ReactNode;
  context?: ReactNode;
  reporting?: ReactNode;
  verify?: ReactNode;
  verifyLabel?: string;
  footer?: ReactNode;
  onEvidence?: (kind: keyof typeof actions) => void;
  onSelect?: (id: string) => void;
  onPosition?: (value: Position) => void;
};

function Areas({ slot, props }: { slot: MonitorSlot; props: Props }) {
  const { active } = slot;
  const state = useCommands(active.widget_id, active.view.last_focus, props);
  usePosition(state.root, active.view, props.onPosition);

  const { selected, members } = active.view;
  const { onEvidence } = props;
  const label = instrumentLabel(selected);
  const evidence = useId();
  const shared = slot.state.window;
  const window = props.chartWindow;
  const local = window && (window.start !== shared.start || window.end !== shared.end);
  const effective = props.evidenceWindow ?? window;
  const evidenceDates = local && effective && (
    <small className="monitor-window-label">
      {" · "}
      {effective.start === shared.start && effective.end === shared.end
        ? "Shared"
        : "Chart"}{" "}
      {effective.start} – {effective.end}
    </small>
  );
  const rows =
    props.rows ??
    (props.pendingIds ?? members).map((id) => ({
      id,
      group: "",
      name: "—",
      unit: "—",
      last: "—",
      previous: "—",
      window: "—",
      date: "—",
    }));
  return (
    <section
      ref={state.root}
      className="monitor-surface"
      style={arrangement(active.view.desktop)}
      aria-label={active.role}
      data-role={active.role}
      data-focus={state.focused}
      onFocus={state.remember}
      onKeyDown={state.keys}
    >
      <header className="monitor-controls">
        {props.controls ?? (
          <Strip
            actions={props}
            value={slot.state.window}
            toggle={state.toggle}
            focused={!!state.focused}
            selected={selected}
            open={state.show}
          />
        )}
      </header>
      <div className="monitor-selection">
        <span>Selected · {label}</span>
        <a href={`#${evidence}`}>Evidence ↓</a>
      </div>
      <Panel area="monitor">
        <h2>01 {props.market?.watchlistTitle ?? `${active.role} watchlist`}</h2>
        <Watchlist
          rowExplore={props.rowExplore}
          rows={rows}
          selected={selected}
          onSelect={
            props.onSelect
              ? (id) => {
                  props.onSelect?.(id);
                  state.inspect();
                }
              : undefined
          }
        />
      </Panel>
      <Panel area="history">
        <div className="monitor-history-heading">
          <h2>
            02{" "}
            {typeof props.market?.heading === "string"
              ? props.market.heading
              : `History · ${label}`}
          </h2>
          {props.rangeControls}
        </div>
        <div className="monitor-body">{props.history}</div>
      </Panel>
      <Panel area="source">
        <h2>03 Source observations{evidenceDates}</h2>
        <div className="monitor-body">
          {props.source ?? <SourceTable sources={props.sources ?? []} />}
        </div>
      </Panel>
      <Panel area="context">
        <h2>04 {props.market?.contextTitle ?? "Context"}</h2>
        <div className="monitor-body">
          <MonitorFollowTarget />
          {props.reporting}
          {typeof props.market?.heading === "string" ? null : props.market?.heading}
          {props.market?.detail && <div>{props.market.detail}</div>}
          {local && (
            <div className="monitor-range-note">
              Shared {shared.start} – {shared.end}
            </div>
          )}
          {props.market?.context ?? props.context}
        </div>
      </Panel>
      <Panel area="verify" id={evidence}>
        <h2>
          05 Verify · {props.verifyLabel ?? label}
          {evidenceDates}
        </h2>
        <div className="monitor-body">{props.verify}</div>
        <div className="monitor-actions">
          {(Object.keys(actions) as (keyof typeof actions)[]).map((key, i) => (
            <button
              type="button"
              key={key}
              disabled={!onEvidence}
              onClick={() => onEvidence?.(key)}
            >
              [{i + 1}] {actions[key]}
            </button>
          ))}
        </div>
      </Panel>
      <footer>{props.market?.footer ?? props.footer}</footer>
      <div role="status" className="monitor-announcement" aria-atomic="true">
        {announcement(props.rows, selected)}
      </div>
      {state.overlay && (
        <Popover
          name={state.overlay}
          actions={props}
          value={slot.state.window}
          close={state.close}
        />
      )}
    </section>
  );
}

export function Surface(props: Props) {
  const slot = useContext(SlotContext);
  const monitor = useMonitorFollow(props.instanceId);
  if (!slot || slot.active.widget_id !== props.instanceId) return <RepairMonitor />;
  return (
    <MonitorFollowContext.Provider value={monitor}>
      <JourneyHost key={props.instanceId}>
        <Areas
          slot={slot}
          props={props.market ? { ...props, rows: props.market.rows } : props}
        />
      </JourneyHost>
    </MonitorFollowContext.Provider>
  );
}
function announcement(rows: Props["rows"], selected: string | null) {
  const row = rows?.find((item) => item.id === selected);
  return row
    ? [instrumentLabel(row.id), row.name, row.date, row.unit, row.last].join(" · ")
    : "";
}

function Panel({
  area,
  id,
  children,
}: {
  area: string;
  id?: string;
  children: ReactNode;
}) {
  return (
    <section
      // biome-ignore lint/a11y/noNoninteractiveTabindex: Each panel is a keyboard target for focus mode and Verify commands.
      tabIndex={0}
      data-area={area}
      id={id}
      aria-label={area === "monitor" ? "Watchlist" : area}
    >
      {children}
    </section>
  );
}
