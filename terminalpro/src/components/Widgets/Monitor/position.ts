import { type CSSProperties, type RefObject, useLayoutEffect, useRef } from "react";
import type { MonitorSlot } from "~/lib/monitor/slot";

type View = MonitorSlot["active"]["view"];
export type Position = Partial<Pick<View, "last_focus" | "scroll_anchor">>;

export function arrangement({
  left_percent: left,
  upper_percent: upper,
}: View["desktop"]) {
  // At the default 64% split, history and context share the space left
  // after the fixed source rows in the original 270:218 proportion.
  return {
    "--monitor-left": `${left}fr`,
    "--monitor-right": `${100 - left}fr`,
    "--monitor-history": `${(270 * upper) / 64}fr`,
    "--monitor-lower": `${(218 * (100 - upper)) / 36}fr`,
  } as CSSProperties;
}

function top(table: HTMLElement) {
  return (
    table.getBoundingClientRect().top +
    (table.querySelector("thead")?.offsetHeight ?? 0)
  );
}
export function usePosition(
  root: RefObject<HTMLElement | null>,
  view: View,
  save?: (value: Position) => void,
) {
  const { scroll_anchor, last_focus } = view;
  const initial = useRef(scroll_anchor);
  useLayoutEffect(() => {
    const table = root.current?.querySelector<HTMLElement>(".monitor-table");
    if (!table || !initial.current) return;
    const row = Array.from(table.querySelectorAll<HTMLElement>("[data-row]")).find(
      (el) => el.dataset.row === initial.current,
    );
    if (row) table.scrollTop += row.getBoundingClientRect().top - top(table);
  }, [root]);
  useLayoutEffect(() => {
    const table = root.current?.querySelector<HTMLElement>(".monitor-table");
    if (!table || !save) return;
    const scroll = () => {
      const edge = top(table);
      const row = Array.from(table.querySelectorAll<HTMLElement>("[data-row]")).find(
        (el) => el.getBoundingClientRect().bottom > edge,
      );
      const anchor = row?.dataset.row;
      if (anchor && anchor !== scroll_anchor) save({ scroll_anchor: anchor });
    };
    const focus = (event: FocusEvent) => {
      const key = (event.target as HTMLElement).dataset.row;
      if (key && key !== last_focus) save({ last_focus: key });
    };
    table.addEventListener("scroll", scroll);
    table.addEventListener("focusin", focus);
    return () => {
      table.removeEventListener("scroll", scroll);
      table.removeEventListener("focusin", focus);
    };
  }, [root, save, scroll_anchor, last_focus]);
}
