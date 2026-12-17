import { describe, expect, it } from "vitest";
import { isAllowedOpenExternalUrl } from "./openExternal";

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

  // FORK-496: Open the page works in the app window at the address the pages serve.
  it("allows plain http to a card page's address on the tailnet, and no other http there", () => {
    const key = "#key=Zm9vYmFy_-1";
    expect(isAllowedOpenExternalUrl(`http://100.101.102.103:47627/c/pg-0123456789ab${key}`)).toBe(
      true,
    );
    expect(
      isAllowedOpenExternalUrl(`http://[fd7a:115c:a1e0::5]:47627/c/pg-0123456789ab${key}`),
    ).toBe(true);
    expect(isAllowedOpenExternalUrl("http://100.101.102.103:47627/")).toBe(false);
    expect(isAllowedOpenExternalUrl("http://100.101.102.103:47627/c/pg-0123456789ab")).toBe(false);
    expect(isAllowedOpenExternalUrl(`http://100.128.0.1:47627/c/pg-0123456789ab${key}`)).toBe(
      false,
    );
    expect(isAllowedOpenExternalUrl(`http://192.168.1.4:47627/c/pg-0123456789ab${key}`)).toBe(
      false,
    );
    expect(isAllowedOpenExternalUrl(`http://100.101.example.com/c/pg-0123456789ab${key}`)).toBe(
      false,
    );
  });

  it("rejects non-http schemes", () => {
    expect(isAllowedOpenExternalUrl("javascript:alert(1)")).toBe(false);
    expect(isAllowedOpenExternalUrl("file:///etc/passwd")).toBe(false);
    expect(isAllowedOpenExternalUrl("ftp://example.com")).toBe(false);
  });
});
