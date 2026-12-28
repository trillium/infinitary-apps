import type { HatTokenMap } from "../../lib-common/index";

export class DisabledHatTokenMap implements HatTokenMap {
  async allocateHats() {
    // Do nothing
  }

  getReadableMap() {
    return Promise.resolve({
      getTokenHats() {
        return [];
      },
      getEntries() {
        return [];
      },
      getToken() {
        throw new Error("Hat map is disabled");
      },
    });
  }

  dispose() {
    // Do nothing
  }
}
