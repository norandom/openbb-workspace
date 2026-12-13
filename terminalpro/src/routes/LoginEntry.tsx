import { useEffect, useState } from "react";
import { useAuthStore } from "~/lib/state/auth";
import { isLoggedIn } from "~/types/auth.type";
import LoginPage, { loginSuccess } from "./login";

declare global {
  interface Window {
    __QOPENBB_LOCAL_SESSION__?: boolean;
  }
}

async function startLocalSession(retries = 12): Promise<void> {
  const response = await fetch("/api/pro/local-session", {
    method: "POST",
    headers: { "X-QOpenBB-Local": "1" },
    mode: "same-origin",
    redirect: "error",
    signal: AbortSignal.timeout(15000),
  });
  // nginx can serve the application while the API is still starting.
  if (response.status === 502 && retries > 0) {
    await new Promise((resolve) => setTimeout(resolve, 1000));
    return startLocalSession(retries - 1);
  }
  if (response.status !== 200) return;
  const data = { ...(await response.json()), status: response.status };
  if (isLoggedIn(data) && !data.force_2fa && !data.temporary_password) {
    // A fresh development database has no profile. Leave its stored answers intact.
    await loginSuccess(data);
    useAuthStore.getState().updateOnboarding(false);
  }
}

let pending: Promise<void> | undefined;

export default function LoginEntry() {
  const [waiting, setWaiting] = useState(
    () => window.__QOPENBB_LOCAL_SESSION__ === true && !useAuthStore.getState().user,
  );

  useEffect(() => {
    if (!waiting) return;
    // Strict Mode can mount twice. A second login would revoke the first session.
    pending ??= startLocalSession()
      .catch(() => undefined)
      .finally(() => {
        pending = undefined;
      });
    void pending.then(() => setWaiting(false));
  }, [waiting]);

  return waiting ? null : <LoginPage />;
}
