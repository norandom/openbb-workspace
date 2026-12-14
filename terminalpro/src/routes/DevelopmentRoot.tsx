import { useEffect, useState } from "react";
import RootLayout from "../components/RootLayout";
import { personalFolderLinks } from "~/lib/exploration/personalFolders";
import { useAuthStore } from "~/lib/state/auth";
import { loginSuccess as restoreWorkspace } from "./login";

declare global {
  interface Window {
    __QOPENBB_DEV_MODE__?: boolean;
  }
}

async function loadWorkspace() {
  const response = await fetch("/api/pro/development", {
    method: "POST",
    mode: "same-origin",
    credentials: "omit",
    redirect: "error",
    signal: AbortSignal.timeout(20000),
  });
  if (!response.ok) throw new Error("Development context unavailable");
  const context = await response.json();
  personalFolderLinks(context.dash_sync?.owned);
  // The API client expects a nonempty token. This public marker carries no credentials.
  await restoreWorkspace({ ...context, access_token: "development", status: 200 });
  useAuthStore.getState().updateOnboarding(false);
}

let pending: Promise<void> | undefined;

export default function DevelopmentRoot() {
  const [status, setStatus] = useState<"loading" | "ready" | "failed">("loading");
  useEffect(() => {
    if (status !== "loading") return;
    let active = true;
    pending ??= loadWorkspace().finally(() => {
      pending = undefined;
    });
    void pending.then(
      () => active && setStatus("ready"),
      () => active && setStatus("failed"),
    );
    return () => {
      active = false;
    };
  }, [status]);

  if (status === "ready") return <RootLayout />;
  return (
    <main className="flex min-h-screen items-center justify-center gap-4" role="status">
      {status === "failed" ? (
        <>
          Development Workspace unavailable.
          <button type="button" onClick={() => setStatus("loading")}>Retry</button>
        </>
      ) : "Opening Workspace…"}
    </main>
  );
}
