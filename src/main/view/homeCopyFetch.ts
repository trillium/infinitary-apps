import type { Writable } from "node:stream";
import { type DialOptions, fetchFirstmateAsView } from "@core/devices/dial";
import { unpackInto } from "@core/update/homeCopyMac";
import type { DeviceGrant } from "@shared/devices";

/**
 * Gets the home's own bundle over this app's grant, as an app open on it as a
 * view (`FetchAppRequest.view`), and unpacks it into `into`. The home proves
 * the asker by the key this grant shows; nothing here carries a secret.
 */
export function fetchHomeCopy(grant: DeviceGrant, dial: DialOptions) {
  return async (into: string, signal: AbortSignal): Promise<void> => {
    const tar = unpackInto(into);
    try {
      await fetchFirstmateAsView(grant, tar.input as Writable, { ...dial, signal });
    } catch (error) {
      tar.input.end();
      throw error;
    }
    await tar.done;
  };
}
