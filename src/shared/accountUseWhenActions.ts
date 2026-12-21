import { z } from "zod";
import { accountUseWhenSchema } from "./accountUseWhen";
import type { ActionLine } from "./actions";
import { fableAccountChangeSchema } from "./fableAccount";
import { modelUseWhenSchema } from "./modelUseWhen";
import { withOptional } from "./withOptional";

/** The Use when rules' lines, an account's and a model's, in the app action catalog (docs/use-when.md). */
export const accountUseWhenLines = {
  "account-use-when": {
    area: "intelligence",
    tier: "asked",
    change: "inf:accounts:use-when",
    current: "inf:accounts:use-when:read",
    value: z.strictObject({
      accountId: z.string().min(1),
      rule: accountUseWhenSchema.nullable(),
      deviceId: z.string().min(1).max(64).optional(),
    }),
    // i18n-exempt: served to the first mate, a model, never shown
    line: 'Set when an account may serve, as {use: "rules"|"say", when: [conditions]}; null puts it back to By the rules with no condition. "say" is Only when I say: it serves only while preferred (account-prefer). All conditions must hold: {k:"hours",from,to,days:"every"|"weekdays"|"weekends"} in the first mate\'s computer\'s time, a stretch past midnight belonging to the day it starts; {k:"keep",pct} more than pct% of its longest window left; {k:"stretch",points} at most that many points of it per stretch of its hours, or per day without hours; {k:"agents",max} at most that many agents at once on every computer; {k:"away",minutes} nobody at the captain\'s computers for that long; {k:"only",who:"crew"|"firstmate"}; {k:"tool"} only while the captain\'s Recommendation tool names the account. A share condition skips an account with no reading. The first mate\'s own account stays firstmate-account and no rule skips it for the first mate. For an account on a computer that runs work, also pass its deviceId.',
    toRequest: (v) => withOptional([v.accountId, v.rule], v.deviceId),
    readValue: (c) => c as Record<string, unknown>,
    // The rules are kept at the home by account key, so the line reads its request and the
    // handler's answer (the account's label, and where a computer's account is), not an account list.
    trailOf: ([accountId, rule], result) => {
      const { label, where } = (result ?? {}) as { label?: string; where?: string };
      const named = label ?? accountId;
      return { accountId: where ? `${named} ${where}` : named, rule };
    },
    // i18n-exempt: served to the first mate, a model, never shown
    done: (v) =>
      `account ${v.accountId} used ${v.rule === null ? "by the rules, always" : "by its rule"}`,
  },
  "model-use-when": {
    area: "intelligence",
    tier: "asked",
    change: "inf:models:use-when",
    current: "inf:models:slots",
    value: z.strictObject({
      key: z.string().regex(/^[^/]+\/.+$/),
      rule: modelUseWhenSchema.nullable(),
    }),
    // i18n-exempt: served to the first mate, a model, never shown
    line: 'Set when routing may place work on one provider/model offering, as {when: [conditions]}; null puts it back to always. All conditions must hold: {k:"hours",from,to,days:"every"|"weekdays"|"weekends"} in the first mate\'s computer\'s time, a stretch past midnight belonging to the day it starts; {k:"agents",max} at most that many agents at once on the model across all its accounts; {k:"away",minutes} nobody at the captain\'s computers for that long. A running task routed to it leaves at its next turn once its hours or nobody-here rule stops holding; a task that names the model keeps it.',
    toRequest: (v) => [v.key, v.rule],
    readValue: (c) => ({ slots: c }),
    // The answer is the slots view, which names neither the model nor its rule; the request does.
    trailOf: ([key, rule]) => ({ key, rule }),
    // i18n-exempt: served to the first mate, a model, never shown
    done: (v) => `${v.key} used ${v.rule === null ? "always" : "by its rule"}`,
  },
  "fable-account": {
    area: "intelligence",
    tier: "asked",
    change: "inf:accounts:fable",
    current: "inf:accounts:fable:read",
    value: z.strictObject({ change: fableAccountChangeSchema }),
    // i18n-exempt: served to the first mate, a model, never shown
    line: "Set the Fable account, which keeps Fable on one Claude login while every other Claude login builds, and swaps that login each week. change is {on: true|false} for its switch, {login} to give Fable to one of the value's logins from now, or {swap: true} to pass it to the next login now. The value names the login holding Fable (holder), every Claude login (logins) and when it next swaps (nextSwapAt, ms).",
    toRequest: (v) => [v.change],
    readValue: (c) => {
      const view = (c ?? {}) as {
        on?: boolean;
        holder?: string;
        nextSwapAt?: number;
        logins?: string[];
      };
      return {
        on: view.on === true,
        ...(view.holder ? { holder: view.holder } : {}),
        ...(view.nextSwapAt !== undefined ? { nextSwapAt: view.nextSwapAt } : {}),
        logins: view.logins ?? [],
      };
    },
    // The answer is the rule as it stands after the change, which names the login holding Fable.
    trailOf: ([change], result) => {
      const { on, holder } = (result ?? {}) as { on?: boolean; holder?: string };
      return { change, on: on === true, ...(holder ? { holder } : {}) };
    },
    // i18n-exempt: served to the first mate, a model, never shown
    done: (v) =>
      v.on === false
        ? "the Fable account is off"
        : v.holder
          ? `${String(v.holder)} holds Fable`
          : "the Fable account is on and waits for a second Claude login",
  },
} satisfies Record<string, ActionLine>;
