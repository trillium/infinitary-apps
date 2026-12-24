import { describe, expect, it, vi } from "vitest";
import {
  isAllowedOpenExternalUrl,
  isAllowedWindowOpenUrl,
  linkedComputerNames,
} from "./openExternal";

describe("isAllowedOpenExternalUrl", () => {
  it("allows any https host", () => {
    expect(isAllowedOpenExternalUrl("https://example.com")).toBe(true);
    expect(isAllowedOpenExternalUrl("https://github.com/acme/repo")).toBe(true);
  });

  it("allows http loopback", () => {
    expect(isAllowedOpenExternalUrl("http://localhost:5173/callback")).toBe(true);
    expect(isAllowedOpenExternalUrl("http://127.0.0.1/")).toBe(true);
    expect(isAllowedOpenExternalUrl("http://[::1]/")).toBe(true);
  });

  it("allows http localhost subdomains", () => {
    expect(isAllowedOpenExternalUrl("http://app.localhost:1355/")).toBe(true);
    expect(isAllowedOpenExternalUrl("http://task-1.soapbox.localhost:1355/a?b=c")).toBe(true);
  });

  it("rejects localhost lookalikes", () => {
    expect(isAllowedOpenExternalUrl("http://localhost.example.com/")).toBe(false);
    expect(isAllowedOpenExternalUrl("http://evillocalhost/")).toBe(false);
  });

  it("rejects http to the public internet and lookalike hosts", () => {
    expect(isAllowedOpenExternalUrl("http://example.com")).toBe(false);
    expect(isAllowedOpenExternalUrl("http://localhost.evil.com/")).toBe(false);
  });

  it("rejects non-http schemes", () => {
    expect(isAllowedOpenExternalUrl("javascript:alert(1)")).toBe(false);
    expect(isAllowedOpenExternalUrl("file:///etc/passwd")).toBe(false);
    expect(isAllowedOpenExternalUrl("ftp://example.com")).toBe(false);
  });
});

// A Tailscale short name with a port opens from a card in plain http, but
// only to the person's own computers (infinitary-labs/infinitary-apps#660).
describe("isAllowedWindowOpenUrl", () => {
  const macbook = async () => new Set(["macbook"]);

  it("opens plain http to one of the person's computers by its short name", async () => {
    await expect(isAllowedWindowOpenUrl("http://macbook:8300/status", macbook)).resolves.toBe(true);
  });

  it("refuses plain http to a short name that is not one of the person's computers", async () => {
    await expect(isAllowedWindowOpenUrl("http://printer:8300", macbook)).resolves.toBe(false);
  });

  it("refuses plain http to a computer name when the names cannot be read", async () => {
    const unreadable = () => Promise.reject(new Error("no first mate"));
    await expect(isAllowedWindowOpenUrl("http://macbook:8300", unreadable)).resolves.toBe(false);
  });

  it("decides https, loopback and other schemes without reading the names", async () => {
    const read = vi.fn(macbook);
    await expect(isAllowedWindowOpenUrl("https://example.com", read)).resolves.toBe(true);
    await expect(isAllowedWindowOpenUrl("http://localhost:5173", read)).resolves.toBe(true);
    await expect(isAllowedWindowOpenUrl("file:///etc/passwd", read)).resolves.toBe(false);
    expect(read).not.toHaveBeenCalled();
  });
});

// The captain asked that a computer's address such as macbook:4380/card-layouts/
// in a card open with no agent work, behind an Appearance switch that is on
// by default; off, the gate opens no computer by its short name either.
describe("linkedComputerNames", () => {
  const read = (look: { computerLinks?: boolean }) => ({
    look: async () => look,
    devices: async () => [
      { name: "macbook", system: "macos" },
      { name: "mini1", remoteLogin: "sam@mini1", system: "macos" },
      { name: "Sam's iPhone", system: "ios" },
    ],
    own: async () => ({ name: "Mac Studio", chosen: "ultra" }),
  });

  it("names the person's computers while the look leaves computer links on", async () => {
    expect([...(await linkedComputerNames(read({})))].sort()).toEqual([
      "macbook",
      "mini1",
      "ultra",
    ]);
    expect([...(await linkedComputerNames(read({ computerLinks: true })))].sort()).toEqual([
      "macbook",
      "mini1",
      "ultra",
    ]);
  });

  it("names none while the look turns computer links off, so the gate refuses the address", async () => {
    const off = () => linkedComputerNames(read({ computerLinks: false }));
    expect((await off()).size).toBe(0);
    await expect(isAllowedWindowOpenUrl("http://macbook:4380/card-layouts/", off)).resolves.toBe(
      false,
    );
    await expect(isAllowedWindowOpenUrl("https://example.com/guide", off)).resolves.toBe(true);
  });
});
