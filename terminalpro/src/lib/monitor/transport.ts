import type { z } from "zod";
import {
  candidates,
  capabilities,
  exportRequest,
  exportResult,
  query,
  request,
  validatedSnapshot,
} from "./contract";

export type RefreshIntent = "manual" | "scheduled";

export class MonitorError extends Error {}
export function monitorTransport(
  getToken: () => string | null | undefined,
  transport = fetch,
) {
  async function send(
    operation: "capabilities" | "resolve" | "evaluate" | "export",
    signal: AbortSignal,
    body?: unknown,
    options?: { refresh?: RefreshIntent; responseHeaders?: (values: Headers) => void },
  ) {
    const token = getToken();
    if (!token) throw new MonitorError("access_denied");
    const response = await transport(`/modeling/v1/monitor/v1/${operation}`, {
      signal,
      method: body ? "POST" : "GET",
      cache: "no-store",
      redirect: "error",
      credentials: "same-origin",
      headers: {
        Authorization: `Bearer ${token}`,
        ...(options?.refresh ? { "X-QOpenBB-Refresh": options.refresh } : {}),
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (token !== getToken() || [401, 403].includes(response.status))
      throw new MonitorError("access_denied");
    if (!response.ok) {
      const error = await response.json().catch(() => null);
      const known = [
        "timeout",
        "capacity",
        "cancelled",
        "invalid_request",
        "request_too_large",
        "acquisition_unavailable",
        "evaluation_unavailable",
        "discovery_unavailable",
      ];
      throw new MonitorError(
        response.status === 429
          ? "throttling"
          : known.includes(error?.code)
            ? error.code
            : "service_unavailable",
      );
    }
    const data: unknown = await response.json();
    if (token !== getToken()) throw new MonitorError("access_denied");
    options?.responseHeaders?.(response.headers);
    return data;
  }
  return {
    async refreshFloor(signal: AbortSignal) {
      let value: string | null = null;
      capabilities.parse(
        await send("capabilities", signal, undefined, {
          responseHeaders: (headers) => {
            value = headers.get("X-QOpenBB-Refresh-Floor-Ms");
          },
        }),
      );
      const ms = Number(value);
      if (/^[1-9]\d{0,9}$/.test(value ?? "") && ms <= 2147483647) return ms;
    },
    capabilities: async (signal: AbortSignal) =>
      capabilities.parse(await send("capabilities", signal)),
    async resolve(input: z.infer<typeof query>, signal: AbortSignal) {
      const q = query.parse(input);
      const result = candidates.parse(await send("resolve", signal, q));
      if (result.candidates.length > q.limit)
        throw new MonitorError("invalid_response");
      return result;
    },
    async evaluate(
      input: z.infer<typeof request>,
      signal: AbortSignal,
      refresh?: RefreshIntent,
    ) {
      const req = request.parse(input);
      return validatedSnapshot(req, await send("evaluate", signal, req, { refresh }));
    },
    async export(input: z.infer<typeof exportRequest>, signal: AbortSignal) {
      const req = exportRequest.parse(input);
      const result = exportResult.parse(await send("export", signal, req));
      if (
        result.status === "exported" &&
        (req.expected_revision !== result.revision ||
          req.scope !== result.scope ||
          req.scale !== result.scale)
      )
        throw new MonitorError("invalid_response");
      return result;
    },
  };
}
