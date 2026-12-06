import { randomBytes } from "node:crypto";
import { claimLink } from "@core/devices/dial";
import type { Page } from "@playwright/test";
import { type ConnectionClient, connectClient } from "../helpers/connectionClient";

/**
 * A paired iPhone as the computer sees one: it joins with an invite, and
 * `takePushes` hands the computer the address its cards are pushed to, as the
 * phone does on each welcome (docs/phone-push.md). Until then the phone is
 * paired but not in reach and takes no push, so a card sent to it has no way to
 * arrive.
 */
export type StandInPhone = {
  takePushes: () => Promise<void>;
  close: () => Promise<void>;
};

export async function pairStandInPhone(page: Page): Promise<StandInPhone> {
  const { link } = await page.evaluate(() => window.infinitary.devices.invite({ kind: "mac" }));
  const grant = await claimLink(link, { kind: "mac", name: "Kun's iPhone", system: "ios" });
  let connection: ConnectionClient | undefined;
  return {
    takePushes: async () => {
      connection = await connectClient(grant, { system: { system: "ios" } });
      await connection.invoke("inf:devices:push", [
        {
          token: randomBytes(32).toString("hex"),
          environment: "development",
          grant: `1797811200.${randomBytes(32).toString("base64url")}`,
          key: randomBytes(32).toString("base64url"),
        },
      ]);
    },
    close: async () => void (await connection?.close()),
  };
}
