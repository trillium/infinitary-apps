import type { RowPass, UseWhenState } from "@shared/accountUseWhen";
import { formatList } from "@shared/i18n/format";
import * as m from "@shared/i18n/messages.generated";
import { displayTaskKey } from "@shared/taskKeys";
import { useTaskKeyNames } from "../app/taskKeyNames";
import { clockWords } from "./useWhenWords";

/** What an account's row says of its live Use anyway passes: a tag, and a sentence for Why this account. */
export type UsedAnywayWords = { tag: string; why: string };

/**
 * Whose work an account's live passes are for (docs/use-when.md, "Use
 * anyway"), since its rule still holds everything else. The sentence names
 * the first mate and every task by its key; the tag counts the tasks past
 * one, so a row stays short. One end stands for every pass: each was set
 * until the account's one next reset.
 */
export function usedAnywayWords(
  passes: readonly RowPass[] | undefined,
  drawnKey: (key: string) => string,
): UsedAnywayWords | null {
  if (!passes || passes.length === 0) return null;
  const time = clockWords(Math.max(...passes.map((pass) => pass.until)));
  const firstmate = passes.some((pass) => pass.for === "firstmate")
    ? [m.settingsUseAnywayForFirstMate()]
    : [];
  const tasks = passes.filter((pass) => pass.for !== "firstmate");
  const keys = tasks.flatMap((pass) => (pass.taskKey ? [drawnKey(pass.taskKey)] : []));
  const counted = (count: number) => (count > 0 ? [m.settingsUseAnywayForTasks({ count })] : []);
  const short = tasks.length === 1 && keys.length === 1 ? keys : counted(tasks.length);
  return {
    tag: m.settingsUseWhenTagUsedAnyway({ who: formatList([...firstmate, ...short]), time }),
    why: m.settingsUseWhenWhyUsedAnyway({
      who: formatList([...firstmate, ...keys, ...counted(tasks.length - keys.length)]),
      time,
    }),
  };
}

/** `usedAnywayWords` with each key as this window draws it. */
export function useUsedAnywayWords(state: UseWhenState | undefined): UsedAnywayWords | null {
  const { labels } = useTaskKeyNames();
  return usedAnywayWords(state?.passes, (key) => displayTaskKey(key, labels));
}

/** What Why this account adds while a pass holds, after the rule's own words. */
export function UsedAnywayWhy({ state }: { state: UseWhenState | undefined }): string | null {
  const words = useUsedAnywayWords(state);
  return words && ` ${words.why}`;
}
