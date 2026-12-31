import {
  DEFAULT_DECISIONS,
  type DecisionQuestion,
  type DecisionsSettings,
} from "@shared/decisions";
import { DECISION_APPROVAL_VERSION, type DecisionUseSwitches } from "@shared/decisionUses";
import { describe, expect, it, vi } from "vitest";
import {
  type DecisionCall,
  type DecisionKeys,
  type DecisionModel,
  DecisionModels,
  type DecisionRun,
  failedAnswer,
} from "./decisionModel";

const QUESTION: DecisionQuestion = {
  type: "choice",
  instructions: "Which way does this go?",
  criteria: { left: "towards the door", right: "away from it" },
  abstain: "unsure",
  version: "q1",
};

const CALLER = { purpose: "test", use: "kind" as const };
const STATE = { facts: {} };

function model(
  id: string,
  native: boolean,
  run: (questions: Record<string, DecisionQuestion>) => DecisionRun,
  pick?: string,
): DecisionModel {
  return {
    id,
    native,
    ...(pick ? { pick } : {}),
    decide: async (_caller, _state, questions) => run(questions),
  };
}

function answering(id: string, native: boolean, value: string, pick?: string): DecisionModel {
  return model(
    id,
    native,
    (questions) => ({
      answers: Object.fromEntries(
        Object.keys(questions).map((key) => [
          key,
          { value, outcome: "answered" as const, source: `${id}/v1`, version: "q1-abc" },
        ]),
      ),
      usage: [],
    }),
    pick,
  );
}

function failing(id: string, native: boolean, reason: string): DecisionModel {
  return model(id, native, (questions) => ({
    answers: Object.fromEntries(
      Object.entries(questions).map(([key, question]) => [
        key,
        failedAnswer(question, reason, "q1-abc", `${id}/v1`),
      ]),
    ),
    usage: [],
  }));
}

function settingsPort(initial: DecisionsSettings, initialUses: DecisionUseSwitches = {}) {
  let value = initial;
  let uses = initialUses;
  return {
    getDecisions: () => value,
    setDecisions: (next: DecisionsSettings) => {
      value = next;
    },
    getDecisionUses: () => uses,
    setDecisionUses: (next: DecisionUseSwitches) => {
      uses = next;
    },
  };
}

const STORED_KEY = "ts-live-1234567890";

const KEY_PORT: { keys: DecisionKeys } = {
  keys: {
    has: () => true,
    model: (row, create) => create(row, STORED_KEY),
    set: async () => {},
    remove: async () => {},
  },
};

const NATIVE_SETTINGS: DecisionsSettings = {
  version: 1,
  answerer: { kind: "native", id: "jev" },
  egress: { jev: { enabled: true, consentedVersion: DECISION_APPROVAL_VERSION } },
};

/** A fake clock answering the given instants in order, then holding the last. */
function fakeNow(...instants: number[]) {
  let index = 0;
  let last = instants[0] ?? 0;
  return () => {
    const next = instants[index++];
    if (next !== undefined) last = next;
    return last;
  };
}

const signal = () => new AbortController().signal;

type CaptureMock = ReturnType<typeof vi.fn<(call: DecisionCall) => void>>;

/** The DecisionCall recorded by the index-th capture invocation. */
function captured(capture: CaptureMock, index: number): DecisionCall {
  const entry = capture.mock.calls[index];
  if (!entry) throw new Error(`capture was not called ${index + 1} times`);
  return entry[0];
}

describe("DecisionCall capture", () => {
  it("reports one adapted call with the questions, run, caller and state it was given", async () => {
    const capture = vi.fn<(call: DecisionCall) => void>();
    const service = new DecisionModels({
      settings: settingsPort(DEFAULT_DECISIONS),
      adapted: answering("adapted", false, "left"),
      capture,
      now: fakeNow(1000, 1040),
    });
    const answers = await service.decide(CALLER, STATE, { q: QUESTION }, signal());
    expect(answers.q).toMatchObject({ value: "left", outcome: "answered" });
    expect(capture).toHaveBeenCalledTimes(1);
    const call = captured(capture, 0);
    expect(typeof call.decision).toBe("string");
    expect(call.fallbackFor).toBeUndefined();
    expect(call.at).toBe(1000);
    expect(call.ms).toBe(40);
    expect(call.model).toEqual({ id: "adapted", native: false });
    expect(call.caller).toBe(CALLER);
    expect(call.state).toBe(STATE);
    expect(call.questions).toEqual({ q: QUESTION });
    expect(call.run.answers.q).toMatchObject({ value: "left", outcome: "answered" });
    expect(call.run.usage).toEqual([]);
  });

  it("reports a native call with its pick, and a fresh decision id per decide()", async () => {
    const capture = vi.fn<(call: DecisionCall) => void>();
    const native = answering("jev", true, "right", "jev-pick-1");
    const service = new DecisionModels({
      settings: settingsPort(NATIVE_SETTINGS),
      adapted: answering("adapted", false, "left"),
      createNative: () => native,
      ...KEY_PORT,
      capture,
      now: fakeNow(2000, 2015, 3000, 3001),
    });
    await service.decide(CALLER, STATE, { q: QUESTION }, signal());
    await service.decide(CALLER, STATE, { q: QUESTION }, signal());
    expect(capture).toHaveBeenCalledTimes(2);
    const first = captured(capture, 0);
    const second = captured(capture, 1);
    expect(first.decision).not.toBe(second.decision);
    expect(first.model).toEqual({ id: "jev", native: true, pick: "jev-pick-1" });
    expect(first.at).toBe(2000);
    expect(first.ms).toBe(15);
    expect(second.at).toBe(3000);
    expect(second.ms).toBe(1);
  });

  it("shares one decision id between the native call and the adapter fallback, marking fallbackFor", async () => {
    const capture = vi.fn<(call: DecisionCall) => void>();
    const service = new DecisionModels({
      settings: settingsPort(NATIVE_SETTINGS),
      adapted: answering("adapted", false, "left"),
      createNative: () => failing("jev", true, "rate-limited"),
      ...KEY_PORT,
      capture,
      now: fakeNow(100, 110, 200, 230),
    });
    const answers = await service.decide(CALLER, STATE, { q: QUESTION }, signal());
    expect(answers.q).toMatchObject({ value: "left", outcome: "answered" });
    expect(capture).toHaveBeenCalledTimes(2);
    const nativeCall = captured(capture, 0);
    const fallbackCall = captured(capture, 1);
    expect(fallbackCall.decision).toBe(nativeCall.decision);
    expect(nativeCall.fallbackFor).toBeUndefined();
    expect(nativeCall.model).toEqual({ id: "jev", native: true });
    expect(nativeCall.run.answers.q?.outcome).toBe("failed");
    expect(fallbackCall.fallbackFor).toBe("jev");
    expect(fallbackCall.model).toEqual({ id: "adapted", native: false });
    expect(fallbackCall.questions).toEqual({ q: QUESTION });
    expect(fallbackCall.at).toBe(200);
    expect(fallbackCall.ms).toBe(30);
  });

  it("captures the run built in the catch when the model throws", async () => {
    const capture = vi.fn<(call: DecisionCall) => void>();
    const throwing: DecisionModel = {
      id: "adapted",
      native: false,
      decide: async () => {
        throw new Error("boom");
      },
    };
    const service = new DecisionModels({
      settings: settingsPort(DEFAULT_DECISIONS),
      adapted: throwing,
      capture,
      now: fakeNow(50, 55),
    });
    const answers = await service.decide(CALLER, STATE, { q: QUESTION }, signal());
    expect(answers.q?.outcome).toBe("failed");
    expect(capture).toHaveBeenCalledTimes(1);
    const call = captured(capture, 0);
    expect(call.at).toBe(50);
    expect(call.ms).toBe(5);
    expect(call.run.answers.q?.outcome).toBe("failed");
    expect(call.run.usage).toEqual([]);
  });

  it("returns the answers as before when capture throws", async () => {
    const service = new DecisionModels({
      settings: settingsPort(DEFAULT_DECISIONS),
      adapted: answering("adapted", false, "left"),
      capture: () => {
        throw new Error("capture down");
      },
      now: fakeNow(10, 12),
    });
    const answers = await service.decide(CALLER, STATE, { q: QUESTION }, signal());
    expect(answers.q).toMatchObject({ value: "left", outcome: "answered" });
  });

  it("captures nothing when the use is switched off", async () => {
    const capture = vi.fn<(call: DecisionCall) => void>();
    const service = new DecisionModels({
      settings: settingsPort(DEFAULT_DECISIONS),
      adapted: answering("adapted", false, "left"),
      capture,
      now: fakeNow(10, 12),
    });
    service.setUse({ id: "reply-checks", on: false });
    const answers = await service.decide(
      { purpose: "Reply checks", use: "reply-checks" },
      STATE,
      { q: QUESTION },
      signal(),
    );
    expect(answers.q?.reason).toBe("use-off");
    expect(capture).not.toHaveBeenCalled();
  });

  it("captures nothing for the test question asked by check()", async () => {
    const capture = vi.fn<(call: DecisionCall) => void>();
    const offering = {
      id: "typesafe/jev-1.13",
      name: "Jev 1.13",
      vendor: "TypeSafe",
      inputPrice: 0.042,
    };
    const create = vi.fn(() => answering("openrouter", true, "left"));
    const service = new DecisionModels({
      settings: settingsPort(DEFAULT_DECISIONS),
      adapted: answering("adapted", false, "left"),
      providers: {
        signedIn: () => [{ provider: "openrouter", models: [offering] }],
        create,
        refusals: { get: () => ({}), set: () => {} },
      },
      capture,
      now: fakeNow(10, 12),
    });
    await service.setSettings({
      ...DEFAULT_DECISIONS,
      answerer: { kind: "openrouter", model: offering.id },
      egress: { openrouter: { enabled: true, consentedVersion: DECISION_APPROVAL_VERSION } },
    });
    expect(create).toHaveBeenCalledExactlyOnceWith("openrouter", offering.id);
    expect(capture).not.toHaveBeenCalled();
  });
});
