import { Button } from "~/components/ds/atoms/Button";
import { useLayoutEffect, useRef, type RefObject } from "react";
import { breadcrumbs, childrenOf } from "~/lib/exploration/journey/history";
import type { Step } from "~/lib/exploration/journey/types";
import type { JourneyWorkspace } from "./JourneyWorkspace";

export function JourneyNavigation({
  workspace,
  title,
  subject,
  change,
}: {
  workspace: JourneyWorkspace;
  title: (s: Step) => string;
  subject?: string;
  change: () => void;
}) {
  const { tree, step, navigate } = workspace;
  const go = (...args: Parameters<typeof navigate>) => {
    navigate(...args);
    change();
  };
  return (
    <nav aria-label="Investigation history">
      <Button
        size="xs"
        variant="ghost"
        disabled={!step.parentId}
        onClick={() => go("back")}
      >
        Back
      </Button>
      <Button
        size="xs"
        variant="ghost"
        disabled={!step.preferredChildId}
        onClick={() => go("forward")}
      >
        Forward
      </Button>
      <ol aria-label="Breadcrumbs">
        {breadcrumbs(tree).flatMap((s, index) => {
          const label = title(s);
          const parts = !index && subject ? [label, subject] : [label];
          return parts.map((part, i) => (
            <li key={s.id + i}>
              <button
                aria-current={
                  s.id === step.id && i === parts.length - 1 ? "page" : undefined
                }
                disabled={s.id === step.id}
                onClick={() => go("breadcrumb", s.id)}
              >
                {part}
              </button>
            </li>
          ));
        })}
      </ol>
      <BranchSelector workspace={workspace} title={title} go={go} />
    </nav>
  );
}

function BranchSelector({
  workspace,
  title,
  go,
}: {
  workspace: JourneyWorkspace;
  title: (step: Step) => string;
  go: JourneyWorkspace["navigate"];
}) {
  const { step, tree } = workspace;
  const siblings = step.parentId ? childrenOf(tree, step.parentId) : [];
  const children = childrenOf(tree, step.id);
  if (!children.length && siblings.length < 2) return null;
  return (
    <label className="qopenbb-journey-branches">
      Branches
      <select
        value={step.id}
        onChange={(event) => {
          const id = event.target.value;
          go(children.some((child) => child.id === id) ? "child" : "sibling", id);
        }}
      >
        <option value={step.id}>{title(step)}</option>
        {[...siblings.filter((s) => s.id !== step.id), ...children].map((s) => (
          <option value={s.id} key={s.id}>
            {title(s)}
          </option>
        ))}
      </select>
    </label>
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
    if (el.classList.contains("qopenbb-journey-workarea")) {
      const area = el.parentElement;
      const scroll = area && { top: area.scrollTop, left: area.scrollLeft };
      if (area?.id === "workarea") {
        area.scrollTop = 0;
        area.scrollLeft = 0;
      }
      const covered = [...(area?.id === "workarea" ? area.children : [])].filter(
        (item): item is HTMLElement =>
          item instanceof HTMLElement && item !== el && !item.inert,
      );
      for (const child of covered) child.inert = true;
      return () => {
        for (const child of covered) child.inert = false;
        if (area?.id === "workarea" && scroll) {
          area.scrollTop = scroll.top;
          area.scrollLeft = scroll.left;
        }
      };
    }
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
