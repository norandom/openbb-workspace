import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import DevelopmentRoot from "../../src/routes/DevelopmentRoot";

const state = vi.hoisted(() => ({ restore: vi.fn(), updateOnboarding: vi.fn() }));
vi.mock("~/lib/state/auth", () => ({ useAuthStore: { getState: () => state } }));
vi.mock("../../src/routes/login", () => ({ loginSuccess: state.restore }));
vi.mock("../../src/components/RootLayout", () => ({ default: () => <div>Workspace</div> }));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

it("loads local state without any browser credentials or login request", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ uuid: "owner" })));
  render(<DevelopmentRoot />);
  expect(await screen.findByText("Workspace")).toBeTruthy();
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(fetch).toHaveBeenCalledWith("/api/pro/development", expect.objectContaining({
    credentials: "omit", mode: "same-origin", method: "POST",
  }));
  expect(state.restore).toHaveBeenCalledWith(expect.objectContaining({ access_token: "development" }));
});

it("offers retry instead of a login form if the owner context is unavailable", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(null, { status: 403 })));
  render(<DevelopmentRoot />);
  expect(await screen.findByRole("button", { name: /retry/i })).toBeTruthy();
  expect(document.querySelector("input")).toBeNull();
  expect(state.restore).not.toHaveBeenCalled();
});
