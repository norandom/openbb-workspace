import { useEffect, useRef, useState } from "react";
import { normalizeListingSymbol } from "~/lib/eventsDocuments/selection";
import type { Snapshot } from "~/lib/monitor/contract";
import { pin } from "~/lib/monitor/contract";
import type { NewsListing } from "~/lib/monitor/explorationInputs";
import type { Session } from "~/lib/monitor/session";

type Candidate = Snapshot["observations"][number]["candidate"];
type Listing = Extract<Candidate, { kind: "listing" }>;
export function eligibleListing(candidate: Candidate): candidate is Listing {
  if (candidate.kind !== "listing" || candidate.provider !== "fmp") return false;
  const [provider, venue, ticker] = candidate.key.split(":");
  return (
    provider === "fmp" &&
    !!venue &&
    venue === candidate.exchange &&
    ticker === candidate.ticker &&
    ticker === candidate.identifier &&
    normalizeListingSymbol(ticker) === ticker
  );
}

export function ReportingProxy({
  resolve,
  apply,
}: {
  resolve: Session["resolve"];
  apply: (listing: NewsListing) => void;
}) {
  const [query, setQuery] = useState("");
  const [choices, setChoices] = useState<Listing[]>([]);
  const [chosen, choose] = useState<Listing>();
  const [relationship, describe] = useState("");
  const [status, message] = useState("");
  const work = useRef<AbortController>();
  useEffect(() => () => work.current?.abort(), []);
  async function search(text: string) {
    work.current?.abort();
    const controller = new AbortController();
    work.current = controller;
    setChoices([]);
    choose(undefined);
    message(text ? "Searching…" : "");
    if (!text) return;
    try {
      const result = await resolve(
        { ...pin, role: "equities", text, limit: 20 },
        controller.signal,
      );
      if (controller.signal.aborted) return;
      const eligible = result.candidates.filter(eligibleListing);
      // The installed endpoint accepts one symbol and cannot distinguish duplicate listings.
      const choices = eligible.filter(
        (c) =>
          result.candidates.filter(
            (other) => other.kind === "listing" && other.ticker === c.ticker,
          ).length === 1,
      );
      setChoices(choices);
      message(choices.length ? "" : "No eligible FMP listings");
    } catch {
      if (!controller.signal.aborted) message("Listing search failed. Try again.");
    }
  }
  return (
    <fieldset>
      <legend>Related listing</legend>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void search(query.trim());
        }}
      >
        <label>
          Search FMP listings
          <input
            type="search"
            maxLength={128}
            value={query}
            onChange={(e) => {
              work.current?.abort();
              setQuery(e.target.value);
              setChoices([]);
              choose(undefined);
              message("");
            }}
          />
        </label>
        <button type="submit" disabled={!query.trim() || status === "Searching…"}>
          Find listings
        </button>
      </form>
      <span role="status">{status}</span>
      {choices.map((c) => (
        <button
          type="button"
          key={c.key}
          aria-pressed={chosen === c}
          onClick={() => choose(c)}
        >
          {c.ticker} · {typeof c.issuer === "string" ? c.issuer : c.issuer.reason} ·{" "}
          {c.key}
        </button>
      ))}
      <label>
        Proxy relationship
        <input value={relationship} onChange={(e) => describe(e.target.value)} />
      </label>
      <button
        type="button"
        disabled={!chosen || !relationship.trim()}
        onClick={() =>
          chosen &&
          apply({
            kind: "proxy",
            key: chosen.key,
            symbol: chosen.ticker,
            relationship: relationship.trim(),
          })
        }
      >
        Use proxy
      </button>
    </fieldset>
  );
}
