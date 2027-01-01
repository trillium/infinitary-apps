import { z } from "zod";
import { accountUseWhenSchema } from "./accountUseWhen";

/**
 * Each Claude account's rules as a panel reads them (`claude.rules`;
 * docs/fork_account-models.md, "What a panel reads"): its Use when rule and,
 * while Account model rules is on, its model rules, with the computer its
 * sign-in is on. Built field by field at the home (`panelAccountRules`), so
 * a field added to the rules' own view stays away from panels until this
 * shape names it. It never carries a login email, an account id, an account
 * key or a token.
 */
export const panelAccountRulesSchema = z.strictObject({
  /** The switch: off, the saved model rules stay and no account carries `modelRules`. */
  modelRulesOn: z.boolean(),
  accounts: z.array(
    z.strictObject({
      /** What `quota.snapshot` calls the account ("Account 2"); absent where it names none. */
      accountLabel: z.string().optional(),
      /** The computer its sign-in is on, as Settings says it; absent for the first mate's own computer. */
      where: z.string().optional(),
      useWhen: accountUseWhenSchema,
      /** Each list as Settings draws it, the models as saved (`claude-fable-*`); a list with no model is absent. */
      modelRules: z
        .strictObject({
          runsOnly: z.array(z.string()).optional(),
          onlyAccountThatRuns: z.array(z.string()).optional(),
          oneOfTheAccountsThatRun: z.array(z.string()).optional(),
          neverRuns: z.array(z.string()).optional(),
        })
        .optional(),
    }),
  ),
});
export type PanelAccountRulesView = z.infer<typeof panelAccountRulesSchema>;
