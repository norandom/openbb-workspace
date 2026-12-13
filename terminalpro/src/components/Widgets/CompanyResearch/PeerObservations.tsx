import { lazy, Suspense, useCallback, useLayoutEffect, useRef, useState } from "react";
import { type ResearchListing, researchListingKey } from "~/lib/companyResearch/config";
import {
  type FinancialEvidence,
  getObservation,
} from "~/lib/companyResearch/financialEnvelope";
import type { SourceRow } from "~/lib/exploration/selection";
import { evidenceLink } from "~/lib/exploration/specialist";
import { Observation } from "./PeerObservationDetail";
import {
  type PeerJob,
  type PeerObservationsProps,
  peerContext,
  peerEndpoint,
  usePeerDataset,
  usePeerObservations,
} from "./usePeerObservations";

type Props = PeerObservationsProps & { handoff?: boolean };

const identityKeys = [
  "exchange",
  "exchangeShortName",
  "listingId",
  "issuerId",
] as const;
function matchesListing(evidence: FinancialEvidence, identity: ResearchListing) {
  const { metadata, originalRows } = evidence;
  if (metadata.status !== "known" || metadata.value.provider !== identity.provider)
    return false;
  return [metadata.value.effective_query, ...originalRows].every(
    (row) =>
      row.symbol === identity.symbol &&
      identityKeys.every((key) => {
        const snake = key.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);
        return [row[key], row[snake]].every(
          (v) => v == null || identity[key] == null || v === identity[key],
        );
      }),
  );
}

const SpecialistEntry = lazy(async () => ({
  default: (await import("~/components/General/Table/Chart/SpecialistEntry"))
    .SpecialistEntry,
}));
type Publish = (id: string, receipt: FinancialEvidence | null) => void;
type Candidate = { row: SourceRow; semantics: string };

function candidates(
  job: PeerJob,
  receipt: FinancialEvidence | undefined,
  frequency: string,
): Candidate[] {
  const symbol = job.peer.identity.symbol;
  if (
    !receipt ||
    !matchesListing(receipt, job.peer.identity) ||
    receipt.metadata.status !== "known"
  )
    return [];
  const meta = receipt.metadata.value;
  if (
    meta.dataset !== `equity/fundamental/${job.dataset}` ||
    meta.effective_query.period !== frequency
  )
    return [];
  return receipt.originalRows.flatMap((original, index) =>
    Object.entries(meta.fields).flatMap(([field, definition]) => {
      const obs = getObservation(receipt, index, field);
      const period = obs?.observationDate;
      const { period_basis: basis, unit } = definition;
      const value = obs?.value;
      const amount = Object.is(value, -0) ? "-0" : String(value);
      const fiscal = original.fiscal_period;
      if (
        !period ||
        !/^\d{4}-\d{2}-\d{2}$/.test(period) ||
        !unit ||
        !definition.scale ||
        definition.availability !== "available" ||
        (frequency === "annual" ? fiscal !== "FY" : !/^Q[1-4]$/.test(String(fiscal))) ||
        basis !== (frequency === "annual" ? "annual" : "discrete_quarter") ||
        ((definition.currency_field || unit.startsWith("currency")) && !obs.currency) ||
        (typeof value !== "string" && typeof value !== "number") ||
        !/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/.test(amount)
      )
        return [];
      const { listingId, issuerId, exchange, exchangeShortName } = job.peer.identity;
      const listing = [symbol, listingId, issuerId, exchange, exchangeShortName];
      const rowId = JSON.stringify([listing, meta.dataset, field, period, index]);
      const ref = {
        rowId,
        revision: meta.retrieved_at,
        source: meta.provider,
        dataset: meta.dataset,
        field,
        instrument: symbol,
        period,
        basis,
        unit,
        currency: obs.currency,
        scale: String(definition.scale),
        frequency,
      };
      const semantics = JSON.stringify([
        meta.dataset,
        definition.definition,
        definition.value_origin,
        basis,
        original.fiscal_period,
        unit,
        ref.currency,
        ref.scale,
        definition.financial_basis,
      ]);
      const row = { ref, amount, sourceLink: evidenceLink(ref) };
      return [{ row, semantics }];
    }),
  );
}

function Comparison({ props, candidates }: { props: Props; candidates: Candidate[] }) {
  const { origin, replay } = props;
  const symbols = props.config.peers.map((peer) => peer.identity.symbol);
  const [excluded, setExcluded] = useState<string[]>([]);
  const peers = (replay?.peers ?? symbols).filter(
    (symbol) => !excluded.includes(symbol),
  );
  const options = candidates.filter((c) => peers.includes(c.row.ref.instrument));
  const fields = [...new Set(options.map((c) => c.row.ref.field))];
  const [choice, setChoice] = useState("");
  const field = replay?.field ?? (fields.includes(choice) ? choice : fields[0]);
  const measures = options.filter((c) => c.row.ref.field === field);
  const dates = [...new Set(measures.map((c) => c.row.ref.period))].sort().reverse();
  const [chosenDate, setDate] = useState("");
  const date = replay?.start ?? (dates.includes(chosenDate) ? chosenDate : dates[0]);
  const included = peers.flatMap((symbol) =>
    measures.filter(
      (c) => c.row.ref.instrument === symbol && c.row.ref.period === date,
    ),
  );
  const matched =
    !!origin &&
    !!field &&
    !!date &&
    peers.length > 0 &&
    included.length === peers.length &&
    peers.every(
      (symbol) => included.filter((c) => c.row.ref.instrument === symbol).length === 1,
    ) &&
    new Set(included.map((c) => c.semantics)).size === 1 &&
    (!replay ||
      (replay.widget === "company_research" &&
        !!replay.peers?.length &&
        replay.symbol === origin.symbol &&
        replay.edition === "live" &&
        replay.end === date));
  const cutoff = included
    .map((c) => c.row.ref.revision)
    .sort((a, b) => Date.parse(a) - Date.parse(b))
    .at(-1);
  return (
    <section aria-label="Peer comparison">
      {symbols.map((symbol) => (
        <label key={symbol}>
          <input
            type="checkbox"
            aria-label={`Compare ${symbol}`}
            checked={peers.includes(symbol)}
            disabled={!!replay}
            onChange={() =>
              setExcluded(
                peers.includes(symbol)
                  ? [...excluded, symbol]
                  : excluded.filter((s) => s !== symbol),
              )
            }
          />
          {symbol}
        </label>
      ))}
      <label>
        Comparison measure{" "}
        <select
          value={field ?? ""}
          disabled={!!replay}
          onChange={(event) => {
            setChoice(event.target.value);
            setDate("");
          }}
        >
          {fields.map((f) => (
            <option key={f}>{f}</option>
          ))}
        </select>
      </label>
      <label>
        Comparison date{" "}
        <select
          value={date ?? ""}
          disabled={!!replay}
          onChange={(event) => setDate(event.target.value)}
        >
          {dates.map((d) => (
            <option key={d}>{d}</option>
          ))}
        </select>
      </label>
      {matched && cutoff ? (
        <Suspense fallback={<span>Loading editor controls…</span>}>
          <SpecialistEntry
            rows={included.map((c) => c.row)}
            title={`${field} · ${date} · unverified peer observations`}
            savedTarget={!!replay}
            source={{
              widget: "company_research",
              edition: "live",
              symbol: origin.symbol,
              peers,
              field,
              start: date,
              end: date,
              cutoff,
            }}
          />
        </Suspense>
      ) : (
        <p role="status">
          Incompatible periods, measures or missing peer evidence. Choose peers with one
          matching observation each for the same date, fiscal basis and units.
        </p>
      )}
    </section>
  );
}

function Dataset({
  job,
  props,
  active,
  refresh,
  settle,
  publish,
}: {
  job: PeerJob;
  props: Props;
  active: boolean;
  refresh: number;
  settle: (id: string) => void;
  publish: Publish;
}) {
  const lifecycle = usePeerDataset(job, props, active, refresh, settle);
  const receipt =
    props.origin && lifecycle.status === "success" ? lifecycle.evidence : null;
  useLayoutEffect(() => {
    publish(job.id, receipt);
    return () => publish(job.id, null);
  }, [job.id, receipt, publish]);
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
        ((props.handoff || props.origin) &&
        !matchesListing(lifecycle.evidence, job.peer.identity) ? (
          <p role="alert">Listing identity mismatch. Observations withheld.</p>
        ) : (
          <Observation evidence={lifecycle.evidence} />
        ))}
    </section>
  );
}

function ObservationRun(props: Props) {
  const run = usePeerObservations(props);
  const [receipts, setReceipts] = useState<Record<string, FinancialEvidence>>({});
  const publish: Publish = useCallback(
    (id, evidence) =>
      setReceipts((previous) => {
        if ((previous[id] ?? null) === evidence) return previous;
        const next = { ...previous };
        if (evidence) next[id] = evidence;
        else delete next[id];
        return next;
      }),
    [],
  );
  const comparisonKey = [props.origin, props.replay, run.jobs.map((job) => job.id)];
  const rows = run.jobs.flatMap((job) =>
    candidates(job, receipts[job.id], props.config.period),
  );
  return (
    <div className="space-y-3">
      <button
        type="button"
        onClick={run.reload}
        disabled={run.busy || !run.jobs.length}
      >
        Refresh peer observations
      </button>
      {props.origin && props.origin.sourceKey === props.source?.sourceKey && (
        <Comparison
          key={JSON.stringify(comparisonKey)}
          props={props}
          candidates={rows}
        />
      )}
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
            {peer.identity.listingId ?? "Unknown"} · listing currency{" "}
            {peer.identity.currency ?? "Unknown"}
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
                publish={publish}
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
