import { z } from "zod";

export const roles = ["macro", "equities", "commodities"] as const;
export const role = z.enum(roles);
const key = z
  .string()
  .max(160)
  .regex(/^[a-zA-Z0-9_^][a-zA-Z0-9_:.^@+/-]*$/);
const members = z
  .array(key)
  .max(256)
  .refine((values) => new Set(values).size === values.length);
const percent = z.int().gt(0).lt(100);
const desktop = z.strictObject({ upper_percent: percent, left_percent: percent });
const date = z.iso.date().refine((value) => !value.startsWith("0000"));
const zone = z
  .string()
  .max(512)
  .regex(/^[A-Za-z0-9_+./-]+$/)
  .refine((timeZone) => {
    try {
      new Intl.DateTimeFormat("en", { timeZone });
      return !/^[+-]/.test(timeZone);
    } catch {
      return false;
    }
  });

const windowSchema = z
  .strictObject({
    start: date,
    end: date,
    cutoff: z.iso
      .datetime({ offset: true })
      .regex(/T\d\d:\d\d:\d\d(?:\.\d{1,6})?(?:Z|[+-]\d\d:\d\d)$/)
      .refine(
        (value) => !value.startsWith("0000") && Number.isFinite(Date.parse(value)),
      ),
    zone,
  })
  .refine((value) => value.start <= value.end);

const currency = z.enum(["same_currency", "local_returns"]);
const fields = z.strictObject({
  members,
  active: members,
  selected: key.nullable(),
  comparison: key.nullable(),
  horizon: z.enum(["previous", "window"]),
  currency_mode: currency,
  filters: z.array(key),
  scale: z.enum(["native", "million", "billion"]),
  context: z.enum([
    "monitor",
    "history",
    "context",
    "comparison",
    "cohort",
    "curve",
    "chain",
    "calendar",
    "sector",
  ]),
  scroll_anchor: key.nullable(),
  last_focus: key.nullable(),
  desktop,
});
const view = fields.refine((v) =>
  [...v.active, v.selected, v.comparison].every(
    (id) => id === null || v.members.includes(id),
  ),
);
const tab = z.strictObject({ role, tab_id: key, widget_id: key, view });
const owner = {
  schema_version: z.literal("monitor-v1"),
  version: z.int().nonnegative(),
  active_role: role.default("macro"),
  window: windowSchema,
};

export const savedMonitor = z
  .strictObject({
    ...owner,
    views: z.tuple([tab, tab, tab]),
  })
  .refine(({ views }) =>
    (["role", "tab_id", "widget_id"] as const).every(
      (field) => new Set(views.map((t) => t[field])).size === 3,
    ),
  );
export type SavedMonitor = z.infer<typeof savedMonitor>;

// Legacy comparisons must remain blocked across currencies until the analyst opts in.
const storedView = fields.extend({ currency_mode: currency.default("same_currency") });
export const monitorStorage = z.discriminatedUnion("role", [
  z.strictObject({ role: z.literal("macro"), view: storedView, ...owner }),
  z.strictObject({ role: z.enum(["equities", "commodities"]), view: storedView }),
]);

export const changeSchema = z.strictObject({
  window: windowSchema.optional(),
  view: fields.omit({ desktop: true }).partial().optional(),
  desktopEdit: desktop.optional(),
});
export type MonitorChange = z.infer<typeof changeSchema>;
