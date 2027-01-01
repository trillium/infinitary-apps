import type {
  ClaudeTokenFolderView,
  ClaudeTokenMint,
  MintProblem,
  TokenPassReason,
} from "@shared/claudeTokenFolder";
import { FACT_GAP } from "@shared/factGap";
import * as m from "@shared/i18n/messages.generated";
import { MINT_PROBLEM_WORDS } from "@shared/mintProblemWords";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { useShellStore } from "../app/store";
import { Badge, Button, Input } from "../design";
import { focusWithRing } from "../design/focus";
import { SettingRow } from "./settingRows";
import "./claudeTokenFolder.css";

/**
 * Settings → Intelligence: the folder of Claude setup tokens
 * (docs/claude-client.md, "A folder of setup tokens"). Each file is its own
 * account. The section shows each by name and fingerprint, never the value,
 * and the files passed over and why. Prefer for crew work on the account
 * chooses which one the crew uses first. A guided add shows the sign-in
 * address; the person opens it themselves and the app handles no password.
 */

export const PASS_WORDS: Record<TokenPassReason, (name: string) => string> = {
  open: (name) => m.settingsClaudeTokensPassedOpen({ name }),
  "not-own": (name) => m.settingsClaudeTokensPassedNotOwn({ name }),
  link: (name) => m.settingsClaudeTokensPassedLink({ name }),
  "not-file": (name) => m.settingsClaudeTokensPassedNotFile({ name }),
  "bad-name": (name) => m.settingsClaudeTokensPassedBadName({ name }),
};

export { MINT_PROBLEM_WORDS };

/** The words for what a run's settings put ahead of these accounts, and a terminal token the app ignores. */
export function routeWarnings(view: ClaudeTokenFolderView): string[] {
  const lines: string[] = [];
  if (view.route === "run-settings") lines.push(m.settingsClaudeTokensRouteRunSettings());
  if (view.terminalTokenSet) lines.push(m.settingsClaudeTokensTerminal());
  return lines;
}

const POLL_MS = 1000;
const SECTION = "[data-claude-token-folder]";

export function ClaudeTokenFolderSection() {
  const [view, setView] = useState<ClaudeTokenFolderView | undefined>();
  const [refusal, setRefusal] = useState(false);
  const [adding, setAdding] = useState(false);
  const [account, setAccount] = useState("");
  const [mint, setMint] = useState<ClaudeTokenMint | undefined>();
  const [problem, setProblem] = useState<MintProblem | undefined>();
  const [replace, setReplace] = useState(false);
  const [code, setCode] = useState("");
  const [starting, setStarting] = useState(false);
  /** The passed-over file being made private, whose button reads as working. */
  const [asked, setAsked] = useState<string | null>(null);
  const nameId = useId();
  const mintId = useRef<string | undefined>(undefined);

  const refresh = useCallback(() => {
    void window.infinitary.settings
      .getClaudeTokens()
      .then(setView)
      // A home without the channels answers nothing: the section stays hidden.
      .catch(() => undefined);
  }, []);
  useEffect(refresh, [refresh]);

  const track = useCallback((next: ClaudeTokenMint | undefined) => {
    setMint(next);
    mintId.current =
      next && (next.state === "starting" || next.state === "waiting") ? next.id : undefined;
    if (next?.state === "failed") setProblem(next.problem ?? "other");
  }, []);

  // While a guided add runs, ask for its state once a second.
  const waitingOn =
    mint && (mint.state === "starting" || mint.state === "waiting") ? mint.id : null;
  useEffect(() => {
    if (!waitingOn) return;
    const timer = setInterval(() => {
      void window.infinitary.settings
        .mintClaudeToken({ kind: "poll", id: waitingOn })
        .then((answer) => {
          setView(answer.view);
          track(answer.mint);
        })
        .catch(() => undefined);
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [waitingOn, track]);

  // Leaving the section stops a sign-in still running.
  useEffect(
    () => () => {
      const id = mintId.current;
      if (id)
        void window.infinitary.settings
          .mintClaudeToken({ kind: "cancel", id })
          .catch(() => undefined);
    },
    [],
  );

  // A sign-in card's Use a setup token lands here with this Mac's account name, and starts the add.
  const pendingMint = useShellStore((s) => s.pendingMintToken);
  const [autoStart, setAutoStart] = useState<string | null>(null);
  const startRef = useRef<((over: boolean) => void) | undefined>(undefined);
  useEffect(() => {
    if (!pendingMint || pendingMint.computer !== undefined || view === undefined) return;
    useShellStore.getState().clearPendingMintToken();
    setAdding(true);
    setAccount(pendingMint.name);
    setAutoStart(pendingMint.name);
    document.querySelector(SECTION)?.scrollIntoView?.({ block: "center" });
  }, [pendingMint, view]);
  useEffect(() => {
    if (autoStart === null || account !== autoStart) return;
    setAutoStart(null);
    startRef.current?.(false);
  }, [autoStart, account]);

  if (view === undefined) return null;

  const makePrivate = (name: string) => {
    setAsked(name);
    void window.infinitary.settings
      .changeClaudeTokens({ kind: "fix", name })
      .then((answer) => {
        setView(answer.view);
        setRefusal(answer.refused);
      })
      .finally(() => setAsked(null));
  };

  const start = (over: boolean) => {
    setProblem(undefined);
    setStarting(true);
    void window.infinitary.settings
      .mintClaudeToken({ kind: "start", account: account.trim(), replace: over })
      .then((answer) => {
        setView(answer.view);
        track(answer.mint);
        if (!answer.mint) setProblem("other");
        else if (answer.mint.problem === "exists") setReplace(true);
      })
      .finally(() => setStarting(false));
  };

  startRef.current = start;

  const close = () => {
    setAdding(false);
    setMint(undefined);
    setProblem(undefined);
    setReplace(false);
    setAccount("");
    setCode("");
    requestAnimationFrame(() => {
      const target = document.querySelector<HTMLElement>(`${SECTION} [data-claude-token-add]`);
      if (target) focusWithRing(target);
    });
  };

  const running = mint?.state === "starting" || mint?.state === "waiting";
  const warnings = routeWarnings(view);

  return (
    <SettingRow
      id="claude-token-folder"
      title={m.settingsClaudeTokensTitle()}
      description={m.settingsClaudeTokensDescription()}
      error={refusal ? m.settingsClaudeTokensRefused() : null}
      control={null}
      detail={
        <div className="fm-claude-tokens" data-claude-token-folder="">
          <div className="fm-claude-tokens-path" data-claude-token-path="">
            {m.settingsClaudeTokensFolder({ path: view.folder })}
          </div>
          {view.folderSource === "run-settings" ? (
            <p className="fm-claude-tokens-note">{m.settingsClaudeTokensFolderRunSettings()}</p>
          ) : null}
          {!view.exists ? (
            <p className="fm-claude-tokens-note">{m.settingsClaudeTokensFolderMissing()}</p>
          ) : null}
          {warnings.map((line) => (
            <p
              key={line}
              className="fm-claude-tokens-warn"
              role="status"
              data-claude-token-warning=""
            >
              {line}
            </p>
          ))}
          {view.tokens.length === 0 ? (
            view.exists ? (
              <p className="fm-claude-tokens-note">{m.settingsClaudeTokensNone()}</p>
            ) : null
          ) : (
            <ul className="fm-claude-tokens-list">
              {view.tokens.map((token) => (
                <li
                  key={token.account}
                  className="fm-claude-tokens-item"
                  data-claude-token={token.account}
                >
                  <span className="fm-claude-tokens-account">{token.name ?? token.account}</span>
                  <span className="fm-claude-tokens-login" data-claude-token-login="">
                    {token.login
                      ? m.accountsTokenLogin({ login: token.login })
                      : m.accountsTokenLoginUnread()}
                    {token.viaTurn ? `${FACT_GAP}${m.accountsTokenLoginTurn()}` : ""}
                  </span>
                  {token.paused ? <Badge tone="warn">{m.accountsTokenPaused()}</Badge> : null}
                  {token.unused ? <Badge tone="warn">{m.accountsTokenUnused()}</Badge> : null}
                  {token.warning ? (
                    <Badge tone="warn">
                      {m.accountsTokenLoginWarning({ login: token.login ?? "" })}
                    </Badge>
                  ) : null}
                  {token.digest ? (
                    <span className="fm-claude-tokens-digest">
                      {m.settingsClaudeTokensDigest({ digest: token.digest })}
                    </span>
                  ) : null}
                  {token.health === "unusable" ? (
                    <Badge tone="danger">{m.settingsClaudeTokensUnusable()}</Badge>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
          {view.passedOver.length > 0 ? (
            <div data-claude-token-passed="">
              <p className="fm-claude-tokens-note">{m.settingsClaudeTokensPassedTitle()}</p>
              <ul className="fm-claude-tokens-list">
                {view.passedOver.map((file) => (
                  <li key={file.name} className="fm-claude-tokens-item">
                    <span className="fm-claude-tokens-account">
                      {PASS_WORDS[file.reason](file.name)}
                    </span>
                    {file.fixable ? (
                      <Button
                        variant="secondary"
                        size="sm"
                        aria-label={m.settingsClaudeTokensMakePrivateFor({ name: file.name })}
                        pending={asked === file.name}
                        onClick={() => makePrivate(file.name)}
                      >
                        {m.settingsClaudeTokensMakePrivate()}
                      </Button>
                    ) : null}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          {!adding ? (
            <div className="fm-claude-tokens-acts">
              <Button
                variant="secondary"
                size="sm"
                data-claude-token-add=""
                disabled={!view.canAdd}
                onClick={() => setAdding(true)}
              >
                {m.settingsClaudeTokensAdd()}
              </Button>
              {!view.canAdd ? (
                <span className="fm-claude-tokens-note">
                  {m.settingsClaudeTokensAddUnavailable()}
                </span>
              ) : null}
            </div>
          ) : (
            <div className="fm-claude-tokens-add" data-claude-token-mint="">
              {!running && mint?.state !== "done" ? (
                <>
                  <label htmlFor={nameId}>{m.settingsClaudeTokensAccountName()}</label>
                  <Input
                    id={nameId}
                    value={account}
                    spellCheck={false}
                    autoFocus
                    onChange={(event) => {
                      setAccount(event.target.value);
                      setReplace(false);
                    }}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" && account.trim() !== "") start(false);
                    }}
                  />
                </>
              ) : null}
              {running ? (
                <>
                  <p className="fm-claude-tokens-note" role="status">
                    {mint?.url ? m.settingsClaudeTokensWaiting() : m.settingsClaudeTokensStarting()}
                  </p>
                  {mint?.url ? (
                    <>
                      <div className="fm-claude-tokens-url" data-claude-token-url="">
                        {mint.url}
                      </div>
                      <div className="fm-claude-tokens-acts">
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => void window.infinitary.app.openExternal(mint.url ?? "")}
                        >
                          {m.settingsClaudeTokensOpenPage()}
                        </Button>
                      </div>
                      <label htmlFor={`${nameId}-code`}>{m.settingsClaudeTokensCodeLabel()}</label>
                      <div className="fm-claude-tokens-acts">
                        <Input
                          id={`${nameId}-code`}
                          value={code}
                          spellCheck={false}
                          autoComplete="off"
                          onChange={(event) => setCode(event.target.value)}
                        />
                        <Button
                          variant="secondary"
                          size="sm"
                          disabled={code.trim() === ""}
                          onClick={() => {
                            void window.infinitary.settings
                              .mintClaudeToken({ kind: "code", id: mint.id, code })
                              .then((answer) => track(answer.mint));
                            setCode("");
                          }}
                        >
                          {m.settingsClaudeTokensSendCode()}
                        </Button>
                      </div>
                    </>
                  ) : null}
                </>
              ) : null}
              {mint?.state === "done" ? (
                <p className="fm-claude-tokens-note" role="status">
                  {m.settingsClaudeTokensAdded({
                    account: mint.account,
                    digest: mint.digest ?? "",
                  })}
                </p>
              ) : null}
              {problem ? (
                <p className="fm-claude-tokens-warn" role="alert">
                  {MINT_PROBLEM_WORDS[problem]()}
                </p>
              ) : null}
              <div className="fm-claude-tokens-acts">
                {!running && mint?.state !== "done" ? (
                  <>
                    <Button
                      variant="primary"
                      size="sm"
                      disabled={account.trim() === ""}
                      pending={starting}
                      onClick={() => start(replace)}
                    >
                      {replace ? m.settingsClaudeTokensReplace() : m.settingsClaudeTokensStart()}
                    </Button>
                    <Button variant="ghost" size="sm" onClick={close}>
                      {m.settingsClaudeTokensCancel()}
                    </Button>
                  </>
                ) : null}
                {running && mint ? (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() =>
                      void window.infinitary.settings
                        .mintClaudeToken({ kind: "cancel", id: mint.id })
                        .then((answer) => {
                          setView(answer.view);
                          track(answer.mint);
                        })
                    }
                  >
                    {m.settingsClaudeTokensCancel()}
                  </Button>
                ) : null}
                {mint?.state === "done" ? (
                  <Button variant="secondary" size="sm" onClick={close}>
                    {m.settingsClaudeTokensClose()}
                  </Button>
                ) : null}
              </div>
            </div>
          )}
        </div>
      }
    />
  );
}
