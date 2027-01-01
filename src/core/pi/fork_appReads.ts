import { z } from "zod";
import type { CoreDispatch } from "../dispatcher";
import { screenReads } from "./fork_screenReads";

const taskArgs = z.strictObject({ id: z.string().min(1).max(64) });

/**
 * The fork's `app_state` reads, in one spread of `APP_READS` so a new one adds
 * no line to upstream's file: the screens (`fork_screenReads.ts`) and a task's
 * open browser.
 */
export const forkAppReads = {
  ...screenReads,
  "tasks.browser": {
    // i18n-exempt: served to the first mate, a model, never shown
    about:
      "A task's open browser by the task's id: its state, who holds it, its handle (session and generation) and the question its page asks now (ask.id is the ask number), which browser-ask-answer takes. Never its page text.",
    args: taskArgs,
    run: async (dispatch: CoreDispatch, args: unknown) => {
      const { id } = taskArgs.parse(args);
      const fact = (await dispatch("inf:tasks:detail", [id])).browser;
      if (!fact) return { browser: null };
      return {
        browser: {
          state: fact.state,
          site: fact.site,
          ...(fact.session !== undefined ? { session: fact.session } : {}),
          ...(fact.generation !== undefined ? { generation: fact.generation } : {}),
          ...(fact.state === "open" && fact.control ? { control: fact.control } : {}),
          ...(fact.state === "open" && fact.ask ? { ask: fact.ask } : {}),
        },
      };
    },
  },
};
