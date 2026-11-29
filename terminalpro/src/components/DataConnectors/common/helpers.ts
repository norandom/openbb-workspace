import cloneDeep from "lodash/cloneDeep";
import { v4 as uuidv4 } from "uuid";
import { deleteApiSource, patchWidgetMetadata } from "~/api/auth.api";
import type { WidgetT } from "~/components/types";
import { inSnowflakeNativeApp } from "~/lib/constants";
import { useAppStore, type Widget } from "~/lib/state/app";
import type { Source } from "~/lib/state/backendConnector";
import { useUserAppsStore } from "~/lib/state/userApps";
import {
  createParamDefs,
  createURLString,
  generateRandomName,
} from "~/lib/utils";
import type { WidgetMetadataResponse } from "~/types/auth.type";
import type { DatabaseSubmitForm, WidgetsType, WidgetType } from "~/utils/zodForms";

export function listToSortedSet(list: string[]): string[] {
  return [...new Set(list)].sort();
}

export function addNewDataConnector(
  setPendingNavigation: (value: string | null) => void,
  widgetToAdd: Partial<Omit<Widget, "endpoint" | "endpointHeaders">>,
) {
  const id = uuidv4();
  useAppStore.getState().addTab({
    index: id,
    data: {
      name: generateRandomName(),
      type: "custom",
      groups: [],
      widgets: [
        {
          ...widgetToAdd,
          id: uuidv4(),
          groupId: "",
          innerTab: "",
          external: true,
        } as Widget,
      ],
    },
  });
  setPendingNavigation(`/app/${id}`);
}

export function addMultipleNewDataConnector(
  setPendingNavigation: (value: string | null) => void,
  widgetsToAdd: Partial<Omit<Widget, "endpoint">>[],
) {
  const id = uuidv4();
  useAppStore.getState().addTab({
    index: id,
    data: {
      name: generateRandomName(),
      type: "custom",
      groups: [],
      widgets: widgetsToAdd.map(
        (widget) =>
          ({
            ...widget,
            id: uuidv4(),
            groupId: "",
            innerTab: "",
            external: true,
            name: Array.isArray(widget.name) ? widget.name.join(" ") : widget.name,
          }) as Widget,
      ),
    },
  });
  setPendingNavigation(`/app/${id}`);
}

export function createSourceWidget(
  widget: WidgetType,
  source: Source,
  withAccess = true,
): WidgetT {
  const params = createParamDefs(widget, source.url);
  const groupById = params?.find((p) => p?.type === "endpoint")?.groupById;

  const endpoint =
    typeof widget.endpoint === "string"
      ? { url: createURLString(widget.endpoint, source.url), method: "GET" }
      : widget.endpoint;

  const newWidget = {
    ...widget,
    groupById,
    id: uuidv4(),
    type: widget.type ?? widget.defaultViz,
    endpoint,
    params,
    external: true,
    sourceId: source.id,
    sourceName: source.name,
    connectionType: "advanced-backend",
    endpointHeaders: source.endpointHeaders ?? [],
  } as WidgetT;

  if (widget.type === "live_grid" && widget.wsEndpoint) {
    newWidget.wsEndpoint = createURLString(widget.wsEndpoint, source.url);
  }

  if (source.isSharedSource) {
    newWidget.isSharedWidget = true;
    newWidget.sourceName = `shared-${source.name}`;
    if (!withAccess) {
      newWidget.endpoint = { url: "", method: "GET" };
      newWidget.disabled = true;
    }
  }

  return newWidget;
}

export function getSourceWidgetsToAdd(widgets: WidgetsType, source: Source): WidgetT[] {
  return Object.keys(widgets).map((widgetId) => {
    const widget = cloneDeep({ ...widgets[widgetId], widgetId });
    return createSourceWidget(widget, source);
  });
}

export function updateWidgets(
  type: string,
  realId: string | number,
  values: DatabaseSubmitForm,
) {
  const { getWidgetsByAttribute, updateWidget } = useAppStore.getState();
  const identifier = `${type}-${realId}`;
  const selectedWidgets = getWidgetsByAttribute("widgetId", identifier);
  const { name, query, sub_category, category } = values;
  for (const [dashId, widgets] of Object.entries(selectedWidgets)) {
    for (const widget of widgets) {
      updateWidget(dashId, {
        ...widget,
        name,
        description: query,
        subCategory: sub_category,
        category,
      });
    }
  }
}

export const CATEGORY_OPTIONS = [
  "Economy",
  "Crypto",
  "Stocks",
  "Fixed Income",
  "Equity",
  "Currency",
  "ETF",
  "Index",
  "Derivatives",
  "Others",
] as const;

export function getCleanedCategory(category: string) {
  const cleanedCategory = CATEGORY_OPTIONS.find(
    (c) => c.toLowerCase() === category?.toLowerCase()?.trim(),
  );
  return cleanedCategory || category || "My Data";
}

export { getParamsOrder, updateParamOrder, updateWidgetEndpoints, updateWidgetParamOrder } from "./refreshWidgets";

export function deleteSourceWidgets(source: Source) {
  const { getWidgetsByAttributes, updateWidget } = useAppStore.getState();

  if (!source) return;

  const selectedWidgets = getWidgetsByAttributes({
    sourceId: source.id,
    sourceName: source.name,
    ...(source.isSharedSource && { isSharedWidget: true }),
  });

  for (const [dashId, widgets] of Object.entries(selectedWidgets)) {
    for (const widget of widgets) {
      updateWidget(dashId, {
        ...widget,
        endpoint: { url: "", method: "GET" },
      });
    }
  }
}

export function updateWidgetsSourceId(
  sourceId: string,
  prevSourceId: string,
  locationHref: URL,
) {
  const { getWidgetsByAttributes, updateWidget } = useAppStore.getState();

  const selectedWidgets = getWidgetsByAttributes({ sourceId: prevSourceId });

  for (const [dashId, widgets] of Object.entries(selectedWidgets)) {
    for (const widget of widgets) {
      if (locationHref && widget.endpoint) {
        widget.endpoint = patchSnowflakeEndpoint(widget.endpoint, locationHref);
      }
      updateWidget(dashId, { ...widget, sourceId });
    }
  }
}

export function patchSnowflakeEndpoint<T extends string | WidgetT["endpoint"]>(
  endpoint: T,
  locationHref: URL,
): T {
  if (!(locationHref && inSnowflakeNativeApp && !import.meta.env.DEV)) return endpoint;

  try {
    const updateUrl = (value: string) => {
      if (!value?.includes("snowflakecomputing")) return value;

      const url = new URL(value);
      if (url.origin !== locationHref.origin) {
        locationHref.pathname = url.pathname;
        return locationHref.toString();
      }
      return value;
    };

    if (typeof endpoint === "string") {
      endpoint = updateUrl(endpoint) as T;
    } else if (typeof endpoint === "object" && endpoint.url) {
      endpoint.url = updateUrl(endpoint.url);
    }
  } catch (error) {
    console.error("Error patching Snowflake endpoint:", error);
  }
  return endpoint;
}

export function patchSnowflakeWidgetsEndpoint<T extends WidgetType | WidgetT>(
  widgets: T[],
  locationHref: URL,
): T[] {
  if (!(locationHref && inSnowflakeNativeApp && !import.meta.env.DEV)) return widgets;

  for (const widget of widgets) {
    widget.endpoint = patchSnowflakeEndpoint(widget.endpoint, locationHref);
  }

  return widgets;
}

/**
 * Patches widgets and user apps to reference the correct Snowflake API Source for an entity,
 * and removes any duplicate non-entity Snowflake API Sources.
 *
 * This function addresses legacy deployments where multiple Snowflake API Sources may exist for users
 * within the same entity. It updates all widgets and user apps that reference non-entity sources to use
 * the entity-level source, and deletes the obsolete sources.
 *
 * Workflow:
 * 1. Identifies the entity-level Snowflake API Source and collects IDs of other sources.
 * 2. Finds all widget metadata referencing non-entity sources and updates their `sourceId` to the entity source.
 * 3. Updates widgets in user apps to reference the entity source instead of non-entity sources.
 * 4. Deletes the obsolete non-entity Snowflake API Sources.
 *
 * Errors during patching or deletion are logged to the console.
 *
 * @param apiSources - Array of API sources associated with the user, including entity and non-entity sources.
 * @param metadataWidgets - Array of widget metadata responses to check for references to non-entity sources.
 * @returns A promise that resolves to an array containing only the entity-level API source after patching.
 */
export async function patchSnowflakeSourceId(
  apiSources: Source[],
  metadataWidgets: WidgetMetadataResponse[],
  locationHref: URL,
) {
  const { entitySource, otherSourceIds } = apiSources.reduce(
    (acc, source) => {
      if (source.isEntityBackend && !acc.entitySource) acc.entitySource = source;
      else if (source.name === "Snowflake") acc.otherSourceIds.push(source.id!);
      return acc;
    },
    { entitySource: null as Source | null, otherSourceIds: [] as string[] },
  );

  if (!entitySource || otherSourceIds.length === 0) return apiSources;

  const widgetMetadata = metadataWidgets.filter(
    (w) => w.widgetConfig?.sourceId && otherSourceIds.includes(w.widgetConfig.sourceId),
  );

  for (const item of widgetMetadata) {
    const widgetConfig = {
      ...item.widgetConfig,
      sourceId: entitySource.id,
    };
    if (widgetConfig.endpoint) {
      widgetConfig.endpoint = patchSnowflakeEndpoint(
        widgetConfig.endpoint,
        locationHref,
      );
    }
    await patchWidgetMetadata({ widgetConfig }, item.widgetId).catch((err) => {
      console.error(
        `Failed to update widget metadata for widget ${item.widgetId}: ${err.message}`,
      );
    });
  }

  const { userApps, editUserApp } = useUserAppsStore.getState();

  for (const sourceId of otherSourceIds) {
    updateWidgetsSourceId(entitySource.id!, sourceId, locationHref);
    for (const [appId, app] of Object.entries(userApps)) {
      let hasWidget = false;
      for (const widget of app.content.widgets) {
        if (widget.sourceId === sourceId) {
          widget.sourceId = entitySource.id!;
          if (widget.endpoint) {
            widget.endpoint = patchSnowflakeEndpoint(widget.endpoint, locationHref);
          }
          hasWidget = true;
        }
      }
      if (!hasWidget) continue;

      const widgets = cloneDeep(app.content.widgets);
      await editUserApp(appId, { widgets }).catch((err) => {
        console.error(
          `Failed to update user app ${app.content.name} (${appId}): ${err.message}`,
        );
      });
    }

    await deleteApiSource(sourceId).catch((err) => {
      console.error(`Failed to delete source ${sourceId}: ${err.message}`);
    });
  }

  const { getWidgetsByAttributes, updateWidget } = useAppStore.getState();

  const selectedWidgets = getWidgetsByAttributes({ sourceName: "Snowflake" });

  for (const [dashId, widgets] of Object.entries(selectedWidgets)) {
    for (const widget of widgets) {
      if (locationHref && widget.endpoint?.url?.includes("snowflakecomputing")) {
        const endpoint = patchSnowflakeEndpoint(widget.endpoint, locationHref);
        if (endpoint?.url !== widget.endpoint?.url) updateWidget(dashId, { ...widget });
      }
    }
  }

  return [entitySource];
}
