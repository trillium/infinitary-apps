import type { AccountView } from "@shared/accounts";
import { ANTIGRAVITY_PROVIDER_ID } from "@shared/antigravity";
import type { ClaudeTokenMint } from "@shared/claudeTokenFolder";
import * as m from "@shared/i18n/messages.generated";
import { MINT_PROBLEM_WORDS } from "@shared/mintProblemWords";
import { OPENCODE_FREE_PROVIDER_ID } from "@shared/opencode";
import { type AuthPromptView, CLAUDE_PROVIDER_ID } from "@shared/providers";
import {
  type ComputerSignIns,
  isSignInOrderChannel,
  type SignInOrderChannel,
  type SignInOrderRequest,
  type SignInStep,
  signInOrders,
} from "@shared/signIns";
import { installClient, missingClients } from "../accounts/clientSetup";
import { placeSavedSetupToken } from "../accounts/fork_savedSetupTokenFirst";
import { ANTIGRAVITY_ON_COMPUTERS } from "../antigravity/placedContract";
import { primeClaudeExecutable } from "../claude/claudeCli";
import { parseSetupToken } from "../claude/claudeSetupToken";
import { type MintDeps, TokenMints } from "../claude/claudeTokenMint";
import {
  clientReadsTokenDescriptor,
  installedClientVersion,
  SETUP_TOKENS,
} from "../claude/setupTokens";
import type { SavedResetReach } from "../codex/savedReset";
import {
  redeemOwnSavedReset,
  savedResetReach,
  setOwnUseSavedResets,
  signOutCodexHome,
} from "../codex/savedResets";
import { signInsReport } from "../computers/signInsReport";
import { contractChange, listsChange } from "../connection/contractChanges";
import { sealedSignInValues } from "../forge/signInValues";
import type { HostKeychain } from "../host";
import { hostEnv } from "../hostEnv";
import { trainsOnPrompts } from "../opencode/opencodeModels";
import {
  OPENCODE_FREE_MODELS_CHANGE,
  OPENCODE_OPEN_SOURCE_MODELS_CHANGE,
} from "../opencode/placedContract";
import type { AuthInteractionBridge } from "../pi/piAuth";
import type { SecretCustody } from "../secrets/custody";
import {
  type ComputerAccounts,
  type ComputerAccountsOptions,
  startComputerAccounts,
} from "./accounts";
import { type ComputerForgesOptions, type HeldForges, startComputerForges } from "./forges";

/**
 * A computer that runs work signing in to its own subscriptions for its
 * home (docs/helper.md, "Its own sign-ins"): it answers the home's sign-in
 * orders (src/shared/signIns.ts) and runs each sign-in here, into its own
 * store. Each step goes to the home once while it is in reach, and the
 * captain's answer comes back once inside an order: this computer keeps it
 * only as long as the provider's own flow holds it.
 *
 * Nothing opens a browser here: a link the flow names is the home's to open,
 * on the captain's screen. A sign-in whose home goes out of reach stops,
 * since nobody could answer it.
 *
 * Its sign-in where projects live (`./forges.ts`) answers the same way: the
 * host's code to read goes to the home as a step, and this computer finishes
 * the sign-in itself.
 */

type Tell = (channel: "inf:work:sign-in" | "inf:work:sign-ins", args: unknown) => Promise<unknown>;

type Running = {
  readonly abort: AbortController;
  /** Prompts waiting for the captain, by prompt id. */
  readonly prompts: Map<
    string,
    { resolve: (value: string) => void; reject: (error: Error) => void }
  >;
};

/** The home reads which login a Claude account uses (`claude-login-on-account-rows.md`). */
const CLAUDE_LOGIN_ROWS = contractChange("claude-login-on-account-rows");
/** The home reads which projects each account may serve (`account-use-on.md`). */
const ACCOUNT_USE_ON = contractChange("account-use-on");
/** The home reads a move onto one Antigravity account (`antigravity-moved-on-sign-ins.md`). */
const ANTIGRAVITY_MOVED = contractChange("antigravity-moved-on-sign-ins");
/** The home reads the models held on an account's credits (`model-holds-on-rows.md`). */
const MODEL_HOLD_ROWS = contractChange("model-holds-on-rows");
/** The home asks this computer to make a setup token from a pasted code (`setup-token-mint-on-work.md`). */
export const SETUP_TOKEN_MINT = contractChange("setup-token-mint-on-work");

/** The guided mint as a sign-in drives it: the home's `TokenMints`, over this computer's token folder. */
export type HeldMints = Pick<TokenMints, "start" | "watch" | "code" | "cancel">;

/**
 * This computer's account rows as its home reads them: which login a Claude
 * account uses, which projects each account may serve and which of its
 * models are held go only to a home that lists each change. That
 * `claudeLogin` is there at all tells the home this computer keeps each
 * Claude account in a folder of its own. A plan's kind is never sent
 * (`account-use-on`).
 */
export function rowsForHome(
  views: readonly AccountView[],
  homeChanges: readonly string[] | null | undefined,
): AccountView[] {
  const login = listsChange(homeChanges, CLAUDE_LOGIN_ROWS);
  const useOnRows = listsChange(homeChanges, ACCOUNT_USE_ON);
  const holds = listsChange(homeChanges, MODEL_HOLD_ROWS);
  const antigravity = listsChange(homeChanges, ANTIGRAVITY_ON_COMPUTERS);
  const opencode = listsChange(homeChanges, OPENCODE_FREE_MODELS_CHANGE);
  const setupTokens = listsChange(homeChanges, SETUP_TOKENS);
  return views
    .filter((view) => antigravity || view.providerId !== ANTIGRAVITY_PROVIDER_ID)
    .filter((view) => opencode || view.providerId !== OPENCODE_FREE_PROVIDER_ID)
    .map(({ claudeLogin, planSide: _never, useOn, modelHolds, setupToken, ...view }) => ({
      ...view,
      ...(login && claudeLogin ? { claudeLogin } : {}),
      ...(useOnRows && useOn ? { useOn } : {}),
      ...(holds && modelHolds ? { modelHolds } : {}),
      ...(setupTokens && setupToken ? { setupToken: true as const } : {}),
    }));
}

export type SignInHostOptions = {
  accounts: ComputerAccounts;
  forges: HeldForges;
  /** Asks the home once, while it is in reach (`HomeLink.invoke`). */
  tell: Tell;
  log: (line: string) => void;
  /** This computer's reach for using an account's saved Codex reset (`savedResetReach`). */
  savedResets?: SavedResetReach;
  /** The contract changes its home listed (`HomeLinkState.homeChanges`); absent, none. */
  homeChanges?: () => readonly string[] | null | undefined;
  /** Makes a setup token here (`setup-token-mint-on-work`); absent where this computer adopts no token files. */
  mints?: HeldMints;
  /** Reads the token folder again once a token is kept, so its account appears without the minute's wait. */
  adoptTokens?: () => Promise<void>;
  /**
   * Whether this computer's Claude client can read a setup token. Absent,
   * the installed client's version is read; a unit test injects it so no
   * real client starts.
   */
  clientReadsSetupToken?: () => Promise<boolean>;
};

export class SignInHost {
  private readonly running = new Map<string, Running>();
  /** The one sign-in where projects live running here, by the home's id for it. */
  private forging: string | undefined;
  /** Each running sign-in's whole run, its store's cleanup included. */
  private readonly ending = new Set<Promise<void>>();
  private stopped = false;

  constructor(private readonly options: SignInHostOptions) {}

  /** Answers one sign-in order the home asked, or throws why not. */
  async answer(channel: string, args: unknown): Promise<unknown> {
    if (this.stopped) throw new Error("This computer is stopping.");
    if (!isSignInOrderChannel(channel))
      throw new Error(`${channel} is not a request this computer answers.`);
    const parsed = signInOrders[channel].request.safeParse(args);
    if (!parsed.success) throw new Error(`Rejected ${channel}: malformed request`);
    return this.order(channel, parsed.data);
  }

  /** What this computer can sign in to and is signed in to, with its allowance. */
  list(): Promise<ComputerSignIns> {
    const { accounts, forges } = this.options;
    const changes = this.options.homeChanges?.();
    const showsAntigravity = listsChange(changes, ANTIGRAVITY_ON_COMPUTERS);
    const showsOpenCode = listsChange(changes, OPENCODE_FREE_MODELS_CHANGE);
    const showsTraining = listsChange(changes, OPENCODE_OPEN_SOURCE_MODELS_CHANGE);
    const canRead = (providerId: string) =>
      (showsAntigravity || providerId !== ANTIGRAVITY_PROVIDER_ID) &&
      (showsOpenCode || providerId !== OPENCODE_FREE_PROVIDER_ID);
    const canAddToken = this.options.mints !== undefined && listsChange(changes, SETUP_TOKEN_MINT);
    return signInsReport({
      ...accounts,
      forges: forges.view,
      rows: (views) => rowsForHome(views, changes),
      providers: () => accounts.providers().filter((provider) => canRead(provider.id)),
      allowance: () => {
        const quota = accounts.allowance();
        return quota && !showsAntigravity
          ? { ...quota, providers: quota.providers.filter((row) => row.provider !== "antigravity") }
          : quota;
      },
      servedProvider: canRead,
      // An older home is sent none: it has no card to raise.
      antigravityMoved: listsChange(changes, ANTIGRAVITY_MOVED)
        ? accounts.antigravityMoved
        : () => undefined,
      servedModel: (model) => showsTraining || !trainsOnPrompts(model),
    }).then((report) => (canAddToken ? { ...report, canAddToken: true } : report));
  }

  /** Tells the home its sign-ins again once the model checks a home edit started end. */
  private settled(checks: Promise<void>[]): void {
    if (checks.length) void Promise.allSettled(checks).then(() => this.report());
  }

  /** A welcome can follow a quick redial without dropped ever running. */
  reached(): void {
    this.dropped();
    void this.report();
  }

  /** The home went out of reach: nobody can answer a sign-in running here, so each stops. */
  dropped(): void {
    for (const running of this.running.values()) running.abort.abort();
    if (this.forging) this.options.forges.cancel();
  }

  /** Tells the home this computer's sign-ins whole, once, when it is in reach. */
  async report(): Promise<void> {
    if (this.stopped) return;
    try {
      await this.options.tell("inf:work:sign-ins", [await this.list()]);
    } catch (error) {
      this.options.log(`the home did not hear this computer's sign-ins: ${messageOf(error)}`);
    }
  }

  /** Stops every sign-in running here and resolves once each has let go of its store. */
  async close(): Promise<void> {
    this.stopped = true;
    const ending = [...this.ending];
    this.dropped();
    await Promise.all(ending);
    await this.options.accounts.vault.swept();
  }

  private async order<C extends SignInOrderChannel>(
    channel: C,
    request: SignInOrderRequest<C>,
  ): Promise<unknown> {
    switch (channel) {
      case "inf:sign-ins:missing-clients":
        return missingClients();
      case "inf:sign-ins:install-client":
        return installClient((request as SignInOrderRequest<"inf:sign-ins:install-client">)[0]);
      case "inf:sign-ins:list":
        return this.list();
      case "inf:sign-ins:start": {
        const [start] = request as SignInOrderRequest<"inf:sign-ins:start">;
        // Asked again: it is already running.
        if (!this.running.has(start.signInId))
          if (start.setupToken) this.mint(start.signInId, start.setupToken);
          else this.start(start);
        return { ok: true };
      }
      case "inf:sign-ins:answer": {
        const [answer] = request as SignInOrderRequest<"inf:sign-ins:answer">;
        const waiting = this.running.get(answer.signInId)?.prompts.get(answer.promptId);
        if (!waiting) throw new Error("That sign-in is no longer waiting for an answer.");
        this.running.get(answer.signInId)?.prompts.delete(answer.promptId);
        if (answer.value === null) waiting.reject(new Error("Sign in cancelled"));
        else waiting.resolve(answer.value);
        return { ok: true };
      }
      case "inf:sign-ins:cancel": {
        const [cancel] = request as SignInOrderRequest<"inf:sign-ins:cancel">;
        this.running.get(cancel.signInId)?.abort.abort();
        if (this.forging === cancel.signInId) this.options.forges.cancel();
        return { ok: true };
      }
      case "inf:sign-ins:remove": {
        const [remove] = request as SignInOrderRequest<"inf:sign-ins:remove">;
        if (!this.options.accounts.vault.get(remove.accountId))
          throw new Error("This computer has no account with that id.");
        // Claude's own login goes too when Firstmate made it here; the home says which.
        const signedOut = await this.options.accounts.vault.remove(remove.accountId);
        void this.report();
        return { ok: true, ...(signedOut ? { login: signedOut.login } : {}) };
      }
      case "inf:sign-ins:forge": {
        const [forge] = request as SignInOrderRequest<"inf:sign-ins:forge">;
        // Asked again: it is already running.
        if (this.forging !== forge.signInId)
          this.forge(forge.signInId, (step) => this.options.forges.start(forge.host, step));
        return { ok: true };
      }
      case "inf:sign-ins:forge-cli": {
        const [cli] = request as SignInOrderRequest<"inf:sign-ins:forge-cli">;
        // The rows it changed reach the home as its sign-ins, whole; the answer carries no token.
        return this.options.forges.signInWithCli(cli.host);
      }
      case "inf:sign-ins:forge-prefer-cli": {
        const [prove] = request as SignInOrderRequest<"inf:sign-ins:forge-prefer-cli">;
        // The proof and the replacement run here; the answer names a check, never a token.
        return this.options.forges.preferCli(prove);
      }
      case "inf:sign-ins:forge-key": {
        const [input] = request as SignInOrderRequest<"inf:sign-ins:forge-key">;
        // The key is kept only in this computer's store; the answer names the host, never the key.
        return this.options.forges.signInWithKey(input);
      }
      case "inf:sign-ins:forge-browser": {
        const [{ signInId, ...input }] =
          request as SignInOrderRequest<"inf:sign-ins:forge-browser">;
        if (this.forging !== signInId)
          this.forge(signInId, (step) => this.options.forges.startBrowser(input, step));
        return { ok: true };
      }
      case "inf:sign-ins:commit-identity": {
        const [host, identity, revision] =
          request as SignInOrderRequest<"inf:sign-ins:commit-identity">;
        this.options.forges.setCommitIdentity(host, identity, revision);
        return { ok: true };
      }
      case "inf:sign-ins:forge-out": {
        const [out] = request as SignInOrderRequest<"inf:sign-ins:forge-out">;
        // The rows it changed reach the home as its sign-ins, whole.
        this.options.forges.signOut(out.host);
        return { ok: true };
      }
      case "inf:sign-ins:custom-address": {
        const [baseUrl] = request as SignInOrderRequest<"inf:sign-ins:custom-address">;
        return this.options.accounts.vault.customAddress(baseUrl);
      }
      case "inf:sign-ins:custom-profiles":
        return this.options.accounts.vault.customProfiles();
      case "inf:sign-ins:custom-review": {
        const [baseUrl, mode, pem] = request as SignInOrderRequest<"inf:sign-ins:custom-review">;
        return this.options.accounts.vault.customReview(baseUrl, mode, pem);
      }
      case "inf:sign-ins:custom-connect": {
        const [input] = request as SignInOrderRequest<"inf:sign-ins:custom-connect">;
        // The key stays in the draft on this computer. The answer is a view, never the key.
        return this.options.accounts.vault.customConnect(input);
      }
      case "inf:sign-ins:custom-check": {
        const [draftId, modelId] = request as SignInOrderRequest<"inf:sign-ins:custom-check">;
        return this.options.accounts.vault.customCheck(draftId, modelId);
      }
      case "inf:sign-ins:custom-discover": {
        const [draftId] = request as SignInOrderRequest<"inf:sign-ins:custom-discover">;
        return this.options.accounts.vault.customDiscover(draftId);
      }
      case "inf:sign-ins:custom-cancel": {
        const [draftId] = request as SignInOrderRequest<"inf:sign-ins:custom-cancel">;
        this.options.accounts.vault.customCancel(draftId);
        return { ok: true };
      }
      case "inf:sign-ins:custom-save": {
        const [draftId, paused] = request as SignInOrderRequest<"inf:sign-ins:custom-save">;
        const record = await this.options.accounts.vault.customSave(draftId, paused);
        // A connection approved from the home's starts following what the home last sent at once.
        this.settled(this.options.accounts.vault.reapplyCustomHome());
        const view = this.options.accounts.vault
          .customViews()
          .find((entry) => entry.accountId === record.id);
        if (!view) throw new Error("This connection could not be saved.");
        void this.report();
        return view;
      }
      case "inf:sign-ins:custom-recheck": {
        const [accountId] = request as SignInOrderRequest<"inf:sign-ins:custom-recheck">;
        const view = await this.options.accounts.vault.customRecheck(accountId);
        void this.report();
        return view;
      }
      case "inf:sign-ins:custom-definitions": {
        const [definitions] = request as SignInOrderRequest<"inf:sign-ins:custom-definitions">;
        this.settled(this.options.accounts.vault.applyCustomHome(definitions));
        void this.report();
        return { ok: true };
      }
      case "inf:sign-ins:keep-going": {
        const [keep] = request as SignInOrderRequest<"inf:sign-ins:keep-going">;
        if (!this.options.accounts.vault.get(keep.accountId))
          throw new Error("This computer has no account with that id.");
        // Saved only here; the vault refuses a provider that sells no credits.
        this.options.accounts.setKeepGoingOnCredits(keep.accountId, keep.on);
        void this.report();
        return { ok: true };
      }
      case "inf:sign-ins:allowance-reader": {
        const [set] = request as SignInOrderRequest<"inf:sign-ins:allowance-reader">;
        this.ownAccount(set.accountId);
        // Saved only here; the vault refuses an account that is not Claude.
        const save = this.options.accounts.setAllowanceReader;
        if (!save) throw new Error("This computer reads no allowance with a reader.");
        save(set.accountId, set.command ?? undefined);
        void this.report();
        return { ok: true };
      }
      case "inf:sign-ins:allowance-reader-check": {
        const [check] = request as SignInOrderRequest<"inf:sign-ins:allowance-reader-check">;
        const run = this.options.accounts.checkReader;
        if (!run) throw new Error("This computer reads no allowance with a reader.");
        return run(check.command);
      }
      case "inf:sign-ins:model-check": {
        const [check] = request as SignInOrderRequest<"inf:sign-ins:model-check">;
        this.ownAccount(check.accountId);
        const run = this.options.accounts.checkModels;
        if (!run) throw new Error("This computer checks no account for new models.");
        // The home asks for this computer's rows once a read landed, so its lists reach its board.
        return run(check.accountId);
      }
      case "inf:sign-ins:use-on": {
        const [use] = request as SignInOrderRequest<"inf:sign-ins:use-on">;
        this.ownAccount(use.accountId);
        // Saved only here; the home reads it from this computer's rows.
        this.options.accounts.vault.setUseOn(use.accountId, use.projects);
        void this.report();
        return { ok: true };
      }
      case "inf:sign-ins:allow-new-project": {
        const [choice] = request as SignInOrderRequest<"inf:sign-ins:allow-new-project">;
        this.ownAccount(choice.accountId);
        this.options.accounts.vault.allowNewProject(choice.accountId, choice.projectId);
        void this.report();
        return { ok: true };
      }
      case "inf:sign-ins:rename": {
        const [rename] = request as SignInOrderRequest<"inf:sign-ins:rename">;
        this.ownAccount(rename.accountId);
        this.options.accounts.vault.rename(rename.accountId, rename.label);
        void this.report();
        return { ok: true };
      }
      case "inf:sign-ins:set-enabled": {
        const [set] = request as SignInOrderRequest<"inf:sign-ins:set-enabled">;
        this.ownAccount(set.accountId);
        // A paused account keeps its sign-in; the home's routing skips it.
        this.options.accounts.vault.setEnabled(set.accountId, set.enabled);
        void this.report();
        return { ok: true };
      }
      case "inf:sign-ins:hold-refused": {
        const [hold] = request as SignInOrderRequest<"inf:sign-ins:hold-refused">;
        this.ownAccount(hold.accountId);
        // The home's routing reads the refusal from this computer's rows.
        this.options.accounts.vault.noteCutOff(hold.accountId, { class: "refused" });
        void this.report();
        return { ok: true };
      }
      case "inf:sign-ins:try-again": {
        const [attempt] = request as SignInOrderRequest<"inf:sign-ins:try-again">;
        this.ownAccount(attempt.accountId);
        this.options.accounts.vault.tryAgain(attempt.accountId);
        void this.report();
        return { ok: true };
      }
      case "inf:sign-ins:try-saved-setup-token": {
        const [input] = request as SignInOrderRequest<"inf:sign-ins:try-saved-setup-token">;
        return this.trySavedSetupToken(input.accountId, input.name, input.token);
      }
      case "inf:sign-ins:read-saved-setup-token": {
        const [input] = request as SignInOrderRequest<"inf:sign-ins:read-saved-setup-token">;
        return this.readSavedSetupToken(input.accountId);
      }
      case "inf:sign-ins:limit-reset": {
        const [reset] = request as SignInOrderRequest<"inf:sign-ins:limit-reset">;
        this.ownAccount(reset.accountId);
        await this.options.accounts.endSpentHold?.(reset.accountId, reset.since);
        // Before the answer: the home reads these rows once its order returns, and asks for none.
        await this.report();
        return { ok: true };
      }
      case "inf:sign-ins:pin": {
        const [pin] = request as SignInOrderRequest<"inf:sign-ins:pin">;
        if (pin.accountId !== null) this.ownAccount(pin.accountId);
        // The vault refuses an account of another provider.
        this.options.accounts.vault.setPin(pin.providerId, pin.accountId);
        void this.report();
        return { ok: true };
      }
      case "inf:sign-ins:use-saved-reset": {
        const [use] = request as SignInOrderRequest<"inf:sign-ins:use-saved-reset">;
        this.ownAccount(use.accountId);
        const reach = this.options.savedResets;
        if (!reach) throw new Error("This computer cannot use a saved reset.");
        const { vault } = this.options.accounts;
        // Asked again: it is already running.
        if (this.running.has(use.signInId)) return { ok: true };
        this.run(
          use.signInId,
          async (bridge) => ({
            kind: "ended",
            outcome: "signed-in",
            accountId: use.accountId,
            savedReset: await redeemOwnSavedReset(
              vault,
              reach,
              use.accountId,
              use.signIn ? bridge : undefined,
            ),
          }),
          // The allowance it refilled reaches the home as this computer's sign-ins.
          async () => {
            await this.options.accounts.readAllowance("demand");
          },
        );
        return { ok: true };
      }
      case "inf:sign-ins:use-saved-resets": {
        const [turn] = request as SignInOrderRequest<"inf:sign-ins:use-saved-resets">;
        this.ownAccount(turn.accountId);
        const reach = this.options.savedResets;
        if (!reach) throw new Error("This computer cannot use a saved reset.");
        const { vault } = this.options.accounts;
        // Turning it off signs nothing in: it is saved and answered here, with no flow.
        if (!turn.on) {
          await setOwnUseSavedResets(vault, reach, turn.accountId, false, undefined);
          await this.report();
          return { ok: true };
        }
        // Asked again: it is already running.
        if (this.running.has(turn.signInId)) return { ok: true };
        this.run(
          turn.signInId,
          async (bridge) => {
            await setOwnUseSavedResets(
              vault,
              reach,
              turn.accountId,
              turn.on,
              turn.signIn ? bridge : undefined,
            );
            return { kind: "ended", outcome: "signed-in", accountId: turn.accountId };
          },
          // The switch reaches the home on this computer's account rows.
          async () => {
            await this.report();
          },
        );
        return { ok: true };
      }
      case "inf:sign-ins:read-allowance": {
        const [asked] = request as SignInOrderRequest<"inf:sign-ins:read-allowance">;
        if (asked?.recheck) this.options.accounts.recheckCredits?.();
        // The reading reaches the home as this computer's sign-ins, whole.
        await this.options.accounts.readAllowance("demand");
        return { ok: true };
      }
      default:
        throw new Error(`${channel} is not a request this computer answers.`);
    }
  }

  private ownAccount(accountId: string): void {
    if (!this.options.accounts.vault.get(accountId))
      throw new Error("This computer has no account with that id.");
  }

  /**
   * Tries a saved setup token for an account still on the Terminal's login.
   * A refusal is `{ refused: true }` and never names the token: a thrown
   * error from the write can carry a path, so it is dropped.
   */
  private async trySavedSetupToken(
    accountId: string,
    name: string,
    token: string,
  ): Promise<{ ok: true } | { refused: true }> {
    const folder = this.options.accounts.tokenDir;
    if (!folder) return { refused: true };
    const placed = await placeSavedSetupToken({
      folder,
      name,
      token,
      clientReads:
        this.options.clientReadsSetupToken ??
        (() => installedClientVersion().then((version) => clientReadsTokenDescriptor(version))),
      adopt: async () => this.options.accounts.adoptTokens?.(),
      joined: () => this.options.accounts.vault.setupTokens.has(accountId),
    });
    if (placed !== "placed") return { refused: true };
    await this.report();
    return { ok: true };
  }

  /** One saved token, or a refusal. The value is the answer and is not logged. */
  private readSavedSetupToken(accountId: string): { token: string } | { refused: true } {
    try {
      const token = this.options.accounts.vault.setupTokens.token(accountId);
      if (!token || parseSetupToken(token) === undefined) return { refused: true };
      return { token };
    } catch {
      return { refused: true };
    }
  }

  /**
   * Makes a setup token here for the home (`setup-token-mint-on-work`): the
   * link the client prints goes to the home as a notice, its paste box as a
   * prompt, and the code comes back once in the answer and goes straight to
   * the client. The token goes from the client to `<name>.token`; the steps
   * name only the address and a plain reason.
   */
  private mint(
    signInId: string,
    token: NonNullable<SignInOrderRequest<"inf:sign-ins:start">[0]["setupToken"]>,
  ): void {
    this.run(
      signInId,
      async (bridge) => {
        const { mints } = this.options;
        if (!mints) throw new Error(m.settingsDevicesTokenNoFolder());
        const started = await mints.start(token.name, false);
        if (started.state === "failed") throw new Error(mintWords(started));
        // A sign-in the home cancelled while the client was being found has no listener to hear it.
        if (bridge.signal?.aborted) {
          mints.cancel(started.id);
          throw new Error("cancelled");
        }
        // A sign-in the home cancels stops the client as well.
        const stop = () => mints.cancel(started.id);
        bridge.signal?.addEventListener("abort", stop, { once: true });
        let stopWatching = () => {};
        try {
          const finished = await new Promise<ClaudeTokenMint>((resolve) => {
            let asked = false;
            stopWatching = mints.watch(started.id, (state) => {
              if (state.state === "waiting" && state.url && !asked) {
                asked = true;
                bridge.notify({
                  providerId: CLAUDE_PROVIDER_ID,
                  kind: "auth_url",
                  message: m.settingsDevicesTokenLink(),
                  url: state.url,
                });
                // The page's code goes to the client once; a cancelled prompt leaves the abort to end the mint.
                void bridge
                  .prompt({
                    promptId: `token-${started.id}`,
                    providerId: CLAUDE_PROVIDER_ID,
                    kind: "manual_code",
                    message: m.settingsDevicesTokenPaste(),
                  })
                  .then(
                    (code) => mints.code(started.id, code),
                    () => undefined,
                  );
              }
              if (state.state === "done" || state.state === "failed") resolve(state);
            });
          });
          if (finished.state === "failed") throw new Error(mintWords(finished));
        } finally {
          stopWatching();
          bridge.signal?.removeEventListener("abort", stop);
        }
        return { kind: "ended", outcome: "signed-in" };
      },
      async () => {
        await this.options.adoptTokens?.();
        await this.report();
      },
    );
  }

  private start(start: SignInOrderRequest<"inf:sign-ins:start">[0]): void {
    const { vault } = this.options.accounts;
    this.run(
      start.signInId,
      async (bridge) => {
        let accountId = start.accountId;
        const provider = accountId ? vault.get(accountId)?.providerId : start.providerId;
        if (
          provider === ANTIGRAVITY_PROVIDER_ID &&
          !listsChange(this.options.homeChanges?.(), ANTIGRAVITY_ON_COMPUTERS)
        )
          throw new Error(m.commandHomeUpdate());
        if (
          provider === OPENCODE_FREE_PROVIDER_ID &&
          !listsChange(this.options.homeChanges?.(), OPENCODE_FREE_MODELS_CHANGE)
        )
          throw new Error(m.commandHomeUpdate());
        if (accountId) {
          if (!vault.get(accountId)) throw new Error("This computer has no account with that id.");
          // With `another`, the provider's own sign-in runs at once (`computer-sign-in-another.md`).
          await vault.signIn(accountId, bridge, start.another === true);
        } else
          accountId = (
            await vault.add(
              start.providerId,
              start.type,
              bridge,
              start.enterpriseHost ? { enterpriseHost: start.enterpriseHost } : {},
            )
          ).id;
        return { kind: "ended", outcome: "signed-in", accountId };
      },
      async (ended) => {
        // The new row at once; its own model list and allowance once each lands.
        await this.report();
        if (ended.accountId) void this.options.accounts.readModels?.(ended.accountId);
        await this.options.accounts.readAllowance("sign-in");
      },
    );
  }

  /**
   * Runs one flow that may ask the captain here: its prompts and notices go
   * to the home as steps, and its end as the last step; `after` follows a
   * flow that ended as it meant to.
   */
  private run(
    signInId: string,
    work: (bridge: AuthInteractionBridge) => Promise<Extract<SignInStep, { kind: "ended" }>>,
    after: (ended: Extract<SignInStep, { kind: "ended" }>) => Promise<void>,
  ): void {
    const running: Running = { abort: new AbortController(), prompts: new Map() };
    this.running.set(signInId, running);
    const stop = () => {
      for (const waiting of running.prompts.values())
        waiting.reject(new Error("Sign in cancelled"));
      running.prompts.clear();
    };
    running.abort.signal.addEventListener("abort", stop, { once: true });
    const bridge: AuthInteractionBridge = {
      prompt: (prompt: AuthPromptView) =>
        new Promise<string>((resolve, reject) => {
          if (running.abort.signal.aborted) {
            reject(new Error("Sign in cancelled"));
            return;
          }
          running.prompts.set(prompt.promptId, { resolve, reject });
          void this.step(signInId, { kind: "prompt", prompt });
        }),
      notify: (notice) => void this.step(signInId, { kind: "notice", notice }),
      // The link is the captain's to open, at home; nothing opens here.
      openExternal: async () => {},
      signal: running.abort.signal,
    };
    const flow = (async () => {
      let ended: Extract<SignInStep, { kind: "ended" }>;
      try {
        ended = await work(bridge);
      } catch (error) {
        ended = running.abort.signal.aborted
          ? { kind: "ended", outcome: "cancelled" }
          : { kind: "ended", outcome: "failed", error: messageOf(error) };
      } finally {
        running.abort.signal.removeEventListener("abort", stop);
        // A prompt still open when the flow ended has nobody left to answer it.
        stop();
        this.running.delete(signInId);
      }
      await this.step(signInId, ended);
      if (ended.outcome === "failed" || ended.outcome === "cancelled") return;
      await after(ended);
    })();
    this.ending.add(flow);
    void flow.finally(() => this.ending.delete(flow));
  }

  /**
   * Starts the sign-in where projects live here; a newer one ends the last,
   * since only one code is ever on screen. Its code and its end go to the
   * home as steps, and the rows it changed as this computer's sign-ins.
   */
  private forge(
    signInId: string,
    start: (step: (step: SignInStep) => void) => Promise<void>,
  ): void {
    this.forging = signInId;
    const run = Promise.resolve()
      .then(() =>
        start((step) => {
          if (step.kind === "ended" && this.forging === signInId) this.forging = undefined;
          void this.step(signInId, step);
        }),
      )
      .catch((error: unknown) => {
        if (this.forging === signInId) this.forging = undefined;
        void this.step(signInId, { kind: "ended", outcome: "failed", error: messageOf(error) });
      });
    this.ending.add(run);
    void run.finally(() => this.ending.delete(run));
  }

  private async step(signInId: string, step: SignInStep): Promise<void> {
    try {
      await this.options.tell("inf:work:sign-in", [{ signInId, step }]);
    } catch (error) {
      // The home is out of reach: nobody can answer, so the sign-in stops.
      this.running.get(signInId)?.abort.abort();
      if (this.forging === signInId) this.options.forges.cancel();
      this.options.log(`a sign-in step did not reach the home: ${messageOf(error)}`);
    }
  }
}

function mintWords(mint: ClaudeTokenMint): string {
  return MINT_PROBLEM_WORDS[mint.problem ?? "other"]();
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** The guided mint over this computer's token folder, started the way the home's own is. */
function makeMints(folder: string, stand?: Partial<MintDeps>): TokenMints {
  return new TokenMints({
    folder: () => folder,
    claude: () => primeClaudeExecutable(),
    env: () => hostEnv(),
    ...stand,
  });
}

/** This computer's own sign-ins, as the helper holds them once loaded. */
export type HeldSignIns = {
  accounts: ComputerAccounts;
  forges: HeldForges;
  host: SignInHost;
  close: () => Promise<void>;
};

/**
 * Loads this computer's own sign-ins: its store, its allowance and the host
 * that answers the home's sign-in orders. The helper loads it with the first
 * order about sign-ins, the first conversation, or at start when it already
 * holds a sign-in, so a computer that signs in to nothing never loads it.
 */
export async function startSignIns(options: {
  dataDir: string;
  packaged: boolean;
  tell: Tell;
  log: (line: string) => void;
  /** This Mac's saved passwords, read only without asking (`ComputerAccountsOptions.keychain`). */
  keychain?: HostKeychain;
  /** The version of Infinitary it runs, as it greets the Codex CLI. */
  appVersion?: string;
  /** The Codex CLI it finds and starts (`savedResetReach`); a test hands in a stand-in. */
  codex?: Parameters<typeof savedResetReach>[2];
  accounts?: (options: ComputerAccountsOptions) => Promise<ComputerAccounts>;
  forges?: (options: ComputerForgesOptions) => HeldForges;
  /** The contract changes its home listed (`SignInHostOptions.homeChanges`). */
  homeChanges?: () => readonly string[] | null | undefined;
  /** Stand-ins for the mint's client and environment; a test never reaches a real sign-in. */
  mints?: Partial<MintDeps>;
  /**
   * This computer's native custody, the standby lock's: its sign-ins' tokens
   * are sealed under a key it keeps (docs/helper.md, "Its own sign-ins").
   * Absent where this computer has no native store, and each file keeps its
   * own token, as before.
   */
  custody?: SecretCustody;
}): Promise<HeldSignIns> {
  let host: SignInHost | undefined;
  const version = options.appVersion ?? "0.0.0";
  const accounts = await (options.accounts ?? startComputerAccounts)({
    dataDir: options.dataDir,
    packaged: options.packaged,
    clientVersion: version,
    // A new reading is news to the home.
    onAllowance: () => void host?.report(),
    // A settled model list is news too: OpenRouter's models arrive with it.
    onModels: () => void host?.report(),
    log: options.log,
    ...(options.keychain ? { keychain: options.keychain } : {}),
    signOutCodex: (home) => signOutCodexHome(home, version, options.codex),
  });
  const forges = (options.forges ?? startComputerForges)({
    dataDir: options.dataDir,
    packaged: options.packaged,
    // A sign-in made or gone, or its health, is news to the home.
    onChange: () => void host?.report(),
    log: options.log,
    ...(options.custody ? { values: sealedSignInValues(options.custody) } : {}),
  });
  const mints = accounts.tokenDir ? makeMints(accounts.tokenDir, options.mints) : undefined;
  host = new SignInHost({
    accounts,
    forges,
    ...(mints ? { mints } : {}),
    ...(accounts.adoptTokens ? { adoptTokens: accounts.adoptTokens } : {}),
    tell: options.tell,
    log: options.log,
    savedResets: savedResetReach(accounts.vault, version, options.codex),
    ...(options.homeChanges ? { homeChanges: options.homeChanges } : {}),
  });
  const held = host;
  // A cut-off a turn here met, or its end, is news to the home: a task it
  // runs here waits on it there (docs/helper.md, "Its own sign-ins").
  const unhear = accounts.vault.onCutOffChange(() => void held.report());
  return {
    accounts,
    forges,
    host: held,
    close: async () => {
      unhear();
      await held.close();
      forges.close();
      accounts.close();
    },
  };
}
