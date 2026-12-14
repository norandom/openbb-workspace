import { z } from "zod";
import type { Source } from "~/lib/state/backendConnector";
import {
  isNative,
  normalizeDefinition,
  type Grant,
  type InstalledDefinition,
} from "./mappings";

const formatter = z.enum(["none", "normalizedPercent"]).nullish();
const renderer = z
  .union([z.literal("greenRed"), z.array(z.literal("greenRed"))])
  .nullish();
const presentation = z.object({
  dataKey: z.literal("results"),
  table: z.object({
    formatterFn: formatter,
    columnsDefs: z.array(
      z.object({
        formatterFn: formatter,
        renderFn: renderer,
        renderFnParams: z.null().optional(),
        sparkline: z.null().optional(),
      }),
    ),
  }),
});

// Only the verified transfer schema enters the revision. Connector headers never enter journey state.
export function installedCatalog(source: Source, grantFor: (id: string) => Grant) {
  const definitions: InstalledDefinition[] = [];
  for (const [id, raw] of Object.entries(source.widgets ?? {})) {
    if (!isNative(id)) continue;
    const requested = grantFor(id);
    const grant = raw.disabled ? { ...requested, available: false } : requested;
    if (!grant.discoverable) continue;
    const definition = normalizeDefinition(id, raw, "", grant);
    if (definition && presentation.safeParse(raw.data).success) {
      const revision = JSON.stringify([
        id,
        definition.title,
        definition.parameters,
        definition.fields,
        raw.data?.table,
        raw.data?.dataKey,
        raw.queryPolicy ?? raw.data?.financialQueryPolicy,
      ]);
      definitions.push({ ...definition, revision });
    } else {
      definitions.push({
        id,
        title: typeof raw?.name === "string" && raw.name ? raw.name : id,
        parameters: [],
        revision: "",
        ...grant,
      });
    }
  }
  return definitions;
}
