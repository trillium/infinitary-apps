import * as m from "@shared/i18n/messages.generated";
import type { ComputerResourcesView, FseventsdReading } from "@shared/resources";
import { afterEach, describe, expect, it } from "vitest";
import { asAPagePress, pagePressesAskDevicesWhen } from "../fork_pagePress";
import { startHomeFseventsd } from "./homeFseventsd";

// Intent: the fork's Page approvals part of the plan the captain approved for
// "I can do all the consent things from any device that I determine is a part
// of my network": "No press from a page opens a prompt, a dialog or a
// terminal" on the first mate's computer's screen. The file change service's
// restart opens macOS's administrator prompt on that screen, so its card's
// button is refused for a web view page as it is for a window on another
// computer, and still starts from the first mate's own window.
// The reading is INF-8106's read-only incident, as fseventsdCards.test.ts
// holds it; the cards are the home's real owner, and nothing is restarted
// because only the check before the restart runs.
const reading: FseventsdReading = {
  pid: 4487,
  started: Date.parse("2026-11-23T20:00:00Z"),
  footprintBytes: 75 * 1024 ** 3,
  compressedBytes: 63 * 1024 ** 3,
  cpuPercent: 51,
};
const view: ComputerResourcesView = {
  computers: [
    {
      computerId: null,
      label: "Studio",
      reading: {
        status: "fresh",
        ageMs: 0,
        observation: {
          status: "sampled",
          epoch: "4f628ba3-c59a-4eb4-ae4a-d9149c87fd01",
          sequence: 2,
          sampleMs: 250,
          cpu: { logicalCpus: 10, idleFraction: 0.35 },
          memory: {
            totalBytes: 68_719_476_736,
            freeBytes: 1_073_741_824,
            swapUsedBytes: 44_882_365_645,
          },
          fseventsd: reading,
        },
      },
    },
  ],
};

afterEach(() => pagePressesAskDevicesWhen(() => true));

function home() {
  const raised: string[] = [];
  const { observe, fileEvents } = startHomeFseventsd({
    homeName: () => "Studio",
    app: { packaged: false, resourcesDir: "", appDir: "" },
    watched: () => true,
    supervisor: {
      cards: {
        hostCards: {
          raiseHostCard: (card: { id: string }) => {
            raised.push(card.id);
          },
          withdrawHostCard: () => {},
        },
        chosenAction: () => undefined,
        values: () => [],
      },
      hostOps: { setFseventsd: () => {}, setFseventsdOff: () => {} },
    } as unknown as Parameters<typeof startHomeFseventsd>[0]["supervisor"],
    settings: {
      fseventsdRestartPending: () => undefined,
      setFseventsdRestartPending: () => {},
      fseventsdAutoNoted: () => undefined,
      setFseventsdAutoNoted: () => {},
      fseventsdOptedIn: () => [],
      setFseventsdOptedIn: () => {},
    } as unknown as Parameters<typeof startHomeFseventsd>[0]["settings"],
    standIns: {},
    homeDevices: {
      pairing: { list: () => [] },
      work: {},
    } as unknown as Parameters<typeof startHomeFseventsd>[0]["homeDevices"],
  });
  observe(view);
  observe(view);
  const card = raised.find((id) => id.startsWith("file-events:home:"));
  if (!card) throw new Error("No restart card for the first mate's computer.");
  return { fileEvents, card };
}

describe("the file change service's restart card pressed on a web view page", () => {
  it("is refused before macOS's administrator prompt, and passes from the first mate's own window", () => {
    const { fileEvents, card } = home();

    expect(() => asAPagePress(() => fileEvents.check(card))).toThrow(
      m.fseventsdTerminal({ computer: "Studio" }),
    );
    expect(() => fileEvents.check(card)).not.toThrow();
  });

  it("passes for a page once the switch is off, as before", () => {
    const { fileEvents, card } = home();
    pagePressesAskDevicesWhen(() => false);

    expect(() => asAPagePress(() => fileEvents.check(card))).not.toThrow();
  });
});
