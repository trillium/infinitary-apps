import * as m from "@shared/i18n/messages.generated";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import { useShellStore } from "../app/store";
import type { ArrivalReach } from "./accountArrival";
import { DeviceTokenAdd } from "./DeviceTokenAdd";

/**
 * INA-445 (setup-token-mint-on-work): a computer's group offers Add a token only where that
 * computer said it can make one, is in reach, and has no token being made already.
 */

const mini = { deviceId: "mini", reach: "in-reach" as const, setupTokenMint: true, signIns: null };
const draw = (device: Partial<typeof mini>, minting = false, reach: ArrivalReach = "in-reach") =>
  renderToStaticMarkup(
    <DeviceTokenAdd
      device={{ ...mini, ...device }}
      minting={minting}
      who="Mac mini"
      waitReach={reach}
    />,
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

// A static render reads the store's initial state, so the landed request is lent to it there.
function landed() {
  Object.assign(useShellStore.getInitialState(), {
    pendingMintToken: { name: "alex@example.com", computer: "mini" },
  });
}
afterEach(() => Object.assign(useShellStore.getInitialState(), { pendingMintToken: null }));

describe("a card's request waiting on a computer that is not in reach", () => {
  const away = { reach: "out-of-reach" as unknown as "in-reach", signIns: null };

  it("says the computer is out of reach, with Cancel, instead of drawing nothing", () => {
    landed();
    const html = draw(away, false, "away");
    expect(html).toContain('data-arrival-wait="away"');
    expect(html).toContain(m.accountsArrivalAway({ computer: "Mac mini" }));
    expect(html).toContain(m.settingsDevicesCancel());
  });

  it("reads reconnecting for a computer in reach that has not reported yet", () => {
    landed();
    const html = draw({ signIns: null }, false, "in-reach");
    expect(html).toContain('data-arrival-wait="connecting"');
  });

  it("is dropped when Settings closes, so a later visit starts no mint unasked", () => {
    useShellStore.setState({
      view: "settings",
      pendingMintToken: { name: "alex@example.com", computer: "mini" },
    });
    useShellStore.setState({ view: "home" });
    expect(useShellStore.getState().pendingMintToken).toBeNull();
  });
});
