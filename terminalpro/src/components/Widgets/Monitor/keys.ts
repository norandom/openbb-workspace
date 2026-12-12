import type { KeyboardEvent } from "react";

export function command(event: KeyboardEvent, editing = false) {
  const native = event.nativeEvent;
  const target = event.target;
  if (
    !(target instanceof HTMLElement) ||
    event.defaultPrevented ||
    native.isComposing ||
    native.keyCode === 229 ||
    event.metaKey ||
    event.ctrlKey ||
    event.altKey ||
    (native.repeat && !event.key.startsWith("Arrow"))
  )
    return;
  if (
    !editing &&
    target.closest(
      'input,textarea,select,[contenteditable]:not([contenteditable="false"]),[role=textbox],[role=combobox],[role=slider],[role=spinbutton]',
    )
  )
    return;
  if (event.shiftKey && !["?", "+", "Enter", "R", "F"].includes(event.key)) return;
  return event.key;
}

export function move(event: KeyboardEvent, selector: string, direction: number) {
  const items = Array.from(event.currentTarget.querySelectorAll<HTMLElement>(selector));
  const i = items.indexOf(event.target as HTMLElement);
  if (!items.length || i < 0) return;
  event.preventDefault();
  items[(i + items.length + direction) % items.length].focus();
}

export function navigate(event: KeyboardEvent) {
  const key = command(event);
  const tabs = 'div[class~="group/widget"] > button';
  if (key === "ArrowLeft" || key === "ArrowRight")
    move(event, tabs, key === "ArrowLeft" ? -1 : 1);
  // Native button activation routes through NavigationBar.
}

export type Evidence = "source" | "method" | "checks";
export const actions = {
  source: "Source rows",
  method: "Method",
  checks: "Checks",
} as const;

export function rowKey(event: KeyboardEvent, compare?: (id: string) => void) {
  const key = command(event);
  const row = event.target as HTMLButtonElement;
  if (!key || !row.dataset.row) return;
  if (key === "ArrowDown" || key === "ArrowUp")
    move(event, "[data-row]", key === "ArrowDown" ? 1 : -1);
  if (key === "Enter") {
    event.preventDefault();
    if (event.shiftKey) compare?.(row.dataset.row);
    else row.click();
  }
}
