import { useEffect, useMemo, useState } from "react";
import { ExportButton } from "~/components/General/Table/Chart/ExploreExport";
import type { MonitorRequest, Snapshot } from "../../../lib/monitor/contract";
import type { monitorTransport } from "../../../lib/monitor/transport";
import { Dialog } from "./Controls";
import { type Display, project } from "./display";
import { verifiedGuide } from "./guide";
import { actions, type Evidence } from "./keys";
import { type Finding, unitOf } from "./recompute";
import { resolveDisplay, scopedExport } from "./selectionExport";
import "./inspector.css";

type Send = ReturnType<typeof monitorTransport>["export"];
type Context = {
  display: Display;
  snapshot: Snapshot;
  request: MonitorRequest;
  send: Send;
  filters: readonly string[];
  viewRevision: string;
  current: boolean;
};

function Method({ digest }: { digest: string }) {
  const [text, set] = useState<string | null>();
  useEffect(() => {
    let active = true;
    verifiedGuide(digest).then(
      (body) => {
        if (active) set(body);
      },
      () => {
        if (active) set(null);
      },
    );
    return () => {
      active = false;
    };
  }, [digest]);
  if (text === null)
    return <p role="alert">Cannot verify the method. Reopen to retry.</p>;
  return text ? <pre>{text}</pre> : <p role="status">Checking method…</p>;
}

function Sources({ display: d }: { display: Display }) {
  return d.sources.map((row, i) => (
    <article key={row.key}>
      <strong>
        {row.candidate.identifier} · {row.provider} · {row.institution}
      </strong>
      <p>
        {row.operation} · {row.field} · {row.basis} · {row.cadence}
      </p>
      <p>
        {row.observed} · {row.zone} · {row.amount} {unitOf(row)} × {row.scale}
      </p>
      <p>
        Operand {row.key} · conversion factor{" "}
        {d.finding?.operands[i].factor ?? row.scale}
      </p>
      <p>
        Published{" "}
        {typeof row.published === "string" ? row.published : row.published.reason} ·
        vintage {typeof row.vintage === "string" ? row.vintage : row.vintage.reason}
      </p>
      <p>
        Acquired {row.acquired} · receipts {row.receipts.join(", ")}
      </p>
      <p>Source revision {row.revision ?? row.content_sha256}</p>
    </article>
  ));
}
function value(n: Finding["value"]) {
  return typeof n === "string" ? n : `${n.numerator} / ${n.denominator}`;
}
function Checks({ display: d }: { display: Display }) {
  const f = d.finding;
  return (
    <>
      <p>{d.substitution}</p>
      <p>
        Source {d.source} · arithmetic {d.arithmetic} · freshness {d.freshness}
      </p>
      {f ? (
        <>
          <p>
            {f.method_id} · result {value(f.value)} · Independent {value(f.independent)}
          </p>
          <p>
            Residual {f.residual} · Tolerance {f.tolerance}
          </p>
          {f.exclusions.map((e) => (
            <p key={e.instrument}>
              {e.instrument} · {e.reason}
            </p>
          ))}
        </>
      ) : (
        <p>Source level · no independent calculation</p>
      )}
      <p>Revision {d.mark.revision}</p>
    </>
  );
}
function Export({ display, request, snapshot, send, filters, viewRevision }: Context) {
  async function prepare(signal: AbortSignal) {
    const rowIds = display.sources.map((o) => o.key);
    const scope = {
      viewRevision,
      rowIds,
      filters: [...filters],
      excludedCount: snapshot.observations.length - rowIds.length,
      filterExcludedCount: filters.length
        ? snapshot.observations.filter(
            (o) => !filters.includes(o.candidate.key) && !rowIds.includes(o.key),
          ).length
        : 0,
    };
    const req = structuredClone(request);
    const frozen = structuredClone(snapshot);
    await verifiedGuide(display.guide_sha256);
    signal.throwIfAborted();
    const raw = await send(
      {
        request: req,
        scope: req.scope,
        scale: display.scale,
        expected_revision: frozen.revision,
      },
      signal,
    );
    signal.throwIfAborted();
    return scopedExport(scope, display.scale, frozen, req, raw);
  }
  return (
    <ExportButton label="Export selection" scope={request.scope} prepare={prepare} />
  );
}

function Inspector({
  context,
  kind,
  close,
}: {
  context: Context;
  kind?: Evidence;
  close: () => void;
}) {
  const { display: d } = context;
  return (
    <div className="monitor-inspector">
      <div>
        {d.mark.observed} · {d.mark.measure} · {d.currencies.join(" / ") || d.unit}
      </div>
      <strong>{d.substitution}</strong>
      <div>
        Source {d.source} · Math {d.arithmetic} · Freshness {d.freshness}
      </div>
      {d.sources.some((o) => o.candidate.kind === "contract") ? (
        <span>Contract export unavailable</span>
      ) : !context.current ? (
        <span>Refresh to export the current observations.</span>
      ) : (
        <Export {...context} />
      )}
      {kind && (
        <Dialog title={actions[kind]} close={close}>
          <p>
            {d.mark.scope} · {d.tooltip}
          </p>
          <p>
            Method {d.method_version} · SHA-256 {d.guide_sha256}
          </p>
          {kind === "method" ? (
            <Method digest={d.guide_sha256} />
          ) : kind === "source" ? (
            <Sources display={d} />
          ) : (
            <Checks display={d} />
          )}
        </Dialog>
      )}
    </div>
  );
}

export function useInspector(
  inspected: Display | undefined,
  snapshot: Snapshot | undefined,
  request: MonitorRequest | undefined,
  send: Send,
  filters: readonly string[] = [],
  current = true,
) {
  const display = useMemo(
    () =>
      inspected &&
      snapshot &&
      request &&
      resolveDisplay(inspected, project(snapshot, inspected.scale, request)),
    [inspected, request, snapshot],
  );
  const [overlay, open] = useState<{ key: string; kind: Evidence }>();
  if (!display || !snapshot || !request)
    return { verify: <p>No checked evidence available.</p>, onEvidence: undefined };
  const key = JSON.stringify([
    display.evaluation_id,
    display.mark,
    display.scale,
    request,
    filters,
  ]);
  return {
    verifyLabel:
      display.mark.scope === "chain"
        ? display.sources
            .map((o) => o.candidate.identifier)
            .reverse()
            .join(" − ")
        : (display.sources.find((o) => o.candidate.key === display.mark.instrument)
            ?.candidate.identifier ?? display.mark.instrument),
    verify: (
      <Inspector
        key={key}
        context={{
          display,
          snapshot,
          request,
          send,
          filters,
          current,
          viewRevision: key,
        }}
        kind={overlay?.key === key ? overlay.kind : undefined}
        close={() => open(undefined)}
      />
    ),
    onEvidence: (kind: Evidence) => open({ key, kind }),
  };
}
