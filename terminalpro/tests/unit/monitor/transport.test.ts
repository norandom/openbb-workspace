import { expect, it, vi } from "vitest";
import { pin } from "../../../src/lib/monitor/contract";
import { monitorTransport } from "../../../src/lib/monitor/transport";

it("limits authenticated requests to the monitor bridge and validates the pin", async () => {
  const fetcher = vi.fn(async (_url: RequestInfo | URL, _init?: RequestInit) =>
    Response.json({
      ...pin,
      operations: ["resolve", "evaluate", "export"],
      schemas_sha256:
        "eca26c8a32911e00961a2dcb41389bd66c6984f0a782fdb84b7334d01974133b",
    }),
  );
  const client = monitorTransport(() => "session", fetcher);
  const signal = new AbortController().signal;
  await client.capabilities(signal);
  expect(fetcher).toHaveBeenCalledWith(
    "/modeling/v1/monitor/v1/capabilities",
    expect.objectContaining({
      method: "GET",
      signal,
      headers: { Authorization: "Bearer session" },
      cache: "no-store",
      redirect: "error",
    }),
  );
  fetcher.mockResolvedValueOnce(Response.json({ ...pin, candidates: [] }));
  const query = { ...pin, text: "DFII10", role: "macro", limit: 5 } as const;
  await client.resolve(query, signal);
  expect(fetcher).toHaveBeenLastCalledWith(
    "/modeling/v1/monitor/v1/resolve",
    expect.objectContaining({ method: "POST", body: JSON.stringify(query) }),
  );
  await expect(client.resolve({ ...query, limit: 51 }, signal)).rejects.toThrow();
  expect(fetcher).toHaveBeenCalledTimes(2);
});
it("does not send anonymous requests or expose upstream details", async () => {
  const fetcher = vi.fn(async () =>
    Response.json({ code: "private details" }, { status: 503 }),
  );
  const signal = new AbortController().signal;
  await expect(
    monitorTransport(() => null, fetcher).capabilities(signal),
  ).rejects.toThrow("access_denied");
  expect(fetcher).not.toHaveBeenCalled();
  await expect(
    monitorTransport(() => "session", fetcher).capabilities(signal),
  ).rejects.toThrow("service_unavailable");
});
