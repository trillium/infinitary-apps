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
  /** The one folder a key file is read from; absent, a connection that takes a key is refused. */
  keyFolder?: string;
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

function answered(
  { view }: SetupAnswer,
  folder: string | undefined,
  baseUrl?: string,
): Record<string, unknown> {
  const { connection, failure } = view;
  const address = baseUrl ?? connection?.address;
  const keyFile =
    failure?.category === "key-rejected" && folder && address
      ? connectionKeyFile(folder, address)
      : undefined;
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
    ...(keyFile
      ? {
          // i18n-exempt: answered to the connected program, never shown to a person
          key: `The captain puts this server's key, alone on one line, in ${keyFile} on the first mate's computer; then call again.`,
        }
      : {}),
    ...(setupEnded(view)
      ? {}
      : {
          // i18n-exempt: answered to the connected program, never shown to a person
          next: "The checks are still running. Call add_connection again with this job alone to read on.",
        }),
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
  return [
    {
      name: "add_connection",
      ability: "run" as const,
      admin: true as const,
      description:
        // i18n-exempt: answered to the connected program, never shown to a person
        "Add a custom API connection, an OpenAI-compatible or Anthropic Messages endpoint, to the captain's accounts on the captain's words: it is approved and saved here, with no step in Settings. Every model is checked as Save in Settings checks it, and the connection is saved only when each passes; a failure names the stage (address, model list or a model's check), the model and what the server answered. Never pass a key, and none is taken: a server's key is read from the file the captain put in the connection-keys folder of Infinitary's data folder on the first mate's computer, named for the server's host name and .key (api.example.com.key), and a server with no such file is sent no key; an answer whose failure is key-rejected names that file for the captain. Plain http needs allow_http and is never sent to the public internet from here. Checks can take minutes: an answer whose state is running names a job, and a call with that job alone reads on. Use it only for what the captain asked.",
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
          return answered(await ask({ do: "read", job, waitMs: WAIT_MS }), deps.keyFolder);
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
        return answered(answer, deps.keyFolder, asked.base_url);
      },
    },
  ];
}
