import {
  createContext,
  type FocusEvent,
  type KeyboardEvent,
  useContext,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import type { Overlay } from "./Controls";
import { command, type Evidence, rowKey } from "./keys";

type Target = { area: string; row?: string; name?: string };
export const FocusContext = createContext<object | null>(null);
// The keyed Workspace tab provider unmounts the grid on every route change.
const tabs = new WeakMap<object, Map<string, Target>>();

function locate(root: HTMLElement, target: Target) {
  const panel = root.querySelector<HTMLElement>(`[data-area="${target.area}"]`);
  if (!panel) return;
  return (
    Array.from(panel.querySelectorAll("button")).find((el) =>
      target.row
        ? el.dataset.row === target.row
        : target.name && el.textContent === target.name,
    ) ?? panel
  );
}

function saveScroll(root: HTMLElement) {
  const offsets = [root, ...root.querySelectorAll(".monitor-body,.monitor-table")].map(
    (node) => ({ node, left: node.scrollLeft, top: node.scrollTop }),
  );
  return () => {
    for (const { node, left, top } of offsets) {
      node.scrollLeft = left;
      node.scrollTop = top;
    }
  };
}

export function usePanel(id: string, lastRow: string | null) {
  const dashboard = useContext(FocusContext);
  const target = useRef<Target>({ area: "monitor" });
  const root = useRef<HTMLElement>(null);
  const restore = useRef<() => void>(undefined);
  const [focused, focus] = useState<string>();
  useLayoutEffect(() => {
    const saved =
      (dashboard && tabs.get(dashboard)?.get(id)) ??
      (lastRow ? { area: "monitor", row: lastRow } : undefined);
    if (saved && root.current && document.activeElement === document.body)
      locate(root.current, saved)?.focus();
  }, [id, dashboard, lastRow]);
  useLayoutEffect(() => {
    if (!root.current) return;
    if (focused)
      locate(
        root.current,
        target.current.area === focused ? target.current : { area: focused },
      )?.focus();
    else if (restore.current) {
      restore.current();
      restore.current = undefined;
    }
  }, [focused]);
  function remember(event: FocusEvent) {
    const el = event.target as HTMLElement;
    const area = el.closest<HTMLElement>("[data-area]")?.dataset.area;
    if (!area) return;
    target.current = {
      area,
      row: el.dataset.row,
      name: el.closest(".monitor-actions") ? (el.textContent ?? undefined) : undefined,
    };
    if (dashboard) {
      const memory = tabs.get(dashboard) ?? new Map<string, Target>();
      memory.set(id, target.current);
      tabs.set(dashboard, memory);
    }
  }
  function toggle() {
    if (focused) return focus(undefined);
    const el = root.current!;
    const previous = target.current;
    const reset = saveScroll(el);
    restore.current = () => {
      locate(el, previous)?.focus({ preventScroll: true });
      reset();
    };
    focus(previous.area);
  }
  function inspect() {
    if (focused) focus("verify");
    else root.current?.querySelector<HTMLElement>('[data-area="verify"]')?.focus();
  }
  return { root, remember, toggle, focused, inspect };
}

export function useCommands(
  id: string,
  lastRow: string | null,
  actions: {
    onEvidence?: (kind: Evidence) => void;
    onRefresh?: () => void;
    onCompare?: (id: string) => void;
  },
) {
  const panel = usePanel(id, lastRow);
  const [overlay, open] = useState<Overlay>();
  const previous = useRef<HTMLElement | null>(null);
  function show(name: Overlay) {
    previous.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    open(name);
  }
  function close() {
    open(undefined);
  }
  useLayoutEffect(() => {
    if (!overlay) {
      previous.current?.focus();
      previous.current = null;
    }
  }, [overlay]);
  function keys(event: KeyboardEvent) {
    const key = command(event);
    if (!key || overlay || !event.currentTarget.contains(event.target as Node)) return;
    const el = event.target as HTMLElement;
    const verify = el.closest('[data-area="verify"]');
    if (key === "/") show("search");
    else if (key === "?") show("help");
    else if (key.toLowerCase() === "r" && actions.onRefresh) actions.onRefresh();
    else if (key.toLowerCase() === "f" || (key === "Escape" && panel.focused))
      panel.toggle();
    else if (verify && actions.onEvidence && /^[123]$/.test(key))
      actions.onEvidence((["source", "method", "checks"] as const)[Number(key) - 1]);
    else return rowKey(event, actions.onCompare);
    event.preventDefault();
  }
  return { ...panel, keys, overlay, show, close };
}
