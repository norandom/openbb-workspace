import { createContext, type ReactNode, useContext, useId } from "react";
import type { MonitorSlot } from "~/lib/monitor/slot";
import {
  instrumentLabel,
  type MonitorRow,
  type SourceRow,
  SourceTable,
  Watchlist,
} from "./Tables";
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

const actions = { source: "Source rows", method: "Method", checks: "Checks" } as const;
type Props = {
  instanceId: string;
  rows?: readonly MonitorRow[];
  sources?: readonly SourceRow[];
  controls?: ReactNode;
  history?: ReactNode;
  context?: ReactNode;
  verify?: ReactNode;
  footer?: ReactNode;
  onEvidence?: (kind: keyof typeof actions) => void;
  onSelect?: (id: string) => void;
};

function Strip({ window }: { window: MonitorSlot["state"]["window"] }) {
  return (
    <>
      <button type="button" disabled>
        › Find instrument or series
      </button>
      <span>
        {window.start} – {window.end}
      </span>
      <span>
        AS OF {window.cutoff} {window.zone}
      </span>
      <span>No snapshot</span>
      <button type="button" disabled>
        Refresh
      </button>
      <button type="button" disabled>
        Focus
      </button>
      <button type="button" disabled>
        Keys
      </button>
    </>
  );
}

function Areas({ slot, props }: { slot: MonitorSlot; props: Props }) {
  const { active } = slot;
  const { selected, members } = active.view;
  const { onEvidence } = props;
  const label = instrumentLabel(selected);
  const evidence = useId();
  const rows =
    props.rows ??
    members.map((id) => ({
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
    <>
      <header className="monitor-controls">
        {props.controls ?? <Strip window={slot.state.window} />}
      </header>
      <div className="monitor-selection">
        <span>Selected · {label}</span>
        <a href={`#${evidence}`}>Evidence ↓</a>
      </div>
      <section data-area="monitor">
        <h2>01 {active.role} watchlist</h2>
        <Watchlist rows={rows} selected={selected} onSelect={props.onSelect} />
      </section>
      <section data-area="history">
        <h2>02 History · {label}</h2>
        <div className="monitor-body">{props.history}</div>
      </section>
      <section data-area="source">
        <h2>03 Source observations</h2>
        <div className="monitor-body">
          <SourceTable sources={props.sources ?? []} />
        </div>
      </section>
      <section data-area="context">
        <h2>04 Context</h2>
        <div className="monitor-body">{props.context}</div>
      </section>
      <section data-area="verify" id={evidence} tabIndex={-1}>
        <h2>05 Verify · {label}</h2>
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
      </section>
      <footer>{props.footer}</footer>
    </>
  );
}

export function Surface(props: Props) {
  const slot = useContext(SlotContext);
  if (!slot || slot.active.widget_id !== props.instanceId) return <RepairMonitor />;
  return (
    <section
      className="monitor-surface"
      aria-label={slot.active.role}
      data-role={slot.active.role}
    >
      <Areas slot={slot} props={props} />
    </section>
  );
}
