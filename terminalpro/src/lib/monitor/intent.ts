import { type MonitorRequest, pin, type Snapshot } from "./contract";
import { candidate } from "./evidence";
import { monitorTransport } from "./transport";

type Listing = Extract<
  Snapshot["observations"][number]["candidate"],
  { kind: "listing" }
>;
export type Destination = "annual_review" | "company_research";
export type Intent = {
  destination: Destination;
  listing: Listing;
  origin_tab: string;
  origin_row: string;
  window: MonitorRequest["window"];
};

export function issuerIntent(
  destination: Destination,
  id: string,
  tab: string,
  request: MonitorRequest,
  snapshot: Snapshot,
): Intent | undefined {
  if (
    !tab ||
    request.role !== "equities" ||
    request.selected !== id ||
    !request.active.includes(id) ||
    request.generation !== snapshot.generation
  )
    return;
  const access = snapshot.capabilities.filter(
    (c) => c.instrument === id && c.dimension === "access",
  );
  if (
    access.length !== 1 ||
    access[0].status !== "available" ||
    !access[0].operations.includes("evaluate")
  )
    return;
  const rows = snapshot.observations.filter((o) => o.candidate.key === id);
  const listing = rows[0]?.candidate;
  if (
    listing?.kind !== "listing" ||
    listing.instrument_type !== "stock" ||
    listing.provider !== "fmp" ||
    listing.identifier !== listing.ticker ||
    typeof listing.exchange !== "string" ||
    typeof listing.currency !== "string" ||
    typeof listing.issuer !== "string" ||
    rows.some(
      (o) =>
        o.provider !== listing.provider ||
        JSON.stringify(o.candidate) !== JSON.stringify(listing),
    )
  )
    return;
  return structuredClone({
    destination,
    listing,
    origin_tab: tab,
    origin_row: id,
    window: request.window,
  });
}

export async function resolveIssuer(
  intent: Intent,
  getToken: () => string | null | undefined,
  signal: AbortSignal,
) {
  const { listing, destination } = intent;
  const token = getToken();
  if (!token) return false;
  const catalog = await fetch("/data/widgets.json", {
    signal,
    redirect: "error",
    cache: "no-store",
  });
  if (!catalog.ok) return false;
  const widgets = await catalog.json();
  if (destination === "annual_review") {
    const endpoint = widgets?.issuer_annual_review?.endpoint;
    if (
      typeof endpoint !== "string" ||
      !/^(annual\/start|review-[a-f0-9]{64}\.json)$/.test(endpoint)
    )
      return false;
  } else if (
    widgets?.company_research?.type !== "company_research" ||
    widgets.company_research.widgetId !== "company_research"
  )
    return false;
  if (signal.aborted || token !== getToken()) return false;
  const result = await monitorTransport(getToken).resolve(
    { ...pin, text: listing.ticker, role: "equities", limit: 20 },
    signal,
  );
  return (
    !signal.aborted &&
    token === getToken() &&
    exactListing(listing, result.candidates)
  );
}

/** Symbol-only native endpoints require one matching listing in the resolver response. */
export function exactListing(
  listing: Listing,
  candidates: readonly Snapshot["observations"][number]["candidate"][],
) {
  const matches = candidates.filter(
    (c) => c.kind === "listing" && c.ticker === listing.ticker,
  );
  return (
    matches.length === 1 &&
    JSON.stringify(matches[0]) === JSON.stringify(candidate.parse(listing))
  );
}
