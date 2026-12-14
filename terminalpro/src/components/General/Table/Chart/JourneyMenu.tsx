import { useLayoutEffect, useRef, useState } from "react";
import type { createTransfer } from "~/lib/exploration/journey/transfer";
import type {
  Choice,
  ConfirmedPlan,
  Definition,
  Selection,
} from "~/lib/exploration/journey/types";
import { JourneyPreview } from "./JourneyPreview";

export type Planner = ReturnType<typeof createTransfer>;
type Props = {
  source: Selection;
  initial?: Choice["destination"];
  transfer: Planner;
  catalog: readonly Definition[];
  confirm: (plan: ConfirmedPlan) => void;
  cancel: () => void;
};

export function JourneyMenu({
  source,
  transfer,
  catalog,
  confirm,
  cancel,
  initial,
}: Props) {
  const [query, search] = useState("");
  const [choice, choose] = useState<Choice | undefined>(() =>
    transfer.discover(source).find((c) => c.destination === initial),
  );
  const input = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => {
    if (!choice) input.current?.focus();
  }, [choice]);
  const available = transfer.discover(source);
  const choices = available.filter((c) =>
    [c.title, c.destination.replaceAll("_", " ")].some((s) =>
      s.toLowerCase().includes(query.trim().toLowerCase()),
    ),
  );
  const selected =
    choice && available.find((c) => c.destination === choice.destination);
  if (choice && selected && !selected.unavailableReason)
    return (
      <JourneyPreview
        key={choice.destination}
        choice={choice}
        source={source}
        transfer={transfer}
        definition={catalog.find((d) => d.id === choice.destination)}
        confirm={confirm}
        back={() => choose(undefined)}
        cancel={cancel}
      />
    );
  return (
    <section aria-label="Related analyses">
      <label>
        Search destinations
        <input
          ref={input}
          type="search"
          value={query}
          onChange={(e) => search(e.target.value)}
          onKeyDown={(e) => {
            if (
              e.key === "Enter" &&
              choices.length === 1 &&
              !choices[0].unavailableReason
            ) {
              e.preventDefault();
              choose(choices[0]);
            }
          }}
        />
      </label>
      {choice && (
        <p role="status">
          {selected?.unavailableReason ?? "This destination is no longer available."}
        </p>
      )}
      <ul>
        {choices.map((c) => (
          <li key={c.destination}>
            <button
              type="button"
              disabled={!!c.unavailableReason}
              onClick={() => choose(c)}
            >
              {c.title}
            </button>
            {c.unavailableReason && <span>{c.unavailableReason}</span>}
          </li>
        ))}
      </ul>
      {!choices.length && <p>No matching destinations.</p>}
      <button type="button" onClick={cancel}>
        Cancel
      </button>
    </section>
  );
}
