import type { Source } from "~/lib/state/backendConnector";
import {
  isNative,
  normalizeDefinition,
  type Grant,
  type InstalledDefinition,
} from "./mappings";

// Only the verified transfer schema enters the revision. Connector headers never enter journey state.
export function installedCatalog(source: Source, grantFor: (id: string) => Grant) {
  const definitions: InstalledDefinition[] = [];
  for (const [id, raw] of Object.entries(source.widgets ?? {})) {
    if (!isNative(id)) continue;
    const grant = grantFor(id);
    if (!grant.discoverable) continue;
    const definition = normalizeDefinition(id, raw, "", grant);
    if (definition) {
      const revision = JSON.stringify([
        id,
        definition.title,
        definition.parameters,
        definition.fields,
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
