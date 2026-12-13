import { type KeyboardEvent, useLayoutEffect, useRef } from "react";
import { createPortal } from "react-dom";
import type { ResearchAccess } from "~/lib/exploration/research";
import type { SelectionView } from "~/lib/exploration/selection";
import { ResearchContext } from "./ExploreResearch";
import { ExploreTable } from "./ExploreTable";
import { useExploreAccess } from "./useExploreAccess";

import "./explore.css";

export interface ExploreProps {
  selection: SelectionView;
  research?: ResearchAccess;
  title: string;
  cutoff: string;
  benchmark?: string;
  onClose: () => void;
  returnFocus?: HTMLElement | null;
}

function isolateShortcuts(event: KeyboardEvent<HTMLDialogElement>) {
  event.stopPropagation();
  if ((event.ctrlKey || event.metaKey) && ["s", "p"].includes(event.key.toLowerCase()))
    event.preventDefault();
}

export function Explore(props: ExploreProps) {
  const allowed = useExploreAccess(props.research, props.onClose);
  return allowed ? <ExploreDialog {...props} /> : null;
}

function ExploreDialog({
  research,
  selection,
  title,
  cutoff,
  benchmark,
  onClose,
  returnFocus,
}: ExploreProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const opener = useRef(returnFocus ?? document.activeElement);
  useLayoutEffect(() => {
    const element = dialog.current;
    if (!element) return;
    element.showModal();
    // A window-targeted shortcut can bypass the dialog when a focused editor control unmounts.
    function guardBackground(event: globalThis.KeyboardEvent) {
      if (event.target instanceof Node && element?.contains(event.target)) return;
      event.stopImmediatePropagation();
      if (event.ctrlKey || event.metaKey) event.preventDefault();
    }
    window.addEventListener("keydown", guardBackground, true);
    return () => {
      window.removeEventListener("keydown", guardBackground, true);
      element.close();
      if (opener.current instanceof HTMLElement && opener.current.isConnected)
        opener.current.focus({ preventScroll: true });
    };
  }, []);
  return createPortal(
    <dialog
      ref={dialog}
      aria-label={title}
      data-theme="exploration"
      className="qopenbb-explore fixed inset-0 m-0 h-dvh w-screen max-h-none max-w-none bg-surface-card text-ds-text-heading"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onKeyDown={isolateShortcuts}
      onKeyUp={(event) => event.stopPropagation()}
      onClick={(event) => event.stopPropagation()}
      onPointerDown={(event) => event.stopPropagation()}
    >
      <div className="explore-shell">
        <header className="explore-heading">
          <button type="button" onClick={onClose}>
            Return
          </button>
          <h2>{title}</h2>
          <span>Cutoff {cutoff}</span>
          {benchmark && <span>Benchmark {benchmark}</span>}
        </header>
        <ResearchContext.Provider
          value={research && { ...research, cutoff, benchmark }}
        >
          <ExploreTable selection={selection} />
        </ResearchContext.Provider>
      </div>
    </dialog>,
    document.getElementById("workarea") ?? document.body,
  );
}
