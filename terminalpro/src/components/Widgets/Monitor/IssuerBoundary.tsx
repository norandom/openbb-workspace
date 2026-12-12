import {
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { createSourceKey } from "~/components/General/Table/NavBar/companySelection.contract";
import type { MonitorRequest, Snapshot } from "~/lib/monitor/contract";
import {
  type Destination,
  type Intent,
  issuerIntent,
  resolveIssuer,
} from "~/lib/monitor/intent";
import { useAuthStore } from "~/lib/state/auth";
import { PeerObservations } from "../CompanyResearch/PeerObservations";
import { LiveReview } from "../EquityAnalysis/LiveReview";
import { SlotContext } from "./Surface";

const Open = createContext<((intent?: Intent) => void) | undefined>(undefined);
const marker = "monitor-issuer";
function marked() {
  return new URL(location.href).searchParams.has(marker);
}
function getToken() {
  return useAuthStore.getState().user?.token;
}

export function useOpenIssuer(request?: MonitorRequest, snapshot?: Snapshot) {
  const open = useContext(Open);
  const slot = useContext(SlotContext);
  if (!open || !request || !snapshot || !slot) return;
  return (destination: Destination, id: string) =>
    open(issuerIntent(destination, id, slot.active.tab_id, request, snapshot));
}

function Unavailable() {
  return (
    <p role="alert">
      The requested listing or destination is unavailable. No default company was
      loaded.
    </p>
  );
}

function DestinationView({ intent }: { intent: Intent }) {
  const { listing, destination } = intent;
  const base = new URL("/data/", location.origin).href;
  const sourceKey = createSourceKey("monitor", base);
  if (
    !sourceKey ||
    typeof listing.exchange !== "string" ||
    typeof listing.currency !== "string" ||
    typeof listing.issuer !== "string"
  )
    return <Unavailable />;
  if (destination === "annual_review")
    return (
      <div className="annual-workbench">
        <LiveReview
          base={base}
          symbol={listing.ticker}
          expectedExchange={listing.exchange}
          method={`${base}method/live-cash-flow`}
        />
      </div>
    );
  const identity = {
    sourceKey,
    provider: "fmp" as const,
    symbol: listing.ticker,
    name: listing.issuer,
    exchange: listing.exchange,
    exchangeShortName: null,
    currency: listing.currency,
    listingId: null,
    issuerId: null,
  };
  return (
    <PeerObservations
      handoff
      config={{
        version: 1,
        period: "annual",
        limit: 5,
        peers: [{ identity, rationale: "Selected in Market Monitor" }],
      }}
      source={{
        sourceKey,
        searchEndpoint: `${base}api/v1/equity/search`,
        requestInit: { cache: "no-store" },
      }}
    />
  );
}

function Checked({ intent }: { intent: Intent }) {
  const [status, setStatus] = useState<"confirm" | "checking" | "ready" | "failed">(
    "confirm",
  );
  useEffect(() => {
    if (status !== "checking") return;
    const controller = new AbortController();
    resolveIssuer(intent, getToken, controller.signal)
      .catch(() => false)
      .then((ok) => {
        if (!controller.signal.aborted) setStatus(ok ? "ready" : "failed");
      });
    return () => controller.abort();
  }, [intent, status]);
  const { listing, window: period } = intent;
  return (
    <>
      <h2>
        {intent.destination === "annual_review" ? "Annual Review" : "Company Research"}{" "}
        · {listing.ticker} · {String(listing.exchange)} · {String(listing.currency)}
      </h2>
      <p>
        The destination uses current annual evidence and cannot apply {period.start} to{" "}
        {period.end}, cutoff {period.cutoff} ({period.zone}).
      </p>
      {status === "confirm" && (
        <button
          type="button"
          className="underline"
          onClick={() => setStatus("checking")}
        >
          Continue with current evidence
        </button>
      )}
      {status === "checking" && <p role="status">Checking destination and listing…</p>}
      {status === "failed" && <Unavailable />}
      {status === "ready" && <DestinationView intent={intent} />}
    </>
  );
}

type Visit = { intent?: Intent; owner?: string | null };

function useVisit() {
  const [visit, set] = useState<Visit | undefined>(() => (marked() ? {} : undefined));
  useEffect(() => {
    function sync() {
      set(marked() ? {} : undefined);
    }
    window.addEventListener("popstate", sync);
    return () => window.removeEventListener("popstate", sync);
  }, []);
  function open(intent?: Intent) {
    // Keep the listing and the user's session out of browser history and saved dashboards.
    const url = new URL(location.href);
    url.searchParams.set(marker, "1");
    history.pushState(history.state, "", url);
    set({ intent, owner: getToken() });
  }
  function close() {
    const url = new URL(location.href);
    url.searchParams.delete(marker);
    history.replaceState(history.state, "", url);
    set(undefined);
  }
  return { visit, open, close };
}

function Return({ close }: { close: () => void }) {
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    button.current?.focus();
  }, []);
  return (
    <button ref={button} type="button" className="underline" onClick={close}>
      Return to Market Monitor
    </button>
  );
}

export function IssuerDefaults({ children }: { children: ReactNode }) {
  const { visit } = useVisit();
  return visit ? (
    <>
      <Unavailable />
      <Return close={() => history.back()} />
    </>
  ) : (
    children
  );
}

export function IssuerBoundary({ children }: { children: ReactNode }) {
  const { visit, open, close } = useVisit();
  const slot = useContext(SlotContext);
  const token = useAuthStore((state) => state.user?.token);
  const intent = visit?.intent;
  const valid =
    intent &&
    marked() &&
    token &&
    visit.owner === token &&
    slot?.active.role === "equities" &&
    slot.active.tab_id === intent.origin_tab &&
    slot.active.view.selected === intent.origin_row &&
    JSON.stringify(slot.state.window) === JSON.stringify(intent.window);
  return (
    <Open.Provider value={open}>
      <div style={{ display: visit ? "none" : "contents" }}>{children}</div>
      {visit && (
        <section
          className="h-full overflow-auto space-y-3 p-3"
          aria-label="Issuer review"
        >
          <Return close={close} />
          {valid ? <Checked intent={intent} /> : <Unavailable />}
        </section>
      )}
    </Open.Provider>
  );
}
