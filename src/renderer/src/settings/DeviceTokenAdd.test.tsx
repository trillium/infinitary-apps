import * as m from "@shared/i18n/messages.generated";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DeviceTokenAdd } from "./DeviceTokenAdd";

/**
 * INA-445 (setup-token-mint-on-work): a computer's group offers Add a token only where that
 * computer said it can make one, is in reach, and has no token being made already.
 */

const mini = { deviceId: "mini", reach: "in-reach" as const, setupTokenMint: true, signIns: null };
const draw = (device: Partial<typeof mini>, minting = false) =>
  renderToStaticMarkup(
    <DeviceTokenAdd device={{ ...mini, ...device }} minting={minting} who="Mac mini" />,
  );

describe("Add a token in a computer's group", () => {
  it("offers it on a computer that can make a token and is in reach", () => {
    const html = draw({});
    expect(html).toContain('data-device-add-token="mini"');
    expect(html).toContain(m.settingsClaudeTokensAdd());
  });

  it("offers nothing on a computer that did not say it can, one out of reach, or while a token is being made", () => {
    expect(draw({ setupTokenMint: undefined as unknown as boolean })).toBe("");
    expect(draw({ reach: "out-of-reach" as unknown as "in-reach" })).toBe("");
    expect(draw({}, true)).toBe("");
  });
});
