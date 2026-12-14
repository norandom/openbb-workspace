import posthog from "posthog-js";
import { useCallback } from "react";
import type { TreeItem } from "react-complex-tree";
import { useNavigate } from "react-router-dom";
import { useShallowAppStore } from "~/lib/state/app";
import { useBackendConnectorStore } from "~/lib/state/backendConnector";
import { useShallowSidebarStore } from "~/lib/state/sidebar";
import { extractCustomTemplateInfo } from "~/lib/utils/createTemplates";

export function useOpenDashboard() {
  const navigate = useNavigate();
  const getLastInnerTab = useShallowAppStore((s) => s.getLastInnerTab);
  const setActiveItem = useShallowSidebarStore((s) => s.setActiveItem);
  return useCallback(
    (item: TreeItem) => {
      if (item.isFolder) return;
      const tab = getLastInnerTab(item.index as string);
      if (posthog) {
        const templateId = item.data?.templateId;
        const { getApiSourceById } = useBackendConnectorStore.getState();
        const templateInfo = extractCustomTemplateInfo(templateId);
        const source = templateInfo.sourceId
          ? getApiSourceById(templateInfo.sourceId)
          : undefined;

        posthog.capture("sidebar_app_opened", {
          tab_id: item.index,
          tab_name: item.data?.name,
          template_id: templateId,
          tab_type: item.data?.type,
          app_type: source?.vendorApp
            ? "listed"
            : templateId?.startsWith("custom-")
              ? "user"
              : "openbb",
          listed_app_id: source?.vendorApp?.uuid,
          vendor_name: source?.vendorApp?.name,
        });
      }

      setActiveItem(item.index);
      queueMicrotask(() => navigate(`/app/${item.index}${tab ? `?tab=${tab}` : ""}`));
    },
    [getLastInnerTab, setActiveItem, navigate],
  );
}
