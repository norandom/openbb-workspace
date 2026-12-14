import { useLayoutEffect, useRef, type RefObject } from "react";
import { breadcrumbs, childrenOf } from "~/lib/exploration/journey/history";
import type { Step } from "~/lib/exploration/journey/types";
import type { JourneyWorkspace } from "./JourneyWorkspace";

export function JourneyNavigation({
  workspace,
  title,
  change,
}: {
  workspace: JourneyWorkspace;
  title: (s: Step) => string;
  change: () => void;
}) {
  const { tree, step, navigate } = workspace;
  const go = (...args: Parameters<typeof navigate>) => {
    navigate(...args);
    change();
  };
  return (
    <nav aria-label="Investigation history">
      <button disabled={!step.parentId} onClick={() => go("back")}>
        Back
      </button>
      <button disabled={!step.preferredChildId} onClick={() => go("forward")}>
        Forward
      </button>
      <ol aria-label="Breadcrumbs">
        {breadcrumbs(tree).map((s) => (
          <li key={s.id}>
            <button
              aria-current={s.id === step.id ? "page" : undefined}
              disabled={s.id === step.id}
              onClick={() => go("breadcrumb", s.id)}
            >
              {title(s)}
            </button>
          </li>
        ))}
      </ol>
      {step.parentId &&
        childrenOf(tree, step.parentId)
          .filter((s) => s.id !== step.id)
          .map((s) => (
            <button key={s.id} onClick={() => go("sibling", s.id)}>
              Switch to {title(s)}
            </button>
          ))}
      {childrenOf(tree, step.id).map((s) => (
        <button key={s.id} onClick={() => go("child", s.id)}>
          Revisit {title(s)}
        </button>
      ))}
    </nav>
  );
}

function focusKey(el: Element) {
  if (el.closest("nav, header")) return "";
  const cell = el.closest('[role="gridcell"][col-id]');
  if (cell) {
    const grid = cell.closest('[role="grid"],[role="treegrid"]');
    const scope =
      grid?.closest("[data-journey-grid],section[aria-label]") ??
      grid?.closest("dialog");
    const row = cell.closest("[row-id]")?.getAttribute("row-id");
    if (grid && scope && row != null) {
      const grids = [...scope.querySelectorAll('[role="grid"],[role="treegrid"]')];
      return JSON.stringify([
        "gridcell",
        scope.getAttribute("data-journey-grid") ?? scope.getAttribute("aria-label"),
        grids.indexOf(grid),
        row,
        cell.getAttribute("col-id"),
      ]);
    }
  }
  return (
    el.getAttribute("aria-label") ||
    el.closest("label")?.textContent?.trim() ||
    el.closest("[row-id]")?.getAttribute("row-id") ||
    el.textContent?.trim() ||
    ""
  );
}
export function useJourneyLocation(
  workspace: JourneyWorkspace,
  panel: RefObject<HTMLDialogElement>,
  minimized: boolean,
  edition?: string,
) {
  const last = useRef("");
  const { step, location } = workspace;
  useLayoutEffect(() => {
    const el = panel.current;
    if (!el || minimized) return;
    el.showModal();
    return () => el.close();
  }, [minimized, panel]);
  useLayoutEffect(() => {
    const el = panel.current;
    if (!el || minimized) return;
    last.current = "";
    const target = step.snapshot.focus;
    const controls =
      'button:not([disabled]), input, select, [tabindex], [role="gridcell"]';
    const scroll = () => {
      el.scrollTop = step.snapshot.scroll.top;
      el.scrollLeft = step.snapshot.scroll.left;
    };
    const restore = () => {
      if (target.kind === "heading") return false;
      const match = [...el.querySelectorAll<HTMLElement>(controls)].find(
        (v) => focusKey(v) === target.key,
      );
      if (match) {
        scroll();
        match.focus({ preventScroll: true });
      }
      return !!match;
    };
    scroll();
    const observer = new MutationObserver(() => {
      if (restore()) observer.disconnect();
    });
    if (!restore()) {
      (
        el.querySelector<HTMLElement>('input[type="search"]') ?? el.querySelector("h2")
      )?.focus();
      if (target.kind !== "heading")
        observer.observe(el, { childList: true, subtree: true });
    }
    function focused(event: FocusEvent) {
      if (!(event.target instanceof HTMLElement)) return;
      const key = focusKey(event.target);
      if (key) last.current = key;
    }
    el.addEventListener("focusin", focused);
    location.current = () => ({
      scroll: { top: el.scrollTop, left: el.scrollLeft },
      focus: last.current
        ? { kind: "control", key: last.current }
        : step.snapshot.focus,
    });
    return () => {
      observer.disconnect();
      el.removeEventListener("focusin", focused);
      location.current = undefined;
    };
  }, [step.id, minimized, panel, location, edition]);
}
