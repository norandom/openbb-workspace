import { pin } from "../../../lib/monitor/contract";
import { requireMatch } from "./amounts";

let verified: Promise<string> | undefined;
async function loadGuide() {
  const response = await fetch("/docs/market-monitor-methods.md", {
    redirect: "error",
    credentials: "same-origin",
  });
  requireMatch(response.ok);
  const bytes = await response.arrayBuffer();
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  const digest = Array.from(new Uint8Array(hash), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
  requireMatch(digest === pin.guide_sha256);
  return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
}

export async function verifiedGuide(sha256: string) {
  requireMatch(sha256 === pin.guide_sha256);
  verified ??= loadGuide().catch((error) => {
    verified = undefined;
    throw error;
  });
  return verified;
}
