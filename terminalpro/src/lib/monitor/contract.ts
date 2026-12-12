import { z } from "zod";
import {
  amount,
  calendar,
  candidate,
  cohort,
  digest,
  exclusion,
  finding,
  instant,
  key,
  mark,
  observation,
  receipt,
  scope,
  text,
  view,
} from "./evidence";
import { role, type SavedMonitor, savedMonitor } from "./saved";

export const pin = {
  schema_version: "monitor-v1",
  guide_sha256: "6f97f8128606b7e8d2eb82da5992c9766a1e6eefe9039ae63c8423dac539c108",
} as const;
const pinned = {
  schema_version: z.literal(pin.schema_version),
  guide_sha256: z.literal(pin.guide_sha256),
};
const operation = z.enum(["resolve", "evaluate", "export"]);
export const capabilities = z.strictObject({
  ...pinned,
  schemas_sha256: z.literal(
    "eca26c8a32911e00961a2dcb41389bd66c6984f0a782fdb84b7334d01974133b",
  ),
  operations: z
    .array(operation)
    .length(3)
    .refine((ops) => new Set(ops).size === 3),
});
export const query = z.strictObject({
  ...pinned,
  text: text.max(128),
  role,
  limit: z.int().min(1).max(50),
});
export const candidates = z.strictObject({
  ...pinned,
  candidates: z.array(candidate).max(50),
});
const generation = z.int().nonnegative();
const method_version = z.literal("v1");
const { members, active, selected, comparison, horizon, currency_mode, scale } = view;
export const request = z
  .strictObject({
    ...pinned,
    role,
    window: savedMonitor.shape.window,
    generation,
    scope,
    method_version,
    members,
    active,
    selected,
    comparison,
    horizon,
    currency_mode,
  })
  .refine((r) =>
    [...r.active, r.selected, r.comparison].every(
      (id) => id === null || r.members.includes(id),
    ),
  );
export type MonitorRequest = z.infer<typeof request>;
export type MonitorContext = Omit<MonitorRequest, "generation">;
export function contextFromSaved(
  saved: SavedMonitor,
  role: MonitorContext["role"],
): MonitorContext {
  const tab = saved.views.find((t) => t.role === role);
  if (!tab) throw new Error("invalid_request");
  const { members, active, selected, comparison, horizon, currency_mode, context } =
    tab.view;
  const needed = new Set([...active, selected, comparison]);
  return {
    ...pin,
    method_version: "v1",
    role,
    window: saved.window,
    scope: context,
    members: members.filter((id) => needed.has(id)),
    active,
    selected,
    comparison,
    horizon,
    currency_mode,
  };
}

// Pydantic emits Z for zero offsets and six fractional digits for nonzero microseconds.
export async function requestDigest({ generation: _, ...body }: MonitorRequest) {
  const { cutoff } = body.window;
  const micros = (cutoff.split(".")[1]?.slice(0, 6).match(/^\d+/)?.[0] ?? "").padEnd(
    6,
    "0",
  );
  const normalized = cutoff.replace(
    /(\.\d+)?(Z|[+-]\d\d:\d\d)$/,
    (_, _fraction, offset) =>
      (micros === "000000" ? "" : `.${micros}`) +
      (/^[+-]00:00$/.test(offset) ? "Z" : offset),
  );
  const data = { ...body, window: { ...body.window, cutoff: normalized } };
  const json = JSON.stringify(
    data,
    [...Object.keys(body), ...Object.keys(body.window)].sort(),
  );
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(json));
  return Array.from(new Uint8Array(hash), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}
const dimension = {
  instrument: key,
  dimension: z.enum(["access", "timing", "method", "redistribution"]),
};
const capability = z.discriminatedUnion("status", [
  z.strictObject({
    ...dimension,
    status: z.literal("available"),
    evidence_revision: text,
    operations: z.array(operation).min(1),
  }),
  z.strictObject({ ...dimension, status: z.literal("unavailable"), reason: text }),
]);
const failure = z.strictObject({
  instruments: members,
  scope,
  code: z.string().regex(/^[a-z][a-z0-9_]{0,63}$/),
  retryable: z.boolean(),
  retry_at: instant.nullish(),
});
export type Failure = z.infer<typeof failure>;
export const snapshot = z
  .strictObject({
    ...pinned,
    evaluation_id: key,
    generation,
    request_digest: digest,
    revision: digest,
    method_version,
    capabilities: z.array(capability),
    observations: z.array(observation),
    receipts: z.array(receipt),
    calendars: z.array(calendar),
    cohorts: z.array(cohort),
    findings: z.array(finding),
    failures: z.array(failure),
  })
  .refine((s) => {
    const receipts = new Map(s.receipts.map((r) => [r.key, r]));
    const calendars = new Set(s.calendars.map((c) => c.key));
    const observations = new Set(s.observations.map((o) => o.key));
    if (
      receipts.size !== s.receipts.length ||
      calendars.size !== s.calendars.length ||
      observations.size !== s.observations.length
    )
      return false;
    return (
      s.observations.every(
        (o) =>
          o.provider === o.candidate.provider &&
          (typeof o.calendar !== "string" || calendars.has(o.calendar)) &&
          o.receipts.every((id) => {
            const r = receipts.get(id);
            return r?.provider === o.provider && r.operation === o.operation;
          }),
      ) &&
      s.findings.every(
        (f) =>
          f.mark.revision === s.revision &&
          f.operands.every((op) => observations.has(op.observation_key)),
      )
    );
  });
export type Snapshot = z.infer<typeof snapshot>;

export async function validatedSnapshot(req: MonitorRequest, raw: unknown) {
  const s = snapshot.parse(raw);
  const ids = new Set(req.members);
  const access = s.capabilities.filter((c) => c.dimension === "access");
  const allowed = new Set(
    access
      .filter((c) => c.status === "available" && c.operations.includes("evaluate"))
      .map((c) => c.instrument),
  );
  if (
    s.generation !== req.generation ||
    s.request_digest !== (await requestDigest(req)) ||
    access.length !== ids.size ||
    new Set(access.map((c) => c.instrument)).size !== ids.size ||
    s.capabilities.some((c) => !ids.has(c.instrument)) ||
    s.failures.some((f) => f.instruments.some((id) => !ids.has(id))) ||
    s.observations.some((o) => !allowed.has(o.candidate.key)) ||
    s.cohorts.some((c) => c.members.some((id) => !ids.has(id))) ||
    s.findings.some(
      (f) =>
        !allowed.has(f.mark.instrument) &&
        !(
          f.mark.scope === "cohort" &&
          /^watchlist:(stock|fund|index)$/.test(f.mark.instrument)
        ),
    )
  )
    throw new Error("invalid_response");
  return s;
}
export const exportRequest = z
  .strictObject({ scope, request, expected_revision: digest, scale })
  .refine((e) => e.scope === e.request.scope);
export const exportResult = z
  .discriminatedUnion("status", [
    z.strictObject({
      ...pinned,
      status: z.literal("exported"),
      scope,
      scale,
      revision: digest,
      rows: z.array(
        z.strictObject({ mark, field: key, amount, unit: text, basis: text }),
      ),
      exclusions: z.array(exclusion),
    }),
    z.strictObject({ ...pinned, status: z.literal("failed"), failure }),
  ])
  .refine(
    (e) =>
      e.status === "failed" ||
      e.rows.every((r) => r.mark.scope === e.scope && r.mark.revision === e.revision),
  );
