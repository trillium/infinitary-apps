import { createHash } from "node:crypto";
import { access } from "node:fs/promises";
import { basename, join } from "node:path";
import {
  SETUP_PROTOCOLS,
  type SetupAnswer,
  type SetupOp,
  type SetupProtocolName,
  setupEnded,
} from "@shared/fork_accountSetup";
import { z } from "zod";
import { KeyRefused, keyFromFile } from "../accounts/fork_keyFile";
import type { SecretAskAnswer, SecretAskInput } from "../secrets/asks";
import { ToolRefused } from "./toolRefusals";

/**
 * Fork: a connected program adds and approves a custom connection on the
 * captain's words, with no step in Settings (docs/helper/fork_account-commands.md,
 * "A connected program"). It is served to a program the captain gave admin
 * controls, and runs only on its account consent.
 */

export type AccountToolsDeps = {
  /** One ask of the account jobs, as this program. */
  setup?: (op: SetupOp) => Promise<SetupAnswer>;
  holds: (service: string, kind: string) => boolean;
  record?: (line: Record<string, unknown>) => Promise<void>;
  /** The one folder a key file is read from; absent, none is read. */
  keyFolder?: string;
  /** Asks the captain to keep a key on Secrets' own card (`SecretsSettings.askToKeep`); absent, none is asked for. */
  askForKey?: (ask: SecretAskInput) => Promise<SecretAskAnswer>;
};

/**
 * The folder a server's key is read from. A program names the address, so a
 * key it could also name would go to a server of the program's choosing:
 * the key sent is the one the person filed under that server's own host
 * name, and a program passes none and names no file.
 */
export function connectionKeyFolder(dataDir: string): string {
  return join(dataDir, "connection-keys");
}

/** The file the person puts a server's key in: its host name, without a port, and `.key`. */
export function connectionKeyFile(folder: string, baseUrl: string): string | undefined {
  let host: string;
  try {
    host = new URL(baseUrl).hostname;
  } catch {
    return undefined;
  }
  return host && basename(host) === host ? join(folder, `${host}.key`) : undefined;
}

/** How long one call waits on the checks, inside the minute a call is given. */
const WAIT_MS = 40_000;

const model = z.strictObject({
  id: z.string().trim().min(1).max(256).describe("The model's id as the server names it"),
  context: z
    .number()
    .int()
    .positive()
    .optional()
    .describe("Its context window in tokens; left out, the size the server's model list states"),
  max_output: z
    .number()
    .int()
    .positive()
    .optional()
    .describe("Its output limit in tokens; left out, the size the server's model list states"),
});

const input = z.strictObject({
  job: z
    .string()
    .max(64)
    .optional()
    .describe("Alone: the job an earlier call answered, to read on until its checks end"),
  name: z.string().trim().min(1).max(64).optional().describe("The connection's name in Settings"),
  base_url: z
    .string()
    .trim()
    .min(1)
    .max(4096)
    .optional()
    .describe("The full base address, such as https://host/v1"),
  protocol: z
    .enum(Object.keys(SETUP_PROTOCOLS) as [SetupProtocolName, ...SetupProtocolName[]])
    .optional()
    .describe("chat (Chat Completions, the default), responses or messages (Anthropic Messages)"),
  models: z.array(model).min(1).max(100).optional(),
  allow_http: z
    .boolean()
    .optional()
    .describe("Approves plain http for this address, on the captain's network or this computer"),
  words: z
    .string()
    .trim()
    .min(1)
    .max(20_000)
    .optional()
    .describe("The captain's own words that asked for this, verbatim"),
});

type Input = z.infer<typeof input>;

function answered({ view }: SetupAnswer): Record<string, unknown> {
  const { connection, failure } = view;
  return {
    job: view.job,
    state: view.state,
    ...(view.step ? { step: view.step } : {}),
    ...(view.saved !== undefined ? { saved: view.saved } : {}),
    ...(connection
      ? {
          connection: {
            ...(connection.account ? { account: connection.account } : {}),
            name: connection.name,
            address: connection.address,
            ...(connection.network ? { network: connection.network } : {}),
            protocol: connection.protocol,
            key: connection.key,
            ...(connection.unencrypted ? { unencrypted: true } : {}),
          },
          models: connection.models.map((each) => ({
            id: each.id,
            context: each.context,
            max_output: each.output,
            state: each.state,
            ...(each.failure ? { failure: each.failure } : {}),
          })),
        }
      : {}),
    ...(failure ? { failure } : {}),
    ...(setupEnded(view)
      ? {}
      : {
          // i18n-exempt: answered to the connected program, never shown to a person
          next: "The checks are still running. Call add_connection again with this job alone to read on.",
        }),
  };
}

/** What one call that starts a job names. */
type Asked = Required<Pick<Input, "name" | "base_url" | "models">> & Input;

/** The consents `give_secret` needs: without them a key kept in Secrets could not reach the connection. */
const GIVE_CONSENTS = ["app", "secrets"];

/**
 * What `give_secret` takes to add this connection with a kept key, or
 * undefined where a give cannot carry it: a give sends a key over https or to
 * this computer alone, and its token limits hold for every model it names.
 */
function giveFor(asked: Asked): { place: string; with: Record<string, string> } | undefined {
  const url = URL.canParse(asked.base_url) ? new URL(asked.base_url) : undefined;
  const [first] = asked.models;
  if (!url || !first) return undefined;
  if (url.protocol !== "https:" && !/^(localhost|127(\.\d+){3}|\[::1\])$/.test(url.hostname))
    return undefined;
  const carried = asked.models.every(
    (each) =>
      each.context === first.context &&
      each.max_output === first.max_output &&
      !each.id.includes(","),
  );
  if (!carried) return undefined;
  return {
    place: "custom-api",
    with: {
      address: asked.base_url,
      protocol: SETUP_PROTOCOLS[asked.protocol ?? "chat"],
      models: asked.models.map((each) => each.id).join(","),
      label: asked.name,
      ...(first.context !== undefined ? { context: String(first.context) } : {}),
      ...(first.max_output !== undefined ? { output: String(first.max_output) } : {}),
    },
  };
}

/** The key the person filed for this address's host, or none when no file is there. */
async function keyFor(folder: string | undefined, baseUrl: string): Promise<string | undefined> {
  const file = folder ? connectionKeyFile(folder, baseUrl) : undefined;
  const there =
    file !== undefined &&
    (await access(file).then(
      () => true,
      () => false,
    ));
  return there ? keyFromFile(file) : undefined;
}

export function accountTools(deps: AccountToolsDeps) {
  /**
   * How a server that refused a call with no key gets one. The app asks the
   * captain for it on Secrets' own card, where they paste it, and a kept one
   * reaches the connection through `give_secret`, whose card names the address
   * it goes to. Where that cannot be, the captain files it by hand.
   */
  async function keyNext(asked: Asked, service: string): Promise<Record<string, unknown>> {
    const file = deps.keyFolder ? connectionKeyFile(deps.keyFolder, asked.base_url) : undefined;
    const byFile = file
      ? // i18n-exempt: answered to the connected program, never shown to a person
        `The captain puts this server's key, alone on one line, in ${file} on the first mate's computer; then call again.`
      : undefined;
    const give = giveFor(asked);
    if (!deps.askForKey || !give) return byFile ? { key: byFile } : {};
    const lacks = GIVE_CONSENTS.filter((kind) => !deps.holds(service, kind));
    if (lacks.length > 0)
      return {
        // i18n-exempt: answered to the connected program, never shown to a person
        key: `${byFile ?? ""} With the ${lacks.join(" and ")} consent as well, Infinitary asks the captain for the key itself.`.trim(),
      };
    const { host } = new URL(asked.base_url);
    const answer = await deps
      .askForKey({
        // One ask for each program and server, so a second call while it waits raises no second card.
        id: `${service.slice(0, 40)}.key-${createHash("sha256").update(host).digest("hex").slice(0, 16)}`,
        // i18n-exempt: the asker's reason, in the words the crew's asks use
        reason: `${service} asks for this server's key, to add the connection ${asked.name} at ${asked.base_url} as you asked.`,
        // i18n-exempt: the secret's name as the asker gives it
        secrets: [{ name: `${host} key` }],
      })
      .catch(() => undefined);
    if (answer?.state === "waiting") {
      return {
        // i18n-exempt: answered to the connected program, never shown to a person
        key: "Infinitary asks the captain for this server's key on its own card, where they paste it. Once they have saved it, call add_connection again with the same fields.",
      };
    }
    const kept = answer?.state === "kept" ? answer.secrets[0] : undefined;
    if (kept)
      return {
        // i18n-exempt: answered to the connected program, never shown to a person
        key: "This server's key is kept in Secrets. Call give_secret with the fields under give, an id and a reason of your own and the captain's words: once the captain allows it on Secrets' own card, every model is checked with the key and the connection is added.",
        give: { secret: kept.ref, ...give },
      };
    return byFile ? { key: byFile } : {};
  }

  return [
    {
      name: "add_connection",
      ability: "run" as const,
      admin: true as const,
      description:
        // i18n-exempt: answered to the connected program, never shown to a person
        "Add a custom API connection, an OpenAI-compatible or Anthropic Messages endpoint, to the captain's accounts on the captain's words: it is approved and saved here, with no step in Settings. Every model is checked as Save in Settings checks it, and the connection is saved only when each passes; a failure names the stage (address, model list or a model's check), the model and what the server answered. Never pass a key, and none is taken. Call without one: when the server needs a key and you hold the app and secrets consents too, Infinitary asks the captain for it on its own card, and the answer's key line says what to call next. A key the captain already keeps in Secrets goes to a new connection with give_secret, place custom-api. A key filed in the connection-keys folder of Infinitary's data folder on the first mate's computer, named for the server's host name and .key (api.example.com.key), is sent to that server alone. Plain http needs allow_http and is never sent to the public internet from here. Checks can take minutes: an answer whose state is running names a job, and a call with that job alone reads on. Use it only for what the captain asked.",
      input,
      run: async (asked: Input, caller: { service: string }) => {
        if (!deps.holds(caller.service, "account"))
          throw new ToolRefused(
            // i18n-exempt: answered to the connected program, never shown to a person
            `Nothing was added. ${caller.service} lacks the account consent this needs.`,
          );
        // i18n-exempt: answered to the connected program, never shown to a person
        if (!deps.setup) throw new ToolRefused("Nothing was added. No accounts are set up here.");
        const { setup } = deps;
        const ask = async (op: SetupOp) => {
          try {
            return await setup(op);
          } catch (error) {
            throw new ToolRefused(error instanceof Error ? error.message : String(error));
          }
        };
        if (asked.job !== undefined) {
          const { job, ...rest } = asked;
          if (Object.keys(rest).length > 0)
            // i18n-exempt: answered to the connected program, never shown to a person
            throw new ToolRefused("A call that reads a job on names the job alone.");
          const read = await ask({ do: "read", job, waitMs: WAIT_MS });
          return {
            ...answered(read),
            ...(read.view.failure?.category === "key-rejected"
              ? {
                  // i18n-exempt: answered to the connected program, never shown to a person
                  key: "Call add_connection again with the connection's own fields in place of the job: that answer says how this server gets its key.",
                }
              : {}),
          };
        }
        if (!asked.name || !asked.base_url || !asked.models || !asked.words)
          throw new ToolRefused(
            // i18n-exempt: answered to the connected program, never shown to a person
            "Nothing was added. A new connection takes name, base_url, models and the captain's words.",
          );
        let key: string | undefined;
        try {
          key = await keyFor(deps.keyFolder, asked.base_url);
        } catch (error) {
          if (!(error instanceof KeyRefused)) throw error;
          // i18n-exempt: answered to the connected program, never shown to a person
          throw new ToolRefused(`Nothing was added. ${error.message}.`);
        }
        const answer = await ask({
          do: "start",
          waitMs: WAIT_MS,
          ask: {
            kind: "add",
            name: asked.name,
            baseUrl: asked.base_url,
            protocol: SETUP_PROTOCOLS[asked.protocol ?? "chat"],
            ...(key !== undefined ? { key } : {}),
            models: asked.models.map((each) => ({
              id: each.id,
              ...(each.context !== undefined ? { context: each.context } : {}),
              ...(each.max_output !== undefined ? { output: each.max_output } : {}),
            })),
            allowHttp: asked.allow_http === true,
          },
        });
        await deps.record?.({
          did: "add_connection",
          program: caller.service,
          name: asked.name,
          address: asked.base_url,
          job: answer.view.job,
          words: asked.words,
        });
        if (answer.view.failure?.category !== "key-rejected") return answered(answer);
        const { name, base_url, models } = asked;
        return {
          ...answered(answer),
          // A key that was sent and refused is the filed one, so its file is where it is put right.
          ...(key === undefined
            ? await keyNext({ ...asked, name, base_url, models }, caller.service)
            : {
                // i18n-exempt: answered to the connected program, never shown to a person
                key: `The server refused the key filed for it: the captain puts the right one, alone on one line, in ${connectionKeyFile(deps.keyFolder ?? "", base_url)} on the first mate's computer; then call again.`,
              }),
        };
      },
    },
  ];
}
