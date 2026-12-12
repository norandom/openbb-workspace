import { z } from "zod";
import { savedMonitor } from "./saved";

export const view = savedMonitor.shape.views.def.items[0].shape.view.shape;
export const key = view.members.element;
export const scope = view.context;
export const digest = z.string().regex(/^[0-9a-f]{64}$/);
export const text = z.string().max(512).regex(/\S/);
export const amount = z
  .string()
  .max(128)
  .regex(/^-?(0|[1-9]\d*)(\.\d+)?$/);
const missing = z.strictObject({ reason: text });
const description = text.or(missing);
const currency = z
  .string()
  .regex(/^[A-Z]{3}$/)
  .or(missing);
const day = savedMonitor.shape.window.shape.start;
export const instant = savedMonitor.shape.window.shape.cutoff;
const observed = day.or(instant);
const identity = { key, provider: key, identifier: key };
export const candidate = z.discriminatedUnion("kind", [
  z.strictObject({
    ...identity,
    kind: z.literal("series"),
    cadence: description,
    seasonal_adjustment: description,
  }),
  z.strictObject({
    ...identity,
    kind: z.literal("listing"),
    ticker: key,
    issuer: description,
    exchange: key.or(missing),
    currency,
    instrument_type: z.enum(["stock", "fund", "index"]).or(missing),
    share_class: description,
    exposure: description,
  }),
  z.strictObject({
    ...identity,
    kind: z.literal("reference"),
    classification: z.enum(["physical", "provider_selected"]).or(missing),
    location: description,
    grade: description,
    convention: description,
  }),
  z.strictObject({
    ...identity,
    kind: z.literal("contract"),
    exchange: key.or(missing),
    product: key.or(missing),
    month: z
      .string()
      .regex(/^\d{4}-(0[1-9]|1[0-2])$/)
      .or(missing),
    expiry: day.or(missing),
    multiplier: amount.or(missing),
    settlement: description,
    specification: description,
  }),
]);
export const calendar = z
  .strictObject({
    key,
    revision: text,
    zone: text,
    cadence: text,
    start: day,
    end: day,
    sessions: z.array(day),
    holidays: z.array(day),
    delay_seconds: z.int().nonnegative().or(missing),
  })
  .refine(({ sessions, holidays, start, end }) => {
    const days = [...sessions, ...holidays];
    return (
      start <= end &&
      new Set(days).size === days.length &&
      days.every((d) => start <= d && d <= end)
    );
  });
export const receipt = z.strictObject({
  key,
  provider: key,
  operation: key,
  content_sha256: digest,
  acquired: instant.regex(/(Z|[+-]00:00)$/),
});
export const observation = receipt.extend({
  candidate,
  field: key,
  institution: text,
  receipts: z.array(key).min(1),
  revision: text.nullable(),
  amount,
  scale: amount,
  unit: text,
  currency,
  basis: text,
  cadence: text,
  observed,
  zone: text,
  session: day.or(missing),
  calendar: key.or(missing),
  published: instant.or(missing),
  vintage: observed.or(missing),
});
export const exclusion = z.strictObject({ instrument: key, reason: text });
export const cohort = z
  .strictObject({
    members: view.members,
    horizon: view.horizon,
    start: day,
    end: day,
    basis: text,
    membership: key.or(missing),
    included: z.array(key),
    exclusions: z.array(exclusion),
  })
  .refine(({ members, start, end, included, exclusions }) => {
    const rows = [...included, ...exclusions.map((e) => e.instrument)];
    return (
      start <= end &&
      rows.length === members.length &&
      new Set(rows).size === rows.length &&
      rows.every((id) => members.includes(id))
    );
  });
export const mark = z.strictObject({
  scope,
  instrument: key,
  observed,
  measure: key,
  revision: digest,
});
const operands = z.array(
  z.strictObject({ observation_key: key, amount, factor: amount }),
);
const value = amount.or(
  z.strictObject({
    numerator: z.string().regex(/^-?(0|[1-9]\d*)$/),
    denominator: z.string().regex(/^[1-9]\d*$/),
  }),
);
const calculation = { mark, method_id: key, exclusions: z.array(exclusion) };
export const finding = z.discriminatedUnion("status", [
  z.strictObject({
    ...calculation,
    status: z.literal("checked"),
    operands: operands.min(1),
    expression: text,
    value,
    independent: value,
    residual: z.string().regex(/^-?0(\.0+)?$/),
    tolerance: amount,
  }),
  z.strictObject({
    ...calculation,
    status: z.literal("blocked"),
    operands,
    reason: text,
    expression: text.nullish(),
    value: value.nullish(),
    independent: value.nullish(),
    residual: amount.nullish(),
    tolerance: amount.nullish(),
  }),
]);
