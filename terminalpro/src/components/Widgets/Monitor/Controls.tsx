import {
  type KeyboardEvent,
  type ReactNode,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import type { z } from "zod";
import type { candidate } from "~/lib/monitor/evidence";
import { type SavedMonitor, savedMonitor } from "~/lib/monitor/saved";
import { command, move } from "./keys";

type Candidate = z.infer<typeof candidate>;
type WindowValue = SavedMonitor["window"];
export type Controls = {
  onSearch?: (query: string) => Promise<readonly Candidate[]>;
  onAdd?: (choice: Candidate) => void;
  onWindow?: (window: WindowValue) => void;
  onRefresh?: () => void;
  onCompare?: (id: string) => void;
  freshness?: ReactNode;
};
export type Overlay = "search" | "help" | "window";

function identity(item: Candidate) {
  if (item.kind !== "listing")
    return [item.provider, item.identifier, item.kind, item.key].join(" · ");
  return [
    item.ticker,
    item.issuer,
    item.exchange,
    item.currency,
    item.instrument_type,
    item.share_class,
    item.provider,
    item.identifier,
  ]
    .map((field) => (typeof field === "string" ? field : field.reason))
    .join(" · ");
}
function Search({
  actions: { onSearch, onAdd },
  close,
}: {
  actions: Controls;
  close: () => void;
}) {
  const [matches, setMatches] = useState<readonly Candidate[]>([]);
  const [choice, choose] = useState<Candidate>();
  const [message, setMessage] = useState(onSearch ? "" : "Search unavailable");
  const revision = useRef(0);
  async function search(query: string) {
    const current = ++revision.current;
    choose(undefined);
    setMatches([]);
    setMessage(query ? "Searching…" : "");
    if (!query || !onSearch) return;
    try {
      const results = await onSearch(query);
      if (current !== revision.current) return;
      setMatches(results);
      setMessage(results.length ? "" : "No matches");
    } catch {
      if (current === revision.current) setMessage("Search failed. Try again.");
    }
  }
  function add() {
    if (choice && onAdd) {
      onAdd(choice);
      close();
    }
  }
  function keys(event: KeyboardEvent) {
    const key = command(event, true);
    if (event.target instanceof HTMLInputElement) {
      if (key === "ArrowDown" || key === "ArrowUp") {
        const buttons =
          event.currentTarget.querySelectorAll<HTMLButtonElement>("[data-match]");
        if (buttons.length) {
          event.preventDefault();
          buttons[key === "ArrowDown" ? 0 : buttons.length - 1].focus();
        }
      }
      return;
    }
    if (key === "ArrowDown" || key === "ArrowUp")
      move(event, "[data-match]", key === "ArrowDown" ? 1 : -1);
    if (key === "Enter" && event.target instanceof HTMLButtonElement) {
      event.preventDefault();
      event.target.click();
    }
    if (key === "+" && choice) {
      event.preventDefault();
      add();
    }
  }
  return (
    <div onKeyDown={keys} role="group" aria-label="Instrument search">
      <label>
        Name or ticker
        <input
          type="search"
          disabled={!onSearch}
          onChange={(e) => void search(e.target.value.trim())}
        />
      </label>
      <div role="status">{message}</div>
      {matches.map((item) => (
        <button
          type="button"
          key={item.key}
          data-match=""
          aria-pressed={choice === item}
          onClick={() => choose(item)}
        >
          {identity(item)}
        </button>
      ))}
      <button type="button" disabled={!choice || !onAdd} onClick={add}>
        + Add row
      </button>
    </div>
  );
}
function WindowEditor({
  value,
  apply,
  close,
}: {
  value: WindowValue;
  apply: Controls["onWindow"];
  close: () => void;
}) {
  const [error, setError] = useState(false);
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        const result = savedMonitor.shape.window.safeParse(
          Object.fromEntries(new FormData(event.currentTarget)),
        );
        if (!result.success) return setError(true);
        apply?.(result.data);
        close();
      }}
    >
      {(["start", "end", "cutoff", "zone"] as const).map((field) => (
        <label key={field}>
          {
            {
              start: "Start",
              end: "End",
              cutoff: "As of (ISO time with offset)",
              zone: "Zone",
            }[field]
          }
          <input
            type={field === "start" || field === "end" ? "date" : "text"}
            required
            name={field}
            defaultValue={value[field]}
          />
        </label>
      ))}
      {error && <p role="alert">Check date order, cutoff with offset and time zone.</p>}
      <button type="submit" disabled={!apply}>
        Apply
      </button>
    </form>
  );
}

export function Dialog({
  close,
  title,
  children,
}: {
  close: () => void;
  title: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    dialog.querySelector<HTMLElement>("input:enabled,button:enabled")?.focus();
    return () => dialog.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (command(e, true) === "Escape") {
          e.preventDefault();
          close();
        }
      }}
    >
      <h2>{title}</h2>
      {children}
      <button type="button" onClick={close}>
        Close
      </button>
    </dialog>
  );
}

export function Strip({
  actions,
  value,
  toggle,
  focused,
  selected,
  open,
}: {
  actions: Controls;
  value: WindowValue;
  toggle: () => void;
  focused: boolean;
  selected: string | null;
  open: (name: Overlay) => void;
}) {
  return (
    <>
      <button type="button" onClick={() => open("search")}>
        › Find instrument or series
      </button>
      <button
        type="button"
        aria-label="Edit window"
        onClick={() => open("window")}
        disabled={!actions.onWindow}
      >
        <span>
          {value.start} – {value.end}
        </span>{" "}
        <span>
          AS OF {value.cutoff} {value.zone}
        </span>
      </button>
      <span>{actions.freshness ?? "No snapshot"}</span>
      <button
        type="button"
        disabled={!selected || !actions.onCompare}
        onClick={() => selected && actions.onCompare?.(selected)}
      >
        Compare
      </button>
      <button
        type="button"
        disabled={!actions.onRefresh}
        onClick={() => actions.onRefresh?.()}
      >
        Refresh
      </button>
      <button type="button" onClick={toggle}>
        {focused ? "Restore" : "Focus"}
      </button>
      <button type="button" onClick={() => open("help")}>
        Keys
      </button>
    </>
  );
}

export function Popover({
  name,
  close,
  actions,
  value,
}: {
  name: Overlay;
  close: () => void;
  actions: Controls;
  value: WindowValue;
}) {
  return (
    <Dialog
      title={
        {
          help: "Keyboard shortcuts",
          search: "Find instrument or series",
          window: "Edit window",
        }[name]
      }
      close={close}
    >
      {name === "search" ? (
        <Search actions={actions} close={close} />
      ) : name === "window" ? (
        <WindowEditor apply={actions.onWindow} value={value} close={close} />
      ) : (
        <>
          <p>Tabs · Left or Right to move, Enter to activate.</p>
          <p>/ Search · Up or Down to move, Enter to confirm, + to add.</p>
          <p>Rows · Up or Down to move, Enter for evidence, Shift+Enter to compare.</p>
          <p>Verify · 1 Source rows, 2 Method, 3 Checks.</p>
          <p>R Refresh · F Focus or restore · Escape Close or restore · ? Help</p>
        </>
      )}
    </Dialog>
  );
}
