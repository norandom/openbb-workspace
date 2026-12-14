import { useEffect, useState } from "react";
import { searchCompanies } from "../../General/Table/NavBar/companySearch";
import {
  createSourceKey,
  type ListingChoice,
} from "../../General/Table/NavBar/companySelection.contract";

type Props = {
  base: string;
  current?: string;
  searchOnly: boolean;
  choose: (symbol?: string) => void;
};

export function ListingSearch({ base, current, choose, searchOnly }: Props) {
  const [query, setQuery] = useState("");
  const [mode, setMode] = useState<"symbol" | "name">("symbol");
  const [matches, setMatches] = useState<readonly ListingChoice[]>([]);
  const [status, message] = useState("");
  const term = query.trim();
  useEffect(() => {
    setMatches([]);
    message("");
    if (term.length < (mode === "name" ? 2 : 1)) return;
    const sourceKey = createSourceKey("annual", base);
    if (!sourceKey) return;
    const controller = new AbortController();
    message("Searching FMP…");
    const timer = setTimeout(async () => {
      const result = await searchCompanies(
        {
          sourceKey,
          searchEndpoint: base + "api/v1/equity/search",
          requestInit: { cache: "no-store" },
        },
        {
          query: term,
          mode,
          limit: 20,
          sourceKey,
          generation: 0,
          requestId: 1,
        },
        controller.signal,
      );
      if (controller.signal.aborted) return;
      if (result.kind === "failed") return message(result.failure.message);
      setMatches(result.rows);
      message(result.rows.length ? "" : "No listed companies found.");
    }, 300);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [term, mode, base]);

  function select(symbol?: string) {
    setQuery("");
    setMatches([]);
    choose(symbol);
  }
  return (
    <div className="annual-search" role="search" aria-label="Annual listing">
      <button
        type="button"
        className={searchOnly ? undefined : "workspace-dashboard-tab"}
        aria-pressed={searchOnly ? undefined : !current}
        onClick={() => select()}
      >
        {searchOnly ? "Clear listing" : "Reviewed examples"}
      </button>
      <strong>Live FMP</strong>
      <select
        aria-label="Search by"
        value={mode}
        onChange={(event) => {
          setMode(event.target.value === "name" ? "name" : "symbol");
          setQuery("");
        }}
      >
        <option value="symbol">Ticker</option>
        <option value="name">Company</option>
      </select>
      <input
        aria-label="Find a listing"
        maxLength={200}
        value={query}
        autoComplete="off"
        placeholder={mode === "name" ? "Search company name" : "Search ticker"}
        onChange={(event) => {
          setMatches([]);
          setQuery(event.target.value);
        }}
        onKeyDown={(event) => {
          event.stopPropagation();
          if (event.key === "Escape") setQuery("");
          if (event.key === "Enter" && mode === "symbol") {
            const exact = matches.find(
              (row) => row.symbol === term.toUpperCase(),
            );
            if (exact) select(exact.symbol);
          }
        }}
      />
      {current && (
        <button type="button" onClick={() => select(current)}>
          Refresh {current}
        </button>
      )}
      {status && <span role="status">{status}</span>}
      {term && matches.length > 0 && (
        <div className="annual-results">
          {matches.map((row, i) => (
            <button
              type="button"
              key={row.symbol + i}
              onClick={() => select(row.symbol)}
            >
              <strong>{row.symbol}</strong> {row.name} ·{" "}
              {row.exchange ?? row.exchangeShortName ?? "Exchange unavailable"}{" "}
              {row.currency}
            </button>
          ))}
          <button type="button" onClick={() => setQuery("")}>
            Close search
          </button>
        </div>
      )}
    </div>
  );
}
