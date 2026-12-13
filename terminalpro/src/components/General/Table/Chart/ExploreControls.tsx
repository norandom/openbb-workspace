import { createContext, type RefObject, useContext, useRef } from "react";
import { useResizeObserver } from "usehooks-ts";
import type { EChartsHostHandle } from "./echarts/EChartsHost";
import type { NavigatorCommand } from "./echarts/navigatorCommand";

export const ExplorePanelContext = createContext<{
  focused: boolean;
  toggleFocus: () => void;
  focusTable: () => void;
} | null>(null);

const commands: readonly [NavigatorCommand, string][] = [
  ["in", "Zoom in"],
  ["out", "Zoom out"],
  ["left", "Pan left"],
  ["right", "Pan right"],
  ["reset", "Reset zoom"],
];

export function ExploreControls({
  host,
  enabled,
}: {
  host: RefObject<EChartsHostHandle | null>;
  enabled: boolean;
}) {
  const panels = useContext(ExplorePanelContext);
  const toolbar = useRef<HTMLDivElement>(null);
  const { width } = useResizeObserver({ ref: toolbar, box: "border-box" });
  const compact = width !== undefined && width < 600;
  if (!panels) return null;
  const buttons = commands.map(([command, label]) => (
    <button
      type="button"
      key={command}
      disabled={!enabled}
      onClick={() => host.current?.navigate(command)}
    >
      {label}
    </button>
  ));
  return (
    <div
      ref={toolbar}
      role="group"
      aria-label="Chart controls"
      className="explore-controls"
    >
      <button type="button" aria-pressed={panels.focused} onClick={panels.toggleFocus}>
        Focus chart
      </button>
      {compact ? (
        <details>
          <summary>Navigate chart</summary>
          <div>{buttons}</div>
        </details>
      ) : (
        buttons
      )}
      <button type="button" onClick={panels.focusTable}>
        Source table
      </button>
    </div>
  );
}
