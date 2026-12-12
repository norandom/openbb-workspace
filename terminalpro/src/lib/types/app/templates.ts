import { initializeMonitor } from "~/lib/monitor/catalog";
import { z } from "zod";
import { projectEventsDocumentsLayout } from "~/lib/eventsDocuments/state";
import {
  createStoryState,
  decodeStoryState,
  encodeStoryGridItem,
  RESEARCH_STORY_ID,
} from "~/lib/modeling/storyState";
import { EVENTS_DOCUMENTS_STORY_ID } from "~/utils/nativeStorySchema";
import { ChartModelSchema, ChartViewOptionsSchema } from "./chart";
import { DataSchema } from "./table";

export const WidgetStateSchema = z
  .looseObject({
    paramOrder: z.array(z.string()).optional(),
    params: z.record(z.string(), z.any()).optional(),
    chartView: ChartViewOptionsSchema.optional(),
    chartModel: ChartModelSchema.optional(),
    columnState: DataSchema,
    filterModel: DataSchema,
    storage: z
      .looseObject({
        text: z.string().optional(),
        html: z.string().optional(),
      })
      .optional(),
  })
  .meta({ id: "WidgetState" });

export const TemplateLayoutItemSchema = z
  .looseObject({
    i: z.string(),
    x: z.number(),
    y: z.number(),
    w: z.number(),
    h: z.number(),
    minW: z.number().optional(),
    minH: z.number().optional(),
    maxW: z.number().optional(),
    maxH: z.number().optional(),
    moved: z.boolean().optional(),
    static: z.boolean().optional(),
    isDraggable: z.boolean().optional(),
    state: WidgetStateSchema.optional(),
    groups: z.array(z.string()).optional(),
  })
  .meta({ id: "Layout" });

const templateShapeDefinition = {
  template: z.literal("market-monitor").optional(),
  templateId: z.string().optional(),
  id: z
    .string()
    .regex(/^custom-.+/)
    .optional(),
  name: z.string(),
  description: z.string().optional(),
  selected_agent: z.string().optional(),
  img: z.string().optional(),
  img_dark: z.string().optional(),
  img_light: z.string().optional(),
  authentication: z.string().optional(),
  tabs: z
    .record(
      z.string(),
      z.object({
        id: z.string(),
        name: z.string(),
        layout: z.array(TemplateLayoutItemSchema),
      }),
    )
    .meta({ id: "Tabs" }),
  groups: z
    .array(
      z
        .object({
          name: z.string(),
          paramName: z.string().optional(),
          type: z.string(),
          widgetIds: z.array(z.string()).optional(),
          defaultValue: z.any().nullish(),
        })
        .meta({ id: "Group" }),
    )
    .default([])
    .optional(),
  prompts: z.array(z.string()).optional(),
  mcpServers: z
    .array(
      z.object({
        name: z.string(),
        description: z.string().optional(),
        url: z.url(),
        authType: z.enum(["oauth", "token"]).optional(),
      }),
    )
    .optional(),
  // Included in the schema so unrecognized-keys detection does not flag it as unknown.
  allowCustomization: z.boolean().optional(),
};

export const backendTemplateSchema = z
  .object({
    ...templateShapeDefinition,
    tabs: z.record(z.string(), z.object({
      id: z.string(),
      name: z.string(),
      layout: z.array(z.preprocess((raw, context) => {
        if (!raw || typeof raw !== "object" || !("i" in raw) || raw.i !== EVENTS_DOCUMENTS_STORY_ID)
          return raw;
        try {
          return projectEventsDocumentsLayout(raw as Record<string, unknown>);
        } catch (issue) {
          if (!(issue instanceof z.ZodError)) throw issue;
          for (const { path, message } of issue.issues)
            context.addIssue({ code: "custom", path, message });
          return z.NEVER;
        }
      }, TemplateLayoutItemSchema)),
    })),
  })
  .transform((val, context) => {
    if (!initializeMonitor(val)) {
      context.addIssue({ code: "custom", message: "Invalid Market Monitor template." });
      return z.NEVER;
    }
    for (const [tabId, tab] of Object.entries(val.tabs)) {
      for (const [index, layout] of tab.layout.entries()) {
        if (layout.i !== RESEARCH_STORY_ID) continue;
        const imported = layout.state?.storage?.researchStory;
        const story = imported === undefined ? createStoryState() : decodeStoryState(imported);
        if (!story) {
          context.addIssue({
            code: "custom",
            path: ["tabs", tabId, "layout", index, "state", "storage", "researchStory"],
            message: "Invalid research story configuration.",
          });
          continue;
        }
        tab.layout[index] = {
          ...encodeStoryGridItem(layout),
          groups: [],
          state: { storage: { researchStory: story } },
        };
      }
    }
    const configuredGroups = val.groups;
    if (configuredGroups?.some(({ widgetIds }) => widgetIds !== undefined)) {
      val.tabs = Object.fromEntries(
        Object.entries(val.tabs).map(([key, tab]) => [
          key,
          {
            ...tab,
            layout: tab.layout.map((layout) => ({
              ...layout,
              groups:
                layout.groups ??
                configuredGroups
                  .filter((g) => g.widgetIds?.includes(layout.i))
                  .map((g) => g.name),
            })),
          },
        ]),
      );
    }
    const layouts = Object.values(val.tabs).flatMap((tab) => tab.layout);
    if (layouts.some(({ i }) => i === EVENTS_DOCUMENTS_STORY_ID)) {
      const companionGroups = new Set(layouts.flatMap(({ i, groups }) =>
        i === EVENTS_DOCUMENTS_STORY_ID || i === "navigation_bar" ? [] : groups ?? [],
      ));
      val.groups = val.groups?.filter(({ name }) => companionGroups.has(name));
    }
    return val;
  });

export const templateSpecificationSchema = z.array(
  z.object(templateShapeDefinition).meta({ id: "AppsJson" }),
);

// Derived from the Zod schema shape so it stays in sync automatically
export const KNOWN_TEMPLATE_KEYS = new Set(Object.keys(templateShapeDefinition));
