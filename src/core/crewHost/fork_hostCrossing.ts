import { keepsConversations } from "../claude/fork_keptSwitch";
import type { CreatedBranches } from "../forge/gitEndpoint/keys";
import type { PLACED_SPEC_FIELDS } from "../placed/sessionCrossing";
import type { ContractStamp, SessionSpec } from "../session/session";

/**
 * What crosses to a crew host beside what crosses to every computer that runs
 * work (`PLACED_SPEC_FIELDS`, src/core/placed/sessionCrossing.ts): a host is on
 * the home's own computer, so what another computer makes for itself the app
 * makes here and names as the conversation opens. Everything else stays or
 * crosses as it does there. The build fails for a field that comes to cross to
 * every computer, which then needs no row here.
 */
type Fields = typeof PLACED_SPEC_FIELDS;
type StaysElsewhere = {
  [K in keyof Fields]: Fields[K] extends { readonly stays: string } ? K : never;
}[keyof Fields];

export const HOSTED_SPEC_FIELDS = [
  "cwd",
  "scratch",
  // The commit name of its shell, which the app reads from its connections.
  "shell",
  // That the app wants to hear each file the conversation is about to write.
  "edits",
] as const satisfies readonly StaysElsewhere[];

/** What the app made or chose for a task's conversation, sent with its open. */
export type NamedToHost = {
  cwd: string;
  scratch: string;
  env?: Record<string, string>;
  /**
   * The home's own stamp, on the instructions and tools it served: one made
   * again in the host would differ by what only the host's copy of the tools
   * holds, and a conversation would start over as it first opened there.
   */
  stamp?: ContractStamp;
  edits?: true;
  /** "Update without stopping the crew", as the app reads it now (`fork_keptSwitch.ts`). */
  keeps?: true;
  /** The home's folder of approved hook files, which its hooks run from here as they do there. */
  hookCopies?: string;
  /** The branches it created through this computer's git endpoint so far, by repository. */
  created?: CreatedBranches;
};

/** The variables of the app's own shell a host's shell is given: the rest name the app's channel and keys. */
const CARRIED_ENV = /^GIT_(AUTHOR|COMMITTER)_(NAME|EMAIL)$/;

export function namedToHost(spec: SessionSpec): NamedToHost {
  const env = Object.entries(spec.shell?.env ?? {}).filter(([name]) => CARRIED_ENV.test(name));
  const stamp = spec.shape.turns === "rolling" ? spec.shape.record.stamp : undefined;
  return {
    cwd: spec.cwd,
    scratch: spec.scratch ?? spec.cwd,
    ...(env.length > 0 ? { env: Object.fromEntries(env) } : {}),
    ...(stamp ? { stamp } : {}),
    ...(spec.edits ? { edits: true } : {}),
    ...(keepsConversations() ? { keeps: true } : {}),
    ...(spec.hooks?.context.copies ? { hookCopies: spec.hooks.context.copies } : {}),
  };
}
