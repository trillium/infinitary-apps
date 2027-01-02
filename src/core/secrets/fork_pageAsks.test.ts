import { generateKeyPairSync, sign } from "node:crypto";
import { rm } from "node:fs/promises";
import * as m from "@shared/i18n/messages.generated";
import { SECRET_DEVICE_WORDS, SECRETS_KEYRING_WORDS, SECRETS_WORDS } from "@shared/secrets";
import { afterEach, describe, expect, it, vi } from "vitest";
import { disposableCustody } from "../../../tests/helpers/disposableCustody";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { fixture, INPUT, TOKEN } from "../../../tests/helpers/settingsHome";
import { asAView } from "../askedFromAView";
import { asAPagePress, pagePressesAskDevicesWhen } from "../fork_pagePress";
import { hostEnv } from "../hostEnv";
import { approvalCode, decisionMessage } from "./approvals";
import type { ApprovalDevice } from "./authority";
import type { SecretClipboard } from "./clipboard";
import { SIGNED_SECRET_REMOVALS } from "./fromAWindow";
import { ProtectedSecrets } from "./protected";
import { SecretsSettings } from "./settings";
import { ask, boxes, fixture as rowsHome, scriptFolder } from "./settingsTestKit";

// Intent: the fork's Page approvals part of the plan the captain approved for
// "I can do all the consent things from any device that I determine is a part
// of my network": a web view page counted as the first mate's computer's own
// window, so a page's Only this time, Secrets upkeep and approver setup raised
// Touch ID or the password on a screen nobody sits at. With the switch on (its
// default) a page's press asks no confirmation, file chooser or store prompt
// there, changes nothing, and says where it can be allowed; an approving
// device's own signature still runs the use. Off, a page asks as before.
// The controller, its owner and the phone's P-256 key are real; custody, the
// system confirmation, the file choosers, the clipboard and the store's
// prompt are counting stand-ins. A page's request runs as the web view runs
// one (`asAPagePress`, src/main/webView/start.ts).
const PHONE = "8F3C2A1E-5B7D-4C9A-9E21-0D4B6F8A7C35";
const PAGE_CANNOT = "A web view page cannot confirm it is you";
const UPKEEP = `${PAGE_CANNOT}. Do this in Infinitary on the computer where your first mate lives, or on a Mac or Windows PC set up to approve secret uses.`;

const phoneKey = () => {
  const pair = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  return {
    privateKey: pair.privateKey,
    key: pair.publicKey.export({ format: "der", type: "spki" }).toString("base64"),
  };
};

/** Whether any of these drawings says this computer's prompt is open, which hides the card's answers. */
const saysAPromptIsOpen = (drawn: readonly { body: string }[]) =>
  drawn.some((card) => card.body.includes(m.secretsApprovalPromptOpen()));

afterEach(() => pagePressesAskDevicesWhen(() => true));

describe("a secret use's card pressed on a web view page", () => {
  const waitingUse = async (f: ReturnType<typeof fixture>, id: string) => {
    const asked = await f.request(id, "planning-task");
    const card = () => f.cards.findLast((one) => one.id === `card-secrets-use-${asked.request}`);
    const state = async () =>
      (await f.settings.view()).uses.find((one) => one.request === asked.request)?.state;
    return { asked, card, state };
  };

  it("asks no confirmation on this computer, keeps every answer and names the enrolled phone, whose signature then runs the use", async () => {
    const f = fixture();
    await f.settings.put(INPUT);
    const phone = phoneKey();
    await f.settings.enroll({ device: PHONE, label: "Kun’s iPhone", key: phone.key });
    await f.click(SECRET_DEVICE_WORDS.confirm);
    const use = await waitingUse(f, "page-read");
    const offered = use.card()?.actions.map((action) => action.label);
    const before = f.confirms();
    const drawn = f.cards.length;

    await asAPagePress(() => f.click(SECRETS_WORDS.once, use.card()));

    expect(f.confirms()).toBe(before);
    expect(saysAPromptIsOpen(f.cards.slice(drawn))).toBe(false);
    expect(f.sent).toEqual([]);
    expect(await use.state()).toBe("waiting");
    expect(use.card()?.actions.map((action) => action.label)).toEqual(offered);
    expect(use.card()?.body).toContain(`${PAGE_CANNOT}, so allow from Kun’s iPhone.`);

    const approvals = await f.settings.approvals(PHONE);
    const waiting = approvals.waiting.find((one) => one.request === use.asked.request);
    if (!waiting?.nonce || !approvals.home) throw new Error("No challenge for the enrolled phone.");
    const signature = sign(
      "sha256",
      Buffer.from(
        decisionMessage({
          home: approvals.home,
          device: PHONE,
          generation: 1,
          request: waiting.request,
          digest: waiting.digest,
          nonce: waiting.nonce,
          expires: waiting.expires,
        }),
      ),
      { key: phone.privateKey, dsaEncoding: "der" },
    ).toString("base64");
    const decided = await f.settings.decideRemotely({
      kind: "allow",
      request: waiting.request,
      device: PHONE,
      generation: 1,
      nonce: waiting.nonce,
      signature,
    });
    expect(["executing", "completed"]).toContain(decided.state);
    await vi.waitFor(() => expect(f.ended).toHaveLength(1));
    expect(f.ended[0]?.receipt.state).toBe("completed");
    expect(f.sent).toEqual([`Bearer ${TOKEN}`]);
    expect(f.confirms()).toBe(before);
  });

  it("with no approving device says to allow on the first mate's computer or set one up, and a press there still runs the use", async () => {
    const f = fixture();
    await f.settings.put(INPUT);
    const use = await waitingUse(f, "page-read-alone");

    await asAPagePress(() => f.click(SECRETS_WORDS.once, use.card()));

    expect(f.confirms()).toBe(0);
    expect(await use.state()).toBe("waiting");
    expect(use.card()?.body).toContain(
      `${PAGE_CANNOT}. Allow in Infinitary on the computer where your first mate lives, or set up a phone, Mac or Windows PC to approve secret uses in Settings → Devices.`,
    );

    await f.click(SECRETS_WORDS.once, use.card());
    expect(f.confirms()).toBe(1);
    expect(f.sent).toEqual([`Bearer ${TOKEN}`]);
  });

  it("leaves a card of several uses waiting too, every row unrun, until a press on the first mate's computer", async () => {
    const f = rowsHome();
    await f.put("release-key");
    const w = await scriptFolder();
    const asked = [
      await ask(f, w, "task-1", "u1", ["/bin/sh", w.script, "--n1"]),
      await ask(f, w, "task-2", "u2", ["/bin/sh", w.script, "--n2"]),
    ];
    const requests = asked.map((one) => one.request);
    const card = () => f.up().find((one) => one.id.startsWith("card-secrets-use-"));
    const offered = card()?.actions.map((action) => action.label);
    const drawn = f.cards.length;

    await asAPagePress(() => f.click(SECRETS_WORDS.once, card(), boxes(requests)));

    expect(f.confirms()).toBe(0);
    expect(saysAPromptIsOpen(f.cards.slice(drawn))).toBe(false);
    expect(await Promise.all(requests.map((request) => f.state(request)))).toEqual([
      "waiting",
      "waiting",
    ]);
    expect(await w.ran()).toEqual([]);
    expect(card()?.actions.map((action) => action.label)).toEqual(offered);
    expect(card()?.body).toContain(`${PAGE_CANNOT}. Allow in Infinitary on`);

    await f.click(SECRETS_WORDS.once, card(), boxes(requests));
    for (const request of requests) await f.ended(request);
    expect(f.confirms()).toBe(1);
    expect(await w.ran()).toEqual(["--n1", "--n2"]);
  });

  it("holds Allow for this task and Always allow too, and saves no decision", async () => {
    const f = rowsHome();
    await f.put("release-key");
    const w = await scriptFolder();
    const asked = await ask(f, w, "task-1", "u1", ["/bin/sh", w.script, "--n1"]);
    const card = () => f.up().find((one) => one.id.startsWith("card-secrets-use-"));

    for (const yes of [SECRETS_WORDS.task, SECRETS_WORDS.always]) {
      await asAPagePress(() => f.click(yes, card()));
      expect(await f.state(asked.request)).toBe("waiting");
      expect(card()?.body).toContain(`${PAGE_CANNOT}. Allow in Infinitary on`);
    }

    expect(f.confirms()).toBe(0);
    const view = await f.settings.view();
    expect(view.alwaysAllowed ?? []).toEqual([]);
    expect(view.rules).toEqual([]);
    expect(await w.ran()).toEqual([]);
  });

  it("asks this computer's confirmation as before once the switch is off", async () => {
    const f = fixture();
    await f.settings.put(INPUT);
    const use = await waitingUse(f, "page-read-switch-off");
    pagePressesAskDevicesWhen(() => false);

    await asAPagePress(() => f.click(SECRETS_WORDS.once, use.card()));

    expect(f.confirms()).toBe(1);
    expect(f.sent).toEqual([`Bearer ${TOKEN}`]);
  });
});

describe("Secrets upkeep asked from a web view page", () => {
  const choosers = () => {
    const chosen = { save: 0, restore: 0 };
    return {
      chosen,
      recovery: {
        chooseSave: async () => {
          chosen.save += 1;
          return undefined;
        },
        chooseRestore: async () => {
          chosen.restore += 1;
          return undefined;
        },
      },
    };
  };

  it("opens no file chooser and asks nothing for Save encrypted backup and Restore from backup", async () => {
    const f = fixture();
    await f.settings.put(INPUT);
    const { chosen, recovery } = choosers();
    const settings = f.make(true, recovery);

    const backup = await asAPagePress(() => settings.action({ kind: "backup-recovery" }));
    const restore = await asAPagePress(() => settings.action({ kind: "restore-recovery" }));

    expect(backup.message).toBe(UPKEEP);
    expect(restore.message).toBe(UPKEEP);
    expect(restore.entries.map((entry) => entry.label)).toEqual([INPUT.label]);
    expect(chosen).toEqual({ save: 0, restore: 0 });
    expect(f.confirms()).toBe(0);

    // The same controller still opens its chooser for the first mate's computer's own window.
    await settings.action({ kind: "backup-recovery" });
    expect(chosen).toEqual({ save: 1, restore: 0 });
  });

  it("does not start a tampered store over", async () => {
    const f = fixture();
    await f.settings.put(INPUT);
    await rm(f.dir, { recursive: true });
    const settings = f.make();
    expect((await settings.view()).availability).toBe("tampered");

    const asked = await asAPagePress(() => settings.action({ kind: "start-over" }));

    expect(asked.message).toBe(UPKEEP);
    expect(asked.availability).toBe("tampered");
    expect(f.confirms()).toBe(0);
  });

  it("copies no value to this computer's clipboard", async () => {
    const f = fixture();
    const held: { value: string | null } = { value: null };
    const clipboard: SecretClipboard = {
      concealed: true,
      write: async (value) => {
        held.value = value.toString();
        return true;
      },
      clear: async () => {
        held.value = null;
      },
    };
    const settings = f.make(true, undefined, clipboard);
    await settings.put(INPUT);
    const entry = (await settings.view()).entries[0];
    if (!entry) throw new Error("No row to copy.");

    const view = await asAPagePress(() =>
      settings.action({
        kind: "copy",
        ref: entry.ref,
        version: entry.version,
        revision: entry.revision,
      }),
    );

    expect(held.value).toBeNull();
    expect(view.copied).toBeUndefined();
    expect(view.message).toBe(UPKEEP);
    expect(f.confirms()).toBe(0);
  });

  it("saves no Always allowed rule when its question is answered on a page, and says where to confirm", async () => {
    const f = fixture();
    await f.settings.put(INPUT);
    await f.settings.action({ kind: "always-on", ref: INPUT.ref });

    const answered = await asAPagePress(() => f.answer(SECRETS_WORDS.always));

    expect(answered.alwaysAllowed ?? []).toEqual([]);
    expect(answered.message).toBe(UPKEEP);
    expect(f.confirms()).toBe(0);
  });

  it("enrolls no approving device when its code card's Confirm and allow is pressed on a page", async () => {
    const f = fixture();
    await f.settings.put(INPUT);
    const { key } = phoneKey();
    await f.settings.enroll({ device: PHONE, label: "Kun’s iPhone", key });

    const card = f.cards.at(-1);
    await asAPagePress(() => f.click(SECRET_DEVICE_WORDS.confirm));

    const view = await f.settings.view();
    expect(view.devices).toEqual([]);
    expect(view.message).toBe(UPKEEP);
    expect(f.confirms()).toBe(0);
    // The card is raised again with its code and the line, so the setup can still be confirmed where a person can.
    const again = f.cards.at(-1);
    expect(again).not.toBe(card);
    expect(again?.id).toBe(card?.id);
    expect(again?.body).toContain(approvalCode(key));
    expect(again?.body).toContain(UPKEEP);
    await f.click(SECRET_DEVICE_WORDS.confirm);
    expect((await f.settings.view()).devices.map((d) => d.label)).toEqual(["Kun’s iPhone"]);
  });

  it("hands a removal confirmed on a page to the approving Mac's window, and asks nothing on this computer", async () => {
    const keys = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
    const mac: ApprovalDevice = {
      device: "planning-mac-key",
      label: "Planning Mac",
      paired: "planning-mac-window",
      generation: 1,
      publicKey: keys.publicKey.export({ format: "der", type: "spki" }).toString("base64"),
    };
    let confirms = 0;
    const backend = await ProtectedSecrets.open({
      dir: scratchDir("fork-page-removal-"),
      custody: disposableCustody(),
      initialize: true,
      environment: hostEnv,
      authentication: {
        available: async () => true,
        confirm: async () => {
          confirms += 1;
          return true;
        },
      },
    });
    const proposal = backend.proposeAuthority({ rules: [], devices: [mac], alwaysAllowed: [] });
    if (!proposal) throw new Error("No authority to save.");
    const proof = await backend.confirmAuthority(proposal.digest, Date.now() + 1_000, "Enroll");
    expect(await backend.saveAuthority(proposal.authority, proof)).toBe("stored");
    const settings = new SecretsSettings({
      open: async () => backend,
      approvingMac: (pair) => pair === mac.paired,
      raise: () => {},
      withdraw: () => {},
      changed: () => {},
    });
    const before = confirms;

    const asked = await asAPagePress(() =>
      settings.action({ kind: "forget-device", device: mac.device }),
    );
    if (!asked.question) throw new Error("No removal question on the page.");
    const pass = asked.question.confirm.pass;
    await asAPagePress(() => settings.action({ kind: "answer", pass }));

    expect(confirms).toBe(before);
    expect(backend.authority()).toMatchObject({ devices: [mac] });
    const onTheMac = await asAView(() => settings.view(), {
      view: mac.paired,
      changes: [SIGNED_SECRET_REMOVALS],
    });
    expect(onTheMac.question).toMatchObject({
      about: { kind: "device", device: mac.device },
      handedOff: true,
    });
  });

  it("runs no store prompt for Unlock in Settings", async () => {
    const custody = disposableCustody();
    const dir = scratchDir("fork-page-unlock-");
    let prompts = 0;
    const settings = new SecretsSettings({
      open: (initialize) =>
        ProtectedSecrets.open({
          dir,
          custody,
          initialize,
          environment: () => ({}),
          authentication: { available: async () => true, confirm: async () => true },
        }),
      // The store's prompt, answered at once by someone at this computer's screen.
      unlock: async () => {
        prompts += 1;
        custody.state = "open";
        return "opened";
      },
      homeName: () => "Studio",
      raise: () => {},
      withdraw: () => {},
      changed: () => {},
    });
    await settings.put(INPUT);
    custody.state = "locked";
    expect((await settings.view()).availability).toBe("locked");

    const asked = await asAPagePress(() => settings.action({ kind: "unlock" }));

    expect(prompts).toBe(0);
    expect(asked.availability).toBe("locked");
    // The words fork_unlockElsewhere.test.ts holds for a card's Unlock pressed away from that screen.
    expect(asked.message).toBe(SECRETS_KEYRING_WORDS.screenThere("Studio"));

    await settings.action({ kind: "unlock" });
    expect(prompts).toBe(1);
  });
});
