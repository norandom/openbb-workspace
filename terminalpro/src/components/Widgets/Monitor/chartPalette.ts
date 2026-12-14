import { useMemo, useSyncExternalStore } from "react";

function subscribe(onChange: () => void) {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["class"],
  });
  return () => observer.disconnect();
}

const isDark = () => document.documentElement.classList.contains("dark");

export function readChartPalette() {
  const style = getComputedStyle(document.documentElement);
  const role = (name: string) => style.getPropertyValue(`--workspace-${name}`).trim();
  return {
    stage: role("stage"),
    evidence: role("evidence"),
    label: role("secondary-text"),
    divider: role("divider"),
    boundary: role("control-boundary"),
    tooltip: {
      backgroundColor: role("panel"),
      borderColor: role("control-boundary"),
      textStyle: { color: role("text") },
    },
  };
}

export function useChartPalette() {
  const dark = useSyncExternalStore(subscribe, isDark);
  // Canvas marks need resolved CSS colors each time Workspace switches appearance.
  return useMemo(readChartPalette, [dark]);
}
