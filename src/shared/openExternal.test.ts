import { describe, expect, it } from "vitest";
import { isAllowedOpenExternalUrl } from "./openExternal";

// Intent: the captain's ask that the log open in each device's browser: a window opens the address
// its first mate hands it, which is plain http on the tailnet, and still refuses every other one.
const PASS = "Ab3_-".repeat(6).concat("xy");

describe("isAllowedOpenExternalUrl", () => {
  it.each([
    `http://desk:47624/log#open=${PASS}`,
    `http://100.101.102.103:47624/log#open=${PASS}`,
    `http://desk.tail1234.ts.net:47624/log#open=${PASS}`,
    `http://[fd7a:115c:a1e0::1]:47624/log#open=${PASS}`,
    "https://example.com/",
  ])("opens %s", (url) => expect(isAllowedOpenExternalUrl(url)).toBe(true));

  it.each([
    ["another site", `http://example.com/log#open=${PASS}`],
    ["a public address", `http://100.1.2.3:47624/log#open=${PASS}`],
    ["a home network address", `http://192.168.1.12:47624/log#open=${PASS}`],
    ["another page", `http://desk:47624/#open=${PASS}`],
    ["a page under the log", `http://desk:47624/log/api/open#open=${PASS}`],
    ["a key in place of a pass", `http://desk:47624/log#key=${PASS}`],
    ["something after the pass", `http://desk:47624/log#open=${PASS}&key=x`],
    ["a query", `http://desk:47624/log?next=x#open=${PASS}`],
    ["a name and password", `http://me:secret@desk:47624/log#open=${PASS}`],
    ["another program's address", `file:///log#open=${PASS}`],
  ])("refuses %s", (_what, url) => expect(isAllowedOpenExternalUrl(url)).toBe(false));
});
