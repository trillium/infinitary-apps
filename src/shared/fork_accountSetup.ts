import { z } from "zod";
import type { AccountView } from "./accounts";
import { accountBudgetSchema } from "./budget";
import {
  type CustomCheckTimeout,
  type CustomOllamaIssue,
  customApiFailureCategorySchema,
  customCheckTimeoutSchema,
  customNetworkModeSchema,
  customOllamaIssueSchema,
  customProtocolSchema,
} from "./customApi";
import { CUSTOM_REPLY_FAULTS, customReplyFaultSchema } from "./fork_customReplyFault";
import { isOneActiveProvider } from "./providers";

/**
 * Fork: accounts set up from `infinitary-axi account` and by a connected
 * program (docs/helper/fork_account-commands.md). One asked piece of work is
 * a job the app runs to its end whatever becomes of the command that asked,
 * since a connection's checks outlast one command; its view is what the
 * command prints and the program reads, and never holds a key.
 */

/** The protocols by the short names the command takes. */
export const SETUP_PROTOCOLS = {
  chat: "openai-completions",
  responses: "openai-responses",
  messages: "anthropic-messages",
} as const satisfies Record<string, z.infer<typeof customProtocolSchema>>;
export type SetupProtocolName = keyof typeof SETUP_PROTOCOLS;

// i18n-exempt: answered by a terminal command and to a connected program, in English as every answer of the command is
export const SETUP_OFF =
  "Setting up accounts from the command and connected programs is off: Set up accounts, in Settings → Integrations.";

/** A size left out is the one the server's model list states. */
export const setupModelSchema = z.strictObject({
  id: z.string().trim().min(1).max(256),
  context: z.number().int().positive().max(100_000_000).optional(),
  output: z.number().int().positive().max(100_000_000).optional(),
});
export type SetupModel = z.infer<typeof setupModelSchema>;

const label = z.string().trim().min(1).max(64);
const address = z.string().trim().min(1).max(4096);
/** The key as a file or standard input held it, never a command-line word. */
const key = z.string().min(1).max(8192);
const accountId = z.string().min(1).max(256);

export const setupAskSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("add"),
    name: label,
    baseUrl: address,
    protocol: customProtocolSchema,
    key: key.optional(),
    models: z.array(setupModelSchema).min(1).max(100),
    /** Plain HTTP's own approval, the form's checkbox under the address. */
    allowHttp: z.boolean(),
  }),
  z.strictObject({
    kind: z.literal("edit"),
    account: accountId,
    name: label.optional(),
    baseUrl: address.optional(),
    protocol: customProtocolSchema.optional(),
    key: key.optional(),
    /** Sends no key from now on. */
    noKey: z.literal(true).optional(),
    /** Each adds a model line or changes the sizes of the line with its id. */
    models: z.array(setupModelSchema).max(100),
    removeModels: z.array(z.string().trim().min(1).max(256)).max(100),
    allowHttp: z.boolean(),
    /**
     * The account's own settings given beside the connection change. They are
     * set after the save, on the account the save returned: a changed address
     * saves a new connection, and a check can outlast the command that asked.
     */
    enabled: z.boolean().optional(),
    prefer: z.boolean().optional(),
    budget: accountBudgetSchema.nullable().optional(),
  }),
  z.strictObject({
    kind: z.literal("test"),
    account: accountId,
    /** The models to check; empty checks every one. */
    models: z.array(z.string().trim().min(1).max(256)).max(100),
  }),
  z.strictObject({
    kind: z.literal("sign-in"),
    provider: z.string().min(1).max(128),
    /** Answers the sign-in's key step. */
    key: z.string().min(1).max(16_384).optional(),
    /** The sign-in's other steps' answers, in the order it asks them. */
    answers: z.array(z.string().max(4096)).max(16),
    enterpriseHost: z.string().min(1).max(253).optional(),
  }),
]);
export type SetupAsk = z.infer<typeof setupAskSchema>;

/** An account's own settings an edit sets: paused or not, preferred or not, and its budget. */
export type SetupSettings = Pick<
  Extract<SetupAsk, { kind: "edit" }>,
  "enabled" | "prefer" | "budget"
>;

/** What the command's door and a program's tool ask of the jobs. */
export const setupOpSchema = z.discriminatedUnion("do", [
  z.strictObject({ do: z.literal("start"), ask: setupAskSchema, waitMs: z.number().optional() }),
  z.strictObject({
    do: z.literal("read"),
    job: z.string().max(64),
    waitMs: z.number().optional(),
    /** The revision an earlier answer carried: the read waits for news past it. */
    after: z.number().int().optional(),
  }),
  z.strictObject({
    do: z.literal("answer"),
    job: z.string().max(64),
    value: z.string().max(16_384),
    waitMs: z.number().optional(),
  }),
  z.strictObject({ do: z.literal("cancel"), job: z.string().max(64) }),
]);
export type SetupOp = z.infer<typeof setupOpSchema>;

/**
 * Where one piece of work failed: the stage, the model when it is a model's,
 * the closed category the owner gave it and what the server said.
 */
export const setupFailureSchema = z.object({
  stage: z.enum(["address", "model-list", "model-check", "save", "sign-in"]),
  model: z.string().optional(),
  category: z.union([customApiFailureCategorySchema, z.enum(["sizes", "plain-http"])]).optional(),
  /** The HTTP status the server answered with, when it answered with one. */
  status: z.number().optional(),
  /** The server's own reason for a refusal, as the transport cut and checked it. */
  reason: z.string().optional(),
  timedOutAt: customCheckTimeoutSchema.optional(),
  ollama: customOllamaIssueSchema.optional(),
  reply: customReplyFaultSchema.optional(),
  /** A base address to try instead. */
  suggestion: z.string().optional(),
  /** What DNS answered for the address's name, when that is why it was refused. */
  answers: z.array(z.string()).optional(),
  words: z.string(),
});
export type SetupFailure = z.infer<typeof setupFailureSchema>;

const setupModelViewSchema = z.object({
  id: z.string(),
  context: z.number(),
  output: z.number(),
  state: z.enum(["waiting", "checking", "checked", "failed"]),
  readsPictures: z.literal(true).optional(),
  failure: setupFailureSchema.optional(),
});
export type SetupModelView = z.infer<typeof setupModelViewSchema>;

const setupConnectionViewSchema = z.object({
  /** The saved connection's account id; absent while nothing is saved. */
  account: z.string().optional(),
  name: z.string(),
  address: z.string(),
  network: customNetworkModeSchema.optional(),
  protocol: customProtocolSchema,
  unencrypted: z.literal(true).optional(),
  ollama: z.literal(true).optional(),
  /** Whether a key is sent, never the key. */
  key: z.enum(["sent", "none"]),
  models: z.array(setupModelViewSchema),
});
export type SetupConnectionView = z.infer<typeof setupConnectionViewSchema>;

const setupPromptViewSchema = z.object({
  id: z.string(),
  kind: z.enum(["text", "secret", "select", "manual_code"]),
  message: z.string(),
  options: z.array(z.object({ id: z.string(), label: z.string() })).optional(),
});
export type SetupPromptView = z.infer<typeof setupPromptViewSchema>;

export const setupJobViewSchema = z.object({
  job: z.string(),
  kind: z.enum(["add", "edit", "test", "sign-in"]),
  /**
   * `running`: work goes on; `waiting`: a sign-in waits on the person, at a
   * link, a code or a step it asks; `done`, `failed` and `stopped` are ends.
   */
  state: z.enum(["running", "waiting", "done", "failed", "stopped"]),
  /** What the work is doing now, in a few words. */
  step: z.string(),
  connection: setupConnectionViewSchema.optional(),
  /** A test or a failed save leaves the saved connection as it was. */
  saved: z.boolean().optional(),
  /** An edit that changed the address saved a new connection beside the old one. */
  savedBeside: z.string().optional(),
  /** What an edit set on the saved account after its save, each in a few words. */
  applied: z.array(z.string()).optional(),
  signIn: z
    .object({
      provider: z.string(),
      link: z.string().optional(),
      code: z.string().optional(),
      message: z.string().optional(),
      prompt: setupPromptViewSchema.optional(),
      account: z.object({ id: z.string(), name: z.string() }).optional(),
    })
    .optional(),
  failure: setupFailureSchema.optional(),
});
export type SetupJobView = z.infer<typeof setupJobViewSchema>;

/** A job's view with its revision, which a later read names to wait for news past it. */
export const setupAnswerSchema = z.object({ view: setupJobViewSchema, rev: z.number() });
export type SetupAnswer = z.infer<typeof setupAnswerSchema>;

/** Whether a job's view is its last. */
export function setupEnded(view: Pick<SetupJobView, "state">): boolean {
  return view.state === "done" || view.state === "failed" || view.state === "stopped";
}

/**
 * Why an edit's preference change is refused, or undefined when it may go on.
 * It holds the command to what the window offers: Prefer for crew work is one
 * account's own switch, so clearing it from another account would take the
 * preference off the one that holds it; and a provider that runs one account
 * at a time offers Make active alone, on an account that is not paused, so
 * that provider is never left without an account that can take work.
 */
export function setupPreferRefusal(
  account: Pick<AccountView, "providerId" | "pinned" | "enabled"> | undefined,
  name: string,
  { prefer, enabled }: SetupSettings,
): string | undefined {
  if (prefer === undefined) return undefined;
  // i18n-exempt: answered by a terminal command and to a connected program, in English as every answer of the command is
  if (!account) return `${name} has no provider to prefer it for`;
  const oneActive = isOneActiveProvider(account.providerId);
  // i18n-exempt: answered by a terminal command and to a connected program, in English as every answer of the command is
  if (prefer)
    return oneActive && !(enabled ?? account.enabled)
      ? `${name} is paused, and its provider runs one account at a time, so making it active would leave none that can take work; resume it first, with --resume`
      : undefined;
  // i18n-exempt: answered by a terminal command and to a connected program, in English as every answer of the command is
  if (oneActive)
    return `${name}'s provider runs one account at a time, so its active account is never cleared; make another account active with --prefer`;
  // i18n-exempt: answered by a terminal command and to a connected program, in English as every answer of the command is
  return account.pinned
    ? undefined
    : `${name} does not hold the preference, so there is none to clear; nothing changed`;
}

/**
 * Why an edit to another address stops before anything is sent there: what
 * the connection's owner keeps with the address it was saved for is never
 * carried to a new one, and the owner's own refusal names a key or a header
 * that was not given.
 */
// i18n-exempt: answered by a terminal command and to a connected program, in English as every answer of the command is
export const SETUP_MOVED = {
  key: (address: string) =>
    `A saved key is never sent to another address, and ${hostOf(address)} is one: give the key again with --key-file <path> or a last -, or --no-key to send none. Nothing was sent.`,
  header: (name: string) =>
    `${name} sends a secret request header, which is never carried to another address and cannot be given here: change the address in Settings → Intelligence, where the header is set again. Nothing was sent.`,
};

function hostOf(addressText: string): string {
  try {
    return new URL(addressText).host;
  } catch {
    return addressText;
  }
}

// i18n-exempt: answered by a terminal command and to a connected program, in English as every answer of the command is
const TIMEOUT_AT = (at: CustomCheckTimeout) =>
  ` at reasoning level ${at.level}, level ${at.reached} of ${at.levels}`;

// i18n-exempt: answered by a terminal command and to a connected program, in English as every answer of the command is
const OLLAMA_WORDS: Record<CustomOllamaIssue, string> = {
  old: "The server is an Ollama older than 0.34.2; update Ollama.",
  info: "Ollama reports too little about this model to set it up.",
  window: "The model was trained for fewer than 65,536 tokens, the window Infinitary runs on.",
  memory: "The model does not fit the server's graphics memory at a 65,536-token window.",
  conflict: "An alias of this model already exists on the server, set up differently.",
};

/**
 * A failure's facts in one plain sentence, for the terminal and for a
 * program: the closed category is the owner's, and these words are the
 * command's own, in English as every answer of the command is.
 */
// i18n-exempt: answered by a terminal command and to a connected program, in English as every answer of the command is
export function setupFailureWords(
  failure: Omit<SetupFailure, "words">,
  where: { address: string; keyed: boolean; listed: boolean },
): string {
  const host = hostOf(where.address);
  // i18n-exempt: answered by a terminal command and to a connected program, in English as every answer of the command is
  const model = failure.model ?? "the model";
  const status = failure.status === undefined ? "" : ` (HTTP ${failure.status})`;
  // i18n-exempt: answered by a terminal command and to a connected program, in English as every answer of the command is
  const said = failure.reason ? ` The server said: ${failure.reason}` : "";
  if (failure.ollama) return OLLAMA_WORDS[failure.ollama];
  const check = failure.stage === "model-check";
  // i18n-exempt: answered by a terminal command and to a connected program, in English as every answer of the command is
  switch (failure.category) {
    case "plain-http":
      return `${where.address} is plain HTTP, which sends the key, prompts and replies unencrypted. Nothing was sent.`;
    case "sizes":
      return `The server's model list states no context window or output limit for ${model}, so give both.`;
    case "address":
      return failure.suggestion
        ? `The address names one operation, not the base address. Try ${failure.suggestion}.`
        : "The address is not a full http or https base address, such as https://host/v1.";
    case "destination":
      return failure.answers?.length
        ? `The address's name points to a network Infinitary does not send to: ${failure.answers.join(", ")}.`
        : "The address was refused: its name points to a network Infinitary does not send to.";
    case "network":
      return `Nothing answered at ${host}: no server is listening there, or this computer cannot reach it.`;
    case "timeout":
    case "stalled":
      return check
        ? `${model} took too long to answer its check${failure.timedOutAt ? TIMEOUT_AT(failure.timedOutAt) : ""}.`
        : `${host} took too long to answer.`;
    case "certificate":
      return `${host}'s certificate is not trusted on this computer.`;
    case "redirect":
      return `${host} answered with a redirect, which Infinitary never follows.`;
    case "not-found":
      return check && where.listed
        ? `The server does not offer ${model}${status}.`
        : `Nothing answers at this address's ${check ? "generation" : "model list"} path${status}; check the base path, such as a missing /v1.`;
    case "key-rejected":
      return where.keyed
        ? `The server refused the key${status}.`
        : `The server needs a key${status}.`;
    case "access-refused":
      return `The server refused access with this key${status}.${said}`;
    case "credential":
      return "The key is not one a server takes: printable characters, no spaces around it, at most 8 KiB.";
    case "header":
      return "An extra request header is not one the connection may send.";
    case "certificate-policy":
      return "The connection's certificates were refused.";
    case "rate-limit":
      return `The server refused for rate limits${status}.`;
    case "server":
      return failure.status !== undefined && failure.status >= 400 && failure.status < 500
        ? `The server refused the request${status}.${said}`
        : `The server failed${status}.`;
    case "malformed":
      return check
        ? `${model}'s reply was not one the protocol allows.`
        : "The server's answer could not be read.";
    case "oversized":
      return check ? `${model}'s reply was too large.` : "The server's answer was too large.";
    case "incompatible":
      return failure.reply
        ? `${model}'s ${failure.reply.at === "first-reply" ? "first reply" : "reply to the tool's result"} ${CUSTOM_REPLY_FAULTS[failure.reply.found]}.`
        : check
          ? `${model} did not complete the check's tool call and result.`
          : "The connection's settings do not fit together, or a model is listed twice.";
    case "limits":
    case "context-limit":
      return `${model}'s context window and output limit do not fit: the output must be below the context.`;
    case "cancelled":
    case "closed":
      return "The work was stopped before it finished.";
    default:
      return "It failed, and Infinitary has no more to say about why.";
  }
}
