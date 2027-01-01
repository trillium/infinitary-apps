import { type AccountView, standingCutOff } from "@shared/accounts";
import { SPEND_PERIODS } from "@shared/budget";
import type { CustomApiView, customProtocolSchema } from "@shared/customApi";
import { servedAwayWord } from "@shared/devices";
import { ACCOUNT_VERBS, KEY_STDIN_FLAG } from "@shared/fork_accountCommandWords";
import {
  SETUP_OFF,
  SETUP_PROTOCOLS,
  type SetupAnswer,
  type SetupModel,
  type SetupOp,
  type SetupProtocolName,
  type SetupSettings,
  setupPreferRefusal,
} from "@shared/fork_accountSetup";
import type { ProviderView } from "@shared/providers";
import type { QuotaSnapshotView } from "@shared/quota";
import { providerScopes } from "@shared/quotaSignals";
import { type DeviceSignIns, signInPlace } from "@shared/signIns";
import { AxiError } from "axi-sdk-js";
import type { z } from "zod";
import { applySetupSettings } from "../accounts/fork_accountSettings";
import { KeyRefused, keyFromFile, keyFromText } from "../accounts/fork_keyFile";
import { INFINITARY_COMMAND as C } from "../integrations/commandWords";
import { accountKeyOn } from "../placed/accountKeys";
import type { CaptainConnection } from "./captainCommands";
import type { AxiArguments } from "./cli";
import type { CaptainHelpers } from "./windowProgramCommands";

/**
 * Fork: `infinitary-axi account`, the accounts of Settings → Intelligence
 * from a terminal (docs/helper/fork_account-commands.md): list them as the
 * window lists them, the ones on the person's other computers too, add one
 * of any provider type the Add account row offers, edit, test and remove one
 * on the computer where the first mate lives. A key is read from a file or
 * from standard input, never from a word of the command line, and no answer
 * prints one.
 */

// i18n-exempt: a terminal command's usage, never shown in the window
export const ACCOUNT_USAGE =
  "account [list | show <account> | providers | add custom --name <name> --base-url <address> --model <id>[=<context>/<max output>]... [--protocol chat|responses|messages] [--context <tokens>] [--max-output <tokens>] [--key-file <path> | -] [--allow-http] | add <provider> [--key-file <path> | -] [--answer <value>]... [--enterprise-host <host>] | edit <account> [--name <name>] [--pause | --resume] [--prefer | --no-prefer] [--budget <dollars>/<day|week|month> | --no-budget] [--base-url <address>] [--protocol <protocol>] [--model <id>[=<context>/<max output>]]... [--remove-model <id>]... [--context <tokens>] [--max-output <tokens>] [--key-file <path> | - | --no-key] [--allow-http] | test <account> [--model <id>]... | remove <account> | wait <job> | answer <job> (--value <words> | --key-file <path> | -) | cancel <job>] [--limit <n>] [--fields a,b] [--json]";

export const ACCOUNT_DESCRIPTION =
  // i18n-exempt: a terminal command's help, never shown in the window
  `Your accounts as Settings → Intelligence lists them, subscriptions, keys and custom connections alike: list them with each one's state and spend priority, show one whole, or list the provider types add takes. An account on another of your computers is listed under the name its tab has in Settings → Intelligence, and changed there. add custom checks every model as Save does and saves the connection, or says where it failed: the address, the model list or one model's check, with the server's status and reason. add <provider> answers a key provider's key step and starts a sign-in for the others, printing its link or code. edit renames, pauses, prefers, budgets or changes a connection's address, key and models; a connection moved to another address is given its key again. --prefer on a provider that runs one account at a time, such as Antigravity, makes that account the active one and moves the first mate and the running tasks on its other accounts to it; --no-prefer clears the preference only from the account that holds it, and is refused for such a provider. test checks a connection again and changes nothing; remove disconnects one. A key or a pasted code is read from --key-file or, with a last -, from standard input, and never from a word of the command line: \`${C} account add custom --name glimmer --base-url https://glimmer.example/v1 --model glimmer-1 - < key.txt\`. Work that outlasts one answer is read on by itself until it ends. A change is recorded as yours from this command.`;

/** The exit code that says the work goes on, read by the launcher beside the first line. */
export const ACCOUNT_CONTINUES = 75;
/** The first line of an answer whose work goes on: the words that read on. */
export const ACCOUNT_CONTINUE_LINE = "continue: ";

/** How long one answer waits on the app, inside the minute a command process is given. */
const WAIT_MS = 40_000;

const CUSTOM = "custom";

type CustomProtocol = z.infer<typeof customProtocolSchema>;

type Row = {
  account: AccountView | undefined;
  custom: CustomApiView | undefined;
  /** The other computer whose own account this is; absent on the computer where the first mate lives. */
  computer?: DeviceSignIns;
};

/**
 * What a computer not in reach reads as in the window, and how old what it
 * said of its accounts is; undefined while it is in reach (`awayNote`).
 */
function awayOf(computer: DeviceSignIns): string | undefined {
  if (computer.reach === "in-reach" && !computer.updating) return undefined;
  const away = servedAwayWord(
    computer.reach === "connecting",
    computer.updating,
    computer.restarting,
  );
  // i18n-exempt: a terminal command's answer, never shown in the window
  if (!computer.signIns)
    return `${away}; it has said nothing of its accounts since Infinitary started, so none are listed`;
  const at = computer.asOf ? ` at ${new Date(computer.asOf).toISOString()}` : "";
  // i18n-exempt: a terminal command's answer, never shown in the window
  return `${away}; its accounts are as it last said them${at}`;
}

/** The verbs that start, change or answer something, which Set up accounts turns off. */
const SWITCHED_VERBS: ReadonlySet<string> = new Set(["add", "edit", "test", "remove", "answer"]);

/**
 * The exit code of an answer that is no refusal. Each command runs in a
 * thread of its own in the kept command process (`axiProcess.ts`), whose
 * `process.exitCode` is reported as the command's, and the command runner
 * leaves it alone unless the command throws.
 */
function exits(code: number): void {
  process.exitCode = code;
}

function wholeNumber(
  raw: string | boolean | string[] | undefined,
  flag: string,
  invalid: CaptainHelpers["invalid"],
): number | undefined {
  if (raw === undefined) return undefined;
  const value = typeof raw === "string" ? Number(raw.replaceAll(/[_,]/g, "")) : Number.NaN;
  // i18n-exempt: a terminal command's answer, never shown in the window
  if (!Number.isInteger(value) || value < 1)
    return invalid(`${flag} takes a whole number of tokens, 1 or more`);
  return value;
}

export function accountCommand({
  invalid,
  read,
  listed,
  printed,
  verbOf,
  one,
}: CaptainHelpers): (
  args: AxiArguments,
  connection: CaptainConnection,
  cwd: string,
) => Promise<string> {
  // i18n-exempt: a terminal command's answer, never shown in the window
  const usage = [`Usage: ${C} ${ACCOUNT_USAGE}`];

  function merged(
    accounts: readonly AccountView[],
    customs: readonly CustomApiView[],
    computer?: Row["computer"],
  ): Row[] {
    const byId = new Map(customs.flatMap((one) => (one.accountId ? [[one.accountId, one]] : [])));
    const seen = new Set<string>();
    const all: Row[] = accounts.map((account) => {
      seen.add(account.id);
      return { account, custom: byId.get(account.id), ...(computer ? { computer } : {}) };
    });
    for (const custom of customs)
      if (custom.accountId && !seen.has(custom.accountId))
        all.push({ account: undefined, custom, ...(computer ? { computer } : {}) });
    return all;
  }

  /**
   * Every row Settings → Intelligence draws: the accounts of the computer
   * where the first mate lives, then each other computer's own, as that
   * computer last said them (`ComputerAccountGroups`).
   */
  async function rows(
    connection: CaptainConnection,
  ): Promise<{ all: Row[]; computers: DeviceSignIns[] }> {
    const [accounts, customs, computers] = await Promise.all([
      read<AccountView[]>(connection, "account", "inf:accounts:list"),
      read<CustomApiView[]>(connection, "account", "inf:accounts:custom:list"),
      read<DeviceSignIns[]>(connection, "account", "inf:devices:sign-ins"),
    ]);
    return {
      all: [
        ...merged(accounts, customs),
        ...computers.flatMap((computer) =>
          merged(computer.signIns?.accounts ?? [], computer.signIns?.custom ?? [], computer),
        ),
      ],
      computers,
    };
  }

  /** An account's id; one on another computer is named with that computer's id, as the app keys it. */
  const idOf = (row: Row) =>
    accountKeyOn(row.computer?.deviceId ?? null, row.account?.id ?? row.custom?.accountId ?? "");
  const nameOf = (row: Row) => row.custom?.label ?? row.account?.label ?? "";

  /** A row's state as Settings → Intelligence tags it, from the same typed facts. */
  function stateOf(row: Row, now: number): string {
    const { account, custom } = row;
    if (custom) {
      if (!custom.enabled) return "paused";
      const followed = custom.file ?? custom.home;
      // i18n-exempt: a terminal command's answer, never shown in the window
      if (followed && followed.state !== "current") return "approve again";
      // i18n-exempt: a terminal command's answer, never shown in the window
      if (custom.tokenCommandFailed) return "token command failed";
      // i18n-exempt: a terminal command's answer, never shown in the window
      return custom.models.every((model) => model.checked) ? "connected" : "needs a check";
    }
    if (!account) return "";
    if (!account.enabled) return "paused";
    if (account.needsReauth || !account.connected) return "needs sign-in";
    const cutOff = standingCutOff(account, now);
    // i18n-exempt: a terminal command's answer, never shown in the window
    if (cutOff) return cutOff.class === "no_headroom" ? "allowance spent" : "cut off";
    return "connected";
  }

  async function listRows(
    connection: CaptainConnection,
  ): Promise<{ all: Record<string, unknown>[]; away: Record<string, unknown>[] }> {
    const [{ all, computers }, providers, snapshot] = await Promise.all([
      rows(connection),
      read<ProviderView[]>(connection, "account", "inf:auth:providers"),
      read<Pick<QuotaSnapshotView, "providers"> | null>(
        connection,
        "account",
        "inf:quota:snapshot",
      ),
    ]);
    const now = Date.now();
    const names = new Map(providers.map((provider) => [provider.id, provider.name]));
    const away = computers.flatMap((computer) => {
      const state = awayOf(computer);
      return state ? [{ computer: signInPlace(computer).label, state }] : [];
    });
    const printedRows = all.map((row) => {
      const { account, custom, computer } = row;
      // Another computer's provider names and allowance are its own, as it last said them.
      const there = computer?.signIns;
      const name =
        there?.providers.find((provider) => provider.id === account?.providerId)?.name ??
        names.get(account?.providerId ?? "");
      const reading = (computer ? there?.quota : snapshot)?.providers.find(
        (one) => one.accountId === (account?.id ?? custom?.accountId),
      );
      const priority = reading ? providerScopes(reading, now).allModels?.spendPriority : undefined;
      // i18n-exempt: a terminal command's answer, never shown in the window
      return {
        id: idOf(row),
        computer: computer ? signInPlace(computer).label : "",
        provider: custom ? "Custom API" : (name ?? ""),
        name: nameOf(row),
        state: stateOf(row, now),
        spend_priority: priority === undefined ? "unmeasured" : priority.toFixed(1),
        preferred: account?.pinned ? "yes" : "no",
        kind: custom ? "custom" : account?.kind === "api_key" ? "key" : "subscription",
        address: custom?.baseUrl ?? account?.sentThrough ?? "",
        models: custom
          ? custom.models
              .map((model) => `${model.id} (${model.context}/${model.output})`)
              .join(", ")
          : "",
        identity: account?.identity ?? "",
        plan: account?.plan ?? "",
        budget: account?.budget ? `$${account.budget.usd}/${account.budget.period}` : "",
        computer_away: computer ? (awayOf(computer) ?? "") : "",
      };
    });
    return { all: printedRows, away };
  }

  /**
   * One account by its id, or by its name when one account alone has it. A
   * name is looked for on the computer where the first mate lives before the
   * other computers, since a sign-in often has the same name on each.
   */
  async function found(connection: CaptainConnection, named: string): Promise<Row> {
    const { all } = await rows(connection);
    const byId = all.find((row) => idOf(row) === named);
    if (byId) return byId;
    const wanted = named.trim().toLowerCase();
    const sameName = all.filter((row) => nameOf(row).trim().toLowerCase() === wanted);
    const here = sameName.filter((row) => !row.computer);
    const byName = here.length > 0 ? here : sameName;
    if (byName.length === 1 && byName[0]) return byName[0];
    // i18n-exempt: a terminal command's answer, never shown in the window
    if (byName.length > 1)
      return invalid(`${byName.length} accounts are named ${named}; name one by its id`, [
        `Ids: ${byName.map(idOf).join(", ")}`,
      ]);
    // i18n-exempt: a terminal command's answer, never shown in the window
    throw new AxiError(`No account ${named}`, "REFUSED", [`${C} account list`]);
  }

  /**
   * The account a change names. The command sets up accounts on the computer
   * where the first mate lives; another computer's own are listed and shown,
   * and changed where the window changes them, under that computer's tab.
   */
  async function changeable(connection: CaptainConnection, named: string): Promise<Row> {
    const row = await found(connection, named);
    if (row.computer) {
      // The window's own words for that computer, so the tab this names is the one drawn.
      const place = signInPlace(row.computer);
      // i18n-exempt: a terminal command's answer, never shown in the window
      throw new AxiError(
        `${nameOf(row)} ${place.where} is an account this command lists and does not change: change it in Settings → Intelligence, under ${place.label}`,
        "REFUSED",
        [`${C} account show ${idOf(row)}`],
      );
    }
    return row;
  }

  /**
   * The key a file or standard input held. The launcher alone sends
   * `KEY_STDIN_FLAG`, with what it read from standard input as its value, and
   * refuses the flag typed on a command line.
   */
  async function keyOf(args: AxiArguments, cwd: string): Promise<string | undefined> {
    const file = args.flags["--key-file"];
    const piped = args.flags[KEY_STDIN_FLAG];
    const typed = typeof piped === "string" ? piped : undefined;
    // i18n-exempt: a terminal command's answer, never shown in the window
    if (typeof file === "string" && typed !== undefined)
      return invalid("Give the key one way: --key-file, or a last - for standard input", usage);
    try {
      // i18n-exempt: a terminal command's answer, never shown in the window
      if (typed !== undefined) return keyFromText(typed, "Standard input");
      return typeof file === "string" ? await keyFromFile(file, cwd) : undefined;
    } catch (error) {
      if (error instanceof KeyRefused) return invalid(error.message);
      throw error;
    }
  }

  function modelsOf(args: AxiArguments): SetupModel[] {
    const context = wholeNumber(args.flags["--context"], "--context", invalid);
    const output = wholeNumber(args.flags["--max-output"], "--max-output", invalid);
    const given = args.flags["--model"];
    return (Array.isArray(given) ? given : []).map((raw) => {
      // A model's id may hold a colon or a slash, so its sizes follow a last =.
      const sized = /^(.+)=(\d+)\/(\d+)$/.exec(raw);
      const id = (sized?.[1] ?? raw).trim();
      // i18n-exempt: a terminal command's answer, never shown in the window
      if (!id) return invalid("--model takes a model's id", usage);
      const own = sized ? { context: Number(sized[2]), output: Number(sized[3]) } : {};
      return {
        id,
        ...(context !== undefined ? { context } : {}),
        ...(output !== undefined ? { output } : {}),
        ...own,
      };
    });
  }

  function protocolOf(args: AxiArguments): CustomProtocol | undefined {
    const raw = args.flags["--protocol"];
    if (raw === undefined) return undefined;
    if (typeof raw === "string" && Object.hasOwn(SETUP_PROTOCOLS, raw))
      return SETUP_PROTOCOLS[raw as SetupProtocolName];
    // i18n-exempt: a terminal command's answer, never shown in the window
    return invalid(`--protocol takes one of ${Object.keys(SETUP_PROTOCOLS).join(", ")}`, usage);
  }

  /** One ask of the account jobs, through the contract's own request for them. */
  function op(connection: CaptainConnection, input: SetupOp): Promise<SetupAnswer> {
    return read<SetupAnswer>(connection, "account", "inf:connector:account-setup", [input]);
  }

  /**
   * A job's view as the command prints it, with the exit code its state
   * means. `seen` is the revision a `wait` already read: a job still waiting
   * on the person with nothing new past it is read on like a running one.
   */
  function shown(args: AxiArguments, answer: SetupAnswer, seen?: number): string {
    const { view, rev } = answer;
    const json = args.flags["--json"] === true;
    if (
      view.state === "running" ||
      (view.state === "waiting" && seen !== undefined && rev <= seen)
    ) {
      exits(ACCOUNT_CONTINUES);
      // The launcher reads this line and asks again with its words until the work ends.
      // i18n-exempt: a terminal command's answer, never shown in the window
      return `${ACCOUNT_CONTINUE_LINE}wait ${view.job} --after ${rev}${json ? " --json" : ""}\n${printed(
        args,
        { job: view.job, state: view.state, step: view.step },
        [`${C} account wait ${view.job}`, `${C} account cancel ${view.job}`],
      )}`;
    }
    if (view.state === "failed" || view.state === "stopped") exits(1);
    const { connection, signIn, failure } = view;
    // i18n-exempt: a terminal command's answer, never shown in the window
    const data: Record<string, unknown> = {
      job: view.job,
      state: view.state,
      ...(view.step ? { step: view.step } : {}),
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
              ...(connection.ollama ? { ollama: true } : {}),
            },
            models: connection.models.map((model) => ({
              id: model.id,
              context: model.context,
              max_output: model.output,
              state: model.state,
              ...(model.readsPictures ? { reads_pictures: true } : {}),
              failure: model.failure?.words ?? "",
            })),
          }
        : {}),
      ...(view.saved !== undefined ? { saved: view.saved ? "yes" : "no" } : {}),
      ...(view.applied?.length ? { changed: view.applied.join(" · ") } : {}),
      ...(view.savedBeside
        ? {
            note: `The address changed, so this is a new connection; ${view.savedBeside} stays at the old address until you remove it.`,
          }
        : {}),
      ...(signIn
        ? {
            sign_in: {
              provider: signIn.provider,
              ...(signIn.link ? { link: signIn.link } : {}),
              ...(signIn.code ? { code: signIn.code } : {}),
              ...(signIn.message ? { message: signIn.message } : {}),
              ...(signIn.account ? { account: signIn.account.id, name: signIn.account.name } : {}),
            },
            ...(signIn.prompt
              ? {
                  asks: {
                    kind: signIn.prompt.kind,
                    message: signIn.prompt.message,
                    ...(signIn.prompt.options
                      ? { options: signIn.prompt.options.map((option) => option.id) }
                      : {}),
                  },
                }
              : {}),
          }
        : {}),
      ...(failure
        ? {
            failure: {
              stage: failure.stage,
              ...(failure.model ? { model: failure.model } : {}),
              ...(failure.category ? { category: failure.category } : {}),
              ...(failure.status !== undefined ? { status: failure.status } : {}),
              ...(failure.reply ? { reply: `${failure.reply.at}: ${failure.reply.found}` } : {}),
              ...(failure.reason ? { reason: failure.reason } : {}),
              ...(failure.suggestion ? { try: failure.suggestion } : {}),
              words: failure.words,
            },
          }
        : {}),
    };
    const help: string[] = [];
    // i18n-exempt: a terminal command's answer, never shown in the window
    if (view.state === "waiting") {
      const secret = signIn?.prompt?.kind === "secret" || signIn?.prompt?.kind === "manual_code";
      // i18n-exempt: a terminal command's answer, never shown in the window
      if (signIn?.prompt)
        help.push(
          secret
            ? `${C} account answer ${view.job} - < answer.txt`
            : `${C} account answer ${view.job} --value <words>`,
        );
      // i18n-exempt: a terminal command's answer, never shown in the window
      help.push(`${C} account wait ${view.job} --after ${rev}`, `${C} account cancel ${view.job}`);
    } else if (failure?.category === "plain-http")
      help.push("Add --allow-http to approve plain HTTP for this address");
    else if (failure?.category === "sizes")
      help.push(
        "Give sizes with --model <id>=<context>/<max output>, or --context and --max-output",
      );
    else if (view.state === "done") help.push(`${C} account list`);
    return printed(args, json ? { ...view, rev } : data, help);
  }

  async function add(
    args: AxiArguments,
    connection: CaptainConnection,
    cwd: string,
  ): Promise<string> {
    // i18n-exempt: a terminal command's answer, never shown in the window
    const what = one(args, "provider, or custom", ACCOUNT_USAGE);
    const key = await keyOf(args, cwd);
    if (what.toLowerCase() === CUSTOM) {
      const name = args.flags["--name"];
      const baseUrl = args.flags["--base-url"];
      const models = modelsOf(args);
      // i18n-exempt: a terminal command's answer, never shown in the window
      if (typeof name !== "string" || typeof baseUrl !== "string" || models.length === 0)
        return invalid("add custom takes --name, --base-url and at least one --model", usage);
      return shown(
        args,
        await op(connection, {
          do: "start",
          waitMs: WAIT_MS,
          ask: {
            kind: "add",
            name,
            baseUrl,
            protocol: protocolOf(args) ?? SETUP_PROTOCOLS.chat,
            ...(key !== undefined ? { key } : {}),
            models,
            allowHttp: args.flags["--allow-http"] === true,
          },
        }),
      );
    }
    const providers = await read<ProviderView[]>(connection, "account", "inf:auth:providers");
    const plain = (text: string) => text.toLowerCase().replaceAll(/[^a-z0-9]/g, "");
    const wanted = plain(what);
    const provider =
      providers.find((each) => each.id === what) ??
      providers.find((each) => plain(each.name) === wanted || plain(each.id) === wanted) ??
      providers.find((each) => each.id.toLowerCase().split("-").includes(wanted));
    // i18n-exempt: a terminal command's answer, never shown in the window
    if (!provider)
      return invalid(`No provider ${what}`, [
        `Providers: ${[CUSTOM, ...providers.map((each) => each.id)].join(", ")}`,
        `${C} account providers`,
      ]);
    const answers = args.flags["--answer"];
    const host = args.flags["--enterprise-host"];
    return shown(
      args,
      await op(connection, {
        do: "start",
        waitMs: WAIT_MS,
        ask: {
          kind: "sign-in",
          provider: provider.id,
          ...(key !== undefined ? { key } : {}),
          answers: Array.isArray(answers) ? answers : [],
          ...(typeof host === "string" ? { enterpriseHost: host } : {}),
        },
      }),
    );
  }

  async function edit(
    args: AxiArguments,
    connection: CaptainConnection,
    cwd: string,
  ): Promise<string> {
    const row = await changeable(connection, one(args, "account", ACCOUNT_USAGE));
    const id = idOf(row);
    const flag = (name: string) => args.flags[name] === true;
    const name = args.flags["--name"];
    const baseUrl = args.flags["--base-url"];
    const protocol = protocolOf(args);
    const key = await keyOf(args, cwd);
    const models = modelsOf(args);
    const removed = args.flags["--remove-model"];
    const removeModels = Array.isArray(removed) ? removed : [];
    // i18n-exempt: a terminal command's answer, never shown in the window
    for (const [a, b] of [
      ["--pause", "--resume"],
      ["--prefer", "--no-prefer"],
      ["--budget", "--no-budget"],
      ["--key-file", "--no-key"],
    ] as const)
      if (args.flags[a] !== undefined && args.flags[b] !== undefined)
        return invalid(`${a} and ${b} cannot both be given`, usage);
    // i18n-exempt: a terminal command's answer, never shown in the window
    if (flag("--no-key") && key !== undefined)
      return invalid("--no-key cannot go with a key", usage);
    const budgetRaw = args.flags["--budget"];
    const budget =
      typeof budgetRaw === "string" ? /^\$?(\d+(?:\.\d+)?)\/(\w+)$/.exec(budgetRaw) : null;
    const period = SPEND_PERIODS.find((each) => each === budget?.[2]);
    if (budgetRaw !== undefined && (!budget || !period || Number(budget[1]) <= 0))
      return invalid(
        `--budget takes dollars and a period, such as 20/month; periods: ${SPEND_PERIODS.join(", ")}`,
      );
    const settings: SetupSettings = {
      ...(flag("--pause") || flag("--resume") ? { enabled: flag("--resume") } : {}),
      ...(flag("--prefer") || flag("--no-prefer") ? { prefer: flag("--prefer") } : {}),
      ...(budget && period
        ? { budget: { usd: Number(budget[1]), period } }
        : flag("--no-budget")
          ? { budget: null }
          : {}),
    };
    const connectionChange =
      typeof baseUrl === "string" ||
      protocol !== undefined ||
      key !== undefined ||
      flag("--no-key") ||
      models.length > 0 ||
      removeModels.length > 0;
    // i18n-exempt: a terminal command's answer, never shown in the window
    if (!connectionChange && typeof name !== "string" && Object.keys(settings).length === 0)
      return invalid("edit takes at least one change", usage);
    // i18n-exempt: a terminal command's answer, never shown in the window
    if (connectionChange && !row.custom)
      return invalid(
        `${nameOf(row)} is not a custom connection, so it has no address, key or models to change here; sign in again with ${C} account add`,
      );
    const refusal = setupPreferRefusal(row.account, nameOf(row), settings);
    if (refusal) return invalid(refusal);
    // The job sets the account's own settings after its save, on the account that save
    // returned: its checks can outlast this command, and a changed address saves a new connection.
    if (connectionChange)
      return shown(
        args,
        await op(connection, {
          do: "start",
          waitMs: WAIT_MS,
          ask: {
            kind: "edit",
            account: id,
            ...(typeof name === "string" ? { name } : {}),
            ...(typeof baseUrl === "string" ? { baseUrl } : {}),
            ...(protocol !== undefined ? { protocol } : {}),
            ...(key !== undefined ? { key } : {}),
            ...(flag("--no-key") ? { noKey: true as const } : {}),
            models,
            removeModels,
            allowHttp: flag("--allow-http"),
            ...settings,
          },
        }),
      );
    const changed: string[] = [];
    try {
      if (typeof name === "string") {
        await read(connection, "account", "inf:accounts:rename", [id, name]);
        // i18n-exempt: a terminal command's answer, never shown in the window
        changed.push(`renamed ${name}`);
      }
      await applySetupSettings(
        (channel, asked) => read(connection, "account", channel, asked),
        id,
        settings,
        changed,
      );
    } catch (error) {
      // Each setting is a request of its own, so the ones before a refusal stay set.
      if (changed.length === 0) throw error;
      // i18n-exempt: a terminal command's answer, never shown in the window
      throw new AxiError(
        `This edit was set in part. Set: ${changed.join(" · ")}. Refused, with nothing after it set: ${error instanceof Error ? error.message : String(error)}`,
        error instanceof AxiError ? error.code : "REFUSED",
        [`${C} account show ${id}`],
      );
    }
    // i18n-exempt: a terminal command's answer, never shown in the window
    return printed(args, { account: id, changed: changed.join(" · ") }, [
      `${C} account show ${id}`,
    ]);
  }

  async function test(args: AxiArguments, connection: CaptainConnection): Promise<string> {
    const row = await changeable(connection, one(args, "account", ACCOUNT_USAGE));
    const models = args.flags["--model"];
    if (row.custom)
      return shown(
        args,
        await op(connection, {
          do: "start",
          waitMs: WAIT_MS,
          ask: { kind: "test", account: idOf(row), models: Array.isArray(models) ? models : [] },
        }),
      );
    // A subscription's or key's test is the read of its model list, which sends no model turn.
    const checked = await read<{ outcome: string }>(connection, "account", "inf:models:check", [
      idOf(row),
    ]);
    const passed = checked.outcome === "checked";
    if (!passed) exits(1);
    // i18n-exempt: a terminal command's answer, never shown in the window
    return printed(
      args,
      {
        account: idOf(row),
        name: nameOf(row),
        test: passed ? "passed" : "failed",
        outcome: checked.outcome,
        words: MODEL_CHECK_WORDS[checked.outcome] ?? "The provider did not answer the read.",
      },
      passed ? [] : [`${C} account show ${idOf(row)}`],
    );
  }

  return async (args, connection, cwd) => {
    const verb = verbOf(args, ACCOUNT_VERBS, "account");
    const keyed = verb === "add" || verb === "edit" || verb === "answer";
    // i18n-exempt: a terminal command's answer, never shown in the window
    if (args.flags[KEY_STDIN_FLAG] !== undefined && !keyed)
      return invalid(`account ${verb} reads nothing from standard input`, usage);
    // An edit's settings, a remove and a subscription's test go through the window's own
    // requests, which the switch leaves on for the window, so the command reads the switch itself.
    if (SWITCHED_VERBS.has(verb)) {
      const { on } = await read<{ on: boolean }>(
        connection,
        "account",
        "inf:connector:account-setup:get",
      );
      // i18n-exempt: a terminal command's answer, never shown in the window
      if (!on) throw new AxiError(SETUP_OFF, "REFUSED", [`${C} account list`]);
    }
    switch (verb) {
      case "list": {
        // i18n-exempt: a terminal command's answer, never shown in the window
        if (args.positional.length > 1) return invalid("list takes no words", usage);
        const { all, away } = await listRows(connection);
        // i18n-exempt: a terminal command's answer, never shown in the window
        return printed(
          args,
          {
            ...listed(
              "accounts",
              all,
              // The computer is named only where an account is on another one.
              [
                "id",
                ...(all.some((row) => row.computer !== "") ? ["computer"] : []),
                "provider",
                "name",
                "state",
                "spend_priority",
              ],
              args,
              "0 accounts; add one with account add",
            ),
            ...(away.length > 0 ? { computers_away: away } : {}),
          },
          [`${C} account show <id>`, `${C} account providers`],
        );
      }
      case "providers": {
        const providers = await read<ProviderView[]>(connection, "account", "inf:auth:providers");
        // i18n-exempt: a terminal command's answer, never shown in the window
        const all = [
          ...providers.map((provider) => ({
            id: provider.id,
            name: provider.name,
            connects_with: provider.authTypes.includes("oauth")
              ? provider.authTypes.includes("api_key")
                ? "sign-in or key"
                : "sign-in"
              : provider.authTypes.includes("api_key")
                ? "key"
                : "unavailable",
            note: provider.unavailable?.note ?? "",
          })),
          { id: CUSTOM, name: "Custom API", connects_with: "key or none", note: "" },
        ];
        // i18n-exempt: a terminal command's answer, never shown in the window
        return printed(
          args,
          listed("providers", all, ["id", "name", "connects_with", "note"], args, "0 providers", {
            whole: true,
          }),
          [`${C} account add <id> --key-file <path>`, `${C} account add custom --help`],
        );
      }
      case "show": {
        const row = await found(connection, one(args, "account", ACCOUNT_USAGE));
        const listedRow =
          (await listRows(connection)).all.find((each) => each.id === idOf(row)) ?? {};
        const { custom, account } = row;
        // i18n-exempt: a terminal command's answer, never shown in the window
        return printed(
          args,
          {
            ...Object.fromEntries(Object.entries(listedRow).filter(([, value]) => value !== "")),
            ...(custom
              ? {
                  protocol: custom.protocol,
                  network: custom.mode,
                  key: custom.tokenCommand ? "token command" : custom.keyPresent ? "sent" : "none",
                  ...(custom.baseUrl.startsWith("http:") ? { unencrypted: true } : {}),
                  ...(custom.headers.length > 0
                    ? { headers: custom.headers.map((header) => header.name).join(", ") }
                    : {}),
                  models: custom.models.map((model) => ({
                    id: model.id,
                    context: model.context,
                    max_output: model.output,
                    state: model.checked ? "checked" : model.state,
                    failure: model.failure ?? "",
                  })),
                }
              : {
                  ...(account?.keepGoingOnCredits ? { keep_going_on_credits: true } : {}),
                  ...(account?.useOn ? { use_on: account.useOn } : {}),
                  ...(account?.useWhen ? { use_when: account.useWhen } : {}),
                  ...(account?.detail ? { detail: account.detail } : {}),
                }),
          },
          // Another computer's account is changed in Settings, under that computer's tab.
          row.computer
            ? []
            : [`${C} account test ${idOf(row)}`, `${C} account edit ${idOf(row)} --help`],
        );
      }
      case "add":
        return add(args, connection, cwd);
      case "edit":
        return edit(args, connection, cwd);
      case "test":
        return test(args, connection);
      case "remove": {
        const row = await changeable(connection, one(args, "account", ACCOUNT_USAGE));
        await read(connection, "account", "inf:accounts:remove", [idOf(row)]);
        // i18n-exempt: a terminal command's answer, never shown in the window
        return printed(args, { removed: idOf(row), name: nameOf(row) }, [`${C} account list`]);
      }
      case "wait": {
        const job = one(args, "job", ACCOUNT_USAGE);
        const after = args.flags["--after"];
        const seen = typeof after === "string" ? Number(after) : undefined;
        // i18n-exempt: a terminal command's answer, never shown in the window
        if (seen !== undefined && !Number.isInteger(seen))
          return invalid("--after takes the number an answer printed", usage);
        return shown(
          args,
          await op(connection, {
            do: "read",
            job,
            waitMs: WAIT_MS,
            ...(seen !== undefined ? { after: seen } : {}),
          }),
          seen,
        );
      }
      case "answer": {
        const job = one(args, "job", ACCOUNT_USAGE);
        const value = args.flags["--value"];
        const key = await keyOf(args, cwd);
        // i18n-exempt: a terminal command's answer, never shown in the window
        if ((typeof value === "string") === (key !== undefined))
          return invalid("answer takes --value, --key-file or a last - for standard input", usage);
        if (typeof value === "string") {
          // A key or a code typed as a word stays in the shell's history and the process list.
          const step = (await op(connection, { do: "read", job, waitMs: 0 })).view.signIn?.prompt;
          // i18n-exempt: a terminal command's answer, never shown in the window
          if (step?.kind === "secret" || step?.kind === "manual_code")
            return invalid(
              `This step takes a ${step.kind === "secret" ? "key" : "pasted code"}, which is never a word of the command line: answer it with --key-file <path>, or a last - for standard input`,
              [`${C} account answer ${job} - < answer.txt`],
            );
        }
        return shown(
          args,
          await op(connection, {
            do: "answer",
            job,
            value: typeof value === "string" ? value : (key ?? ""),
            waitMs: WAIT_MS,
          }),
        );
      }
      default: {
        const job = one(args, "job", ACCOUNT_USAGE);
        const answer = await op(connection, { do: "cancel", job });
        // i18n-exempt: a terminal command's answer, never shown in the window
        return printed(args, { job, state: answer.view.state }, [`${C} account list`]);
      }
    }
  };
}

/** `inf:models:check`'s outcomes in the command's words. */
// i18n-exempt: a terminal command's answer, never shown in the window
const MODEL_CHECK_WORDS: Record<string, string> = {
  checked: "The provider answered with the account's model list.",
  busy: "The account's sign-in is being updated; test it again in a moment.",
  "signed-out": "The account is signed out; sign in again.",
  "timed-out": "The provider did not answer in time.",
  missing: "The provider's own program is not on this computer.",
  failed: "The provider refused or failed the read.",
  none: "Nothing to check: the account is paused or gone, or its provider has no free read.",
};
