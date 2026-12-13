import { useRef } from "react";
import { researchListingKey } from "~/lib/companyResearch/config";
import type { FinancialEvidence } from "~/lib/companyResearch/financialEnvelope";
import { Observation } from "./PeerObservationDetail";
import {
  type PeerJob,
  type PeerObservationsProps,
  peerContext,
  peerEndpoint,
  usePeerDataset,
  usePeerObservations,
} from "./usePeerObservations";

const unknown = "Unknown";
type Props = PeerObservationsProps & { handoff?: boolean };

function matchesListing(evidence: FinancialEvidence, symbol: string) {
  const { metadata, originalRows } = evidence;
  return (
    metadata.status === "known" &&
    metadata.value.provider === "fmp" &&
    metadata.value.effective_query.symbol === symbol &&
    originalRows.every((row) => row.symbol === symbol)
  );
}

function Dataset({
  job,
  props,
  active,
  refresh,
  settle,
}: {
  job: PeerJob;
  props: Props;
  active: boolean;
  refresh: number;
  settle: (id: string) => void;
}) {
  const lifecycle = usePeerDataset(job, props, active, refresh, settle);
  return (
    <section
      aria-label={`${job.peer.identity.symbol} ${job.dataset}`}
      className="border border-general-border-primary p-2 space-y-2"
    >
      <h4>{job.dataset}</h4>
      <p role="status">
        {lifecycle.status === "loading" && !active ? "Queued" : lifecycle.status}
      </p>
      {(lifecycle.status === "error" || lifecycle.status === "stale") && (
        <p role="alert">
          This dataset request failed at {lifecycle.failedAt}.{" "}
          {lifecycle.status === "stale"
            ? "Prior evidence retained as stale."
            : "Other peers remain available."}
        </p>
      )}
      {lifecycle.evidence &&
        (props.handoff &&
        !matchesListing(lifecycle.evidence, job.peer.identity.symbol) ? (
          <p role="alert">Listing identity mismatch. Observations withheld.</p>
        ) : (
          <Observation evidence={lifecycle.evidence} />
        ))}
    </section>
  );
}

function ObservationRun(props: Props) {
  const run = usePeerObservations(props);
  return (
    <div className="space-y-3">
      <button
        type="button"
        onClick={run.reload}
        disabled={run.busy || !run.jobs.length}
      >
        Refresh peer observations
      </button>
      {!props.config.peers.length && <p>No peers selected.</p>}
      {props.config.peers.map((peer) => (
        <article
          key={researchListingKey(peer.identity)}
          aria-label={`${peer.identity.symbol} observations`}
          className="space-y-2"
        >
          <h3>
            {peer.identity.name ?? "Name unavailable"} ({peer.identity.symbol}) ·{" "}
            {peer.identity.exchange ??
              peer.identity.exchangeShortName ??
              "Exchange unavailable"}
          </h3>
          <p>
            Candidate peer · provider {peer.identity.provider} · listing ID{" "}
            {peer.identity.listingId ?? unknown} · listing currency{" "}
            {peer.identity.currency ?? unknown}
          </p>
          <p>Rationale: {peer.rationale || "Not supplied"}</p>
          {(!peerEndpoint(props.source) ||
            peer.identity.sourceKey !== props.source?.sourceKey) && (
            <p role="status">
              Source unavailable or unresolved. Reselect explicitly to request
              observations.
            </p>
          )}
          {run.jobs
            .filter(
              (job) =>
                researchListingKey(job.peer.identity) ===
                researchListingKey(peer.identity),
            )
            .map((job) => (
              <Dataset
                key={job.id}
                job={job}
                props={props}
                active={run.active.includes(job.id)}
                refresh={run.refresh}
                settle={run.settle}
              />
            ))}
        </article>
      ))}
    </div>
  );
}

export function PeerObservations(props: Props) {
  const signature = peerContext(props);
  const context = useRef({ signature, generation: 0 });
  if (context.current.signature !== signature)
    context.current = { signature, generation: context.current.generation + 1 };
  return (
    <section
      aria-label="Peer observations"
      className="body-xs-regular text-ds-text-body space-y-3 min-w-0"
    >
      <h2>Peer observations</h2>
      <p>
        Generic controls for candidate research. Provider multiples are observations,
        not validated valuation inputs. Denominators and enterprise-value bridges are
        unverified; zero or negative denominators are not meaningful when supported by
        explicit evidence. Conflicting scoped comparison evidence is incompatible. No
        ranking, aggregation, inferred joins or local valuation formulas.
      </p>
      <p>
        Periodic metrics and ratios; TTM excluded. Dates, units, financial basis and
        availability may differ. Accounting optimization and stock-based compensation
        treatment remain unknown unless evidenced. Current filings and quotes are not a
        point-in-time-safe historical snapshot. Fiscal calendars may be unaligned.
        Generic table/chart sorting and summary statistics do not establish financial
        comparability.
      </p>
      <ObservationRun key={context.current.generation} {...props} />
    </section>
  );
}
