import { cleanup, render, screen } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, expect, it, vi } from "vitest";
import LoginEntry from "../../src/routes/LoginEntry";

const session = vi.hoisted(() => ({ user: null as string | null, login: vi.fn(), updateOnboarding: vi.fn() }));
vi.mock("~/lib/state/auth", () => ({ useAuthStore: { getState: () => session } }));
vi.mock("../../src/routes/login", () => ({
  default: () => <div>{session.user ?? "Sign in"}</div>,
  loginSuccess: session.login,
}));

afterEach(() => {
  cleanup();
  delete window.__QOPENBB_LOCAL_SESSION__;
  session.user = null;
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

it("leaves ordinary login and existing sessions alone", () => {
  vi.stubGlobal("fetch", vi.fn());
  render(<LoginEntry />);
  expect(screen.getByText("Sign in")).toBeTruthy();
  cleanup();
  window.__QOPENBB_LOCAL_SESSION__ = true;
  session.user = "Existing";
  render(<LoginEntry />);
  expect(screen.getByText("Existing")).toBeTruthy();
  expect(fetch).not.toHaveBeenCalled();
});

it("starts one session before mounting the login route", async () => {
  window.__QOPENBB_LOCAL_SESSION__ = true;
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ uuid: "local" })));
  session.login.mockImplementation(() => { session.user = "Local"; });
  render(<StrictMode><LoginEntry /></StrictMode>);
  expect(screen.queryByText("Sign in")).toBeNull();
  expect(await screen.findByText("Local")).toBeTruthy();
  expect(session.updateOnboarding).toHaveBeenCalledWith(false);
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(fetch).toHaveBeenCalledWith("/api/pro/local-session", expect.objectContaining({
    method: "POST", headers: { "X-QOpenBB-Local": "1" }, mode: "same-origin",
  }));
});

it.each([202, 403, 404, 500])("keeps login available on %i", async (status) => {
  window.__QOPENBB_LOCAL_SESSION__ = true;
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(null, { status })));
  render(<LoginEntry />);
  expect(await screen.findByText("Sign in")).toBeTruthy();
  expect(session.login).not.toHaveBeenCalled();
});
