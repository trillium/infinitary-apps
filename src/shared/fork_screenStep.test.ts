import { describe, expect, it } from "vitest";
import {
  canonicalPlace,
  handoffScreenStep,
  hostScreenStep,
  isSystemSettingsPaneAddress,
  readScreenStep,
  type ScreenStep,
  screenStepOpenKind,
  screenStepQueue,
} from "./fork_screenStep";

/**
 * Intent (the approved screen-steps plan, FORK-1511): an author's screen step
 * names a kind from the list or is refused with the kinds that pass; a
 * browser hand-off marks its card from the typed facts it holds; a System
 * Settings pane is linkable by its own address alone; the queue orders by
 * where, then tasks unblocked, then age. FORK-1935, the captain's words:
 * "have the tasks themselves differentiate whether or not they run inside
 * gated spaces in some way or if they actually need to point and click" - a
 * step says whether it needs pointer or keys.
 */

describe("an author's screen step", () => {
  it("reads where, kind, input, open and why_only_you", () => {
    expect(
      readScreenStep({
        where: "MacBook",
        kind: "privacy-switch",
        input: "pointer",
        open: "x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone",
        why_only_you: "macOS asks for your click",
      }),
    ).toEqual({
      ok: true,
      step: {
        where: "MacBook",
        kind: "privacy-switch",
        input: "pointer",
        open: "x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone",
        whyOnlyYou: "macOS asks for your click",
      },
    });
  });

  it("refuses a kind that is not in the list, naming the kinds that pass", () => {
    const read = readScreenStep({
      where: "MacBook",
      kind: "fingerprint",
      input: "none",
      why_only_you: "x",
    });
    expect(read).toEqual({
      ok: false,
      refusal:
        'screen_step.kind is "fingerprint", which is no kind of screen step; the kinds are sign-in, code, password, privacy-switch, secrets, terminal, by-hand, look.',
    });
  });

  it("refuses a missing why_only_you, a line over 160 characters and a field it has no name for", () => {
    expect(readScreenStep({ where: "ultra", kind: "look", input: "none" })).toMatchObject({
      ok: false,
      refusal: expect.stringContaining("screen_step.why_only_you needs one line"),
    });
    expect(
      readScreenStep({
        where: "ultra",
        kind: "look",
        input: "none",
        why_only_you: "x".repeat(161),
      }),
    ).toMatchObject({ ok: false });
    expect(
      readScreenStep({ where: "ultra", kind: "look", input: "none", why_only_you: "x", why: 1 }),
    ).toEqual({
      ok: false,
      refusal:
        "screen_step.why is not a field; the fields are where, kind, input, open and why_only_you.",
    });
  });

  it("refuses a step that does not say whether it needs pointer or keys, or names another input", () => {
    const named =
      "say pointer when the step needs real mouse or keyboard input on that screen, the captain's or an agent's, or none when it runs through Infinitary's own actions, the task browser, or Interceptor without clicking or typing.";
    expect(readScreenStep({ where: "MacBook", kind: "look", why_only_you: "Look" })).toEqual({
      ok: false,
      refusal: `screen_step.input is null; ${named}`,
    });
    expect(
      readScreenStep({ where: "MacBook", kind: "look", input: "mouse", why_only_you: "Look" }),
    ).toEqual({ ok: false, refusal: `screen_step.input is "mouse"; ${named}` });
  });

  it("refuses pointer at the task browser, a task's own page, and takes none there", () => {
    expect(
      readScreenStep({
        where: "Task Browser",
        kind: "sign-in",
        input: "pointer",
        why_only_you: "Only you hold the password",
      }),
    ).toEqual({
      ok: false,
      refusal:
        "screen_step.input is pointer at the task browser, which is the task's own page that no other task's input reaches; a step there takes none.",
    });
    expect(
      readScreenStep({
        where: "task browser",
        kind: "sign-in",
        input: "none",
        why_only_you: "Only you hold the password",
      }),
    ).toMatchObject({ ok: true, step: { where: "task browser", input: "none" } });
  });
});

describe("a step's address", () => {
  it("is a page, a System Settings pane or a command", () => {
    expect(screenStepOpenKind("https://github.com/login")).toBe("page");
    expect(
      screenStepOpenKind(
        "x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility",
      ),
    ).toBe("pane");
    expect(screenStepOpenKind("security add-generic-password -a me")).toBe("command");
    expect(screenStepOpenKind("http://example.com")).toBe("command");
  });

  it("accepts a pane's own address and no other address of the scheme", () => {
    expect(
      isSystemSettingsPaneAddress("x-apple.systempreferences:com.apple.Sharing-Settings.extension"),
    ).toBe(true);
    expect(isSystemSettingsPaneAddress("x-apple.systempreferences:")).toBe(false);
    expect(isSystemSettingsPaneAddress("x-apple.systempreferences:com.evil.app")).toBe(false);
    expect(isSystemSettingsPaneAddress("x-apple.systempreferences:com.apple.x?a=1 rm -rf")).toBe(
      false,
    );
    expect(isSystemSettingsPaneAddress("javascript:alert(1)")).toBe(false);
  });
});

describe("a browser hand-off's step", () => {
  it("is a sign-in when the captain signs in, with the site as its page, needing no pointer or keys in the task's own browser", () => {
    expect(
      handoffScreenStep({ site: "github.com", signIn: true, reason: "Only you know the password" }),
    ).toEqual({
      where: "task browser",
      kind: "sign-in",
      input: "none",
      open: "https://github.com",
      whyOnlyYou: "Only you know the password",
    });
  });

  it("is a step by hand otherwise, and names no page for a site that is not a host", () => {
    expect(
      handoffScreenStep({ site: "the Burst page", reason: "A  code  arrives\nby mail" }),
    ).toEqual({
      where: "task browser",
      kind: "by-hand",
      input: "none",
      whyOnlyYou: "A code arrives by mail",
    });
  });
});

describe("the facts the host reads", () => {
  it("reads nothing from a card that holds none", () => {
    expect(
      hostScreenStep({ id: "card-task-1", requiredActions: [] }, { home: () => "MacBook" }),
    ).toBeUndefined();
  });
});

describe("a host mark with a place the schema would refuse", () => {
  it("leaves a Secrets card unmarked for a blank home name instead of throwing, and cuts one past 64 characters", () => {
    expect(hostScreenStep({ id: "card-secrets-ask-t-x" }, { home: () => "  " })).toBeUndefined();
    expect(
      hostScreenStep({ id: "card-secrets-ask-t-x" }, { home: () => "m".repeat(90) })?.where,
    ).toHaveLength(64);
  });
});

describe("a place as it is stored", () => {
  it("keeps the task browser and the phone in one form whatever the author's case", () => {
    expect(canonicalPlace(" Task Browser ")).toBe("task browser");
    expect(canonicalPlace("PHONE")).toBe("phone");
    expect(canonicalPlace("MacBook")).toBe("MacBook");
  });
});

describe("the queue's order", () => {
  const step = (where: string): ScreenStep => ({ where, kind: "look", whyOnlyYou: "Look" });
  const at = (id: string, where: string, createdAt: number, taskId?: string) => ({
    id,
    createdAt,
    screenStep: step(where),
    ...(taskId ? { taskId } : {}),
  });

  it("goes by where, then tasks unblocked, then age: the task browser, the first mate's computer, the others, the phone", () => {
    const unblocks = new Map([
      ["t-many", 3],
      ["t-one", 1],
    ]);
    const order = screenStepQueue(
      [
        at("phone", "phone", 1),
        at("browser-old", "task browser", 1),
        at("ultra-new", "ultra", 9),
        at("macbook-none", "MacBook", 5),
        at("macbook-one", "MacBook", 8, "t-one"),
        at("macbook-many", "MacBook", 9, "t-many"),
        at("macbook-old", "MacBook", 2),
      ],
      (taskId) => unblocks.get(taskId) ?? 0,
      { home: "MacBook" },
    ).map((one) => one.id);
    expect(order).toEqual([
      "browser-old",
      "macbook-many",
      "macbook-one",
      "macbook-old",
      "macbook-none",
      "ultra-new",
      "phone",
    ]);
  });

  it("puts the window's own computer before the task browser and the first mate's computer", () => {
    const order = screenStepQueue(
      [
        at("macbook", "MacBook", 1),
        at("browser", "task browser", 1),
        at("studio", "m1studio1", 1),
        at("ultra", "ultra", 1),
      ],
      () => 0,
      { own: ["M1Studio1", "Studio"], home: "macbook" },
    ).map((one) => one.id);
    expect(order).toEqual(["studio", "browser", "macbook", "ultra"]);
  });
});
