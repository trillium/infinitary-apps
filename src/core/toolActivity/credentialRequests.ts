import { hiddenAccountWords } from "@shared/fork_accountCommandWords";
import { CORE_INVOKE_CHANNELS, type CoreInvokeChannel, invokeContract } from "@shared/ipc";

/**
 * Requests the feed shows by name alone, because a key can travel in them
 * (docs/tool-activity.md, "What a call keeps"). No redaction rule can tell
 * such a key from other words when its issuer has no known format and it
 * comes as a field named only `key`, a header's `value` or a bare argument,
 * so the arguments are hidden whole. The answer is hidden with them: a
 * refusal quotes the value it refuses, and a server's own error can repeat
 * the key it was sent.
 */

/** Requests whose arguments can hold a key, a password, a sign-in code or what a person types. */
const CREDENTIAL_ARGUMENTS: ReadonlySet<CoreInvokeChannel> = new Set<CoreInvokeChannel>([
  "inf:accounts:custom:connect",
  "inf:accounts:custom:prepare",
  "inf:auth:prompt-reply",
  "inf:browser:input",
  // Fork: an account job's ask, whose add, edit and answer carry a key or a sign-in's code.
  "inf:connector:account-setup",
  // Carries any other request, a key's among them, inside its own arguments.
  "inf:command:op",
  "inf:decisions:key:set",
  "inf:devices:add",
  "inf:devices:custom:connect",
  "inf:devices:forge-sign-in-key",
  "inf:devices:home-at",
  "inf:devices:link-at",
  "inf:devices:push",
  "inf:devices:sign-in:answer",
  "inf:devices:update",
  "inf:forges:sign-in-key",
  // A server's command line or address, where people put its key.
  "inf:integrations:add",
  "inf:integrations:client",
  // A cloud sandbox provider's key.
  "inf:integrations:cloud",
  "inf:integrations:configure",
  // A Discord bot's token.
  "inf:integrations:discord",
  "inf:integrations:sign-in-return",
  "inf:live-voice:key:set",
  "inf:live-voice:openai-key:set",
  "inf:plugins:fetch",
  "inf:settings:claude-tokens:mint",
  "inf:settings:usage-connection:save",
  "inf:settings:web-search:add",
]);

/** Requests whose answer is a link that lets its holder in. */
const CREDENTIAL_ANSWERS: ReadonlySet<CoreInvokeChannel> = new Set<CoreInvokeChannel>([
  "inf:connector:answer-link",
  "inf:devices:invite",
  "inf:log-links:change",
]);

const REQUESTS: ReadonlySet<string> = new Set(CORE_INVOKE_CHANNELS);

const REQUEST_PREFIX = "inf:";
/** The contract's names hold no digit, so a key run onto a mistyped name does not pass for one. */
const REQUEST_NAME = /^inf:[a-z:-]+$/;

// i18n-exempt: marks in the feed's data, as redaction's own are
export const ARGUMENTS_HIDDEN = "[arguments hidden]";
// i18n-exempt: marks in the feed's data, as redaction's own are
export const ANSWER_HIDDEN = "[answer hidden]";

function isRequest(name: string): name is CoreInvokeChannel {
  return REQUESTS.has(name);
}

/**
 * Whether what was sent with a request stays off the page. A name the
 * contract does not know can be a key's request mistyped. The command refuses
 * Secrets requests and a work computer's own, but the refused call is still
 * recorded with what it was given. So all three count as carrying a key.
 */
function hidesArguments(name: string, given: boolean): boolean {
  if (!isRequest(name)) return given || !REQUEST_NAME.test(name);
  return (
    given &&
    (CREDENTIAL_ARGUMENTS.has(name) ||
      name.includes("secret") ||
      invokeContract[name].reach === "work")
  );
}

function hidesAnswer(name: string): boolean {
  return isRequest(name) && CREDENTIAL_ANSWERS.has(name);
}

/** The request's name where it reads as one, then the mark for the arguments it was given. */
function shownWords(name: string, given: boolean): string[] {
  const named = REQUEST_NAME.test(name);
  return [...(named ? [name] : []), ...(given || !named ? [ARGUMENTS_HIDDEN] : [])];
}

/** What the page shows of a `POST /command` request that can carry a key; undefined shows it whole. */
export function hiddenRequest(
  name: string,
  args: readonly unknown[],
): { name: string; args: unknown } | undefined {
  const given = args.length > 0;
  if (!hidesArguments(name, given) && !hidesAnswer(name)) return undefined;
  return {
    name: REQUEST_NAME.test(name) ? name : "",
    args: given ? ARGUMENTS_HIDDEN : args,
  };
}

/** The `api` verb's switches: beside a request's name they are no argument of it. */
const API_SWITCHES: ReadonlySet<string> = new Set([
  "--changes",
  "--help",
  "--json",
  "--reads",
  "--string",
]);

/** A word before a request's name that reads as a verb or a flag; as in a name, no digit passes. */
const VERB_WORD = /^[a-z-]+$/;

/**
 * What the page shows after the program's name of a command line that can
 * carry a key; undefined shows the line whole. `api` sends any request, and
 * `api show` and `api list` send none, so those hide only words they do not
 * take. A request's name under any other verb is held to the same rule: the
 * command refuses a flag before `api` or a mistyped verb, but the refused
 * line is still recorded.
 */
export function hiddenCommandWords(argv: readonly string[]): string | undefined {
  // Fork: an `account` line shows whole only when every word is one the command takes.
  const account = hiddenAccountWords(argv);
  if (account !== undefined) return account;
  const verbAt = argv.findIndex((word) => !word.startsWith("-"));
  const verb = argv[verbAt];
  const next = argv[verbAt + 1];
  const reads = verb === "api" && (next === "show" || next === "list");
  const at = argv.findIndex(
    (word, index) =>
      word.startsWith(REQUEST_PREFIX) &&
      // `watch` takes a push's name there, which is no request.
      !(verb === "watch" && argv[index - 1] === "--channel"),
  );
  if (at < 0 && (verb !== "api" || next === "list")) return undefined;
  const lead = argv.slice(0, at < 0 ? verbAt + (reads ? 2 : 1) : at);
  const verbs = lead.filter((word) => VERB_WORD.test(word));
  const after = argv.slice(at < 0 ? lead.length : at + 1);
  const given = verbs.length < lead.length || after.some((word) => !API_SWITCHES.has(word));
  if (at < 0 && !given) return undefined;
  const name = argv[at] ?? "";
  const answers = verb === "api" && !reads && hidesAnswer(name);
  if (!hidesArguments(name, given) && !answers) return undefined;
  return [...verbs, ...shownWords(name, given)].join(" ");
}
