import type { ClaudeTokenPoolChange, ClaudeTokenPoolView } from "@shared/claudeTokenPool";
import { POOL_RESERVE_MAX, POOL_RESERVE_STEP } from "@shared/claudeTokenPool";
import * as m from "@shared/i18n/messages.generated";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { Button, IconButton, Input, SecretField, type SecretFieldHandle, Switch } from "../design";
import { focusWithRing } from "../design/focus";
import { ClaudeTokenPoolRows, type PoolSend } from "./ClaudeTokenPoolRows";
import { POOL_PROBLEM_WORDS, poolNextReason, poolSummary } from "./claudeTokenPoolWords";
import "./claudeTokenPool.css";

/** How often the box reads the pool again, for a hold that ended and a reading that moved. */
const REFRESH_MS = 30_000;

/**
 * The Claude token pool box in Settings → Intelligence → Subscriptions
 * (docs/claude-client.md, "The pool as a setting"): the token the next turn
 * runs on and why, the usage rule and its reserve, where the allowance is read
 * from, the tokens in their order and Add token. A home without the pool's
 * requests answers nothing and the box stays hidden.
 */
export function useClaudeTokenPool(): {
  view: ClaudeTokenPoolView | undefined;
  setView: (view: ClaudeTokenPoolView) => void;
} {
  const [view, setView] = useState<ClaudeTokenPoolView | undefined>();
  const refresh = useCallback(() => {
    void window.infinitary.settings
      .getClaudeTokenPool()
      .then(setView)
      .catch(() => undefined);
  }, []);
  useEffect(() => {
    refresh();
    const timer = setInterval(refresh, REFRESH_MS);
    return () => clearInterval(timer);
  }, [refresh]);
  return { view, setView };
}

export function ClaudeTokenPoolBox({
  pool,
  onClose,
}: {
  pool: ReturnType<typeof useClaudeTokenPool>;
  onClose?: () => void;
}) {
  const { view, setView } = pool;
  const [problem, setProblem] = useState<string | null>(null);
  const [said, setSaid] = useState("");
  const [changes, setChanges] = useState(0);
  const send: PoolSend = useCallback(
    async (change) => {
      try {
        const answer = await window.infinitary.settings.changeClaudeTokenPool(change);
        if (answer.saved) {
          setView(answer.view);
          setProblem(null);
          setChanges((count) => count + 1);
          return null;
        }
        return POOL_PROBLEM_WORDS[answer.problem]();
      } catch {
        return m.settingsClaudePoolProblemFailed();
      }
    },
    [setView],
  );
  const section = useRef<HTMLElement>(null);
  const drawn = view !== undefined;
  const opened = onClose !== undefined;
  // The box opens by a press on the row's menu or the entry, so focus goes into it. Focus alone
  // would scroll the box into view and carry the Claude row under the window header, so it
  // keeps the page where it is and brings the row, the box's anchor, into view instead.
  useEffect(() => {
    const box = section.current;
    if (!drawn || !opened || !box) return;
    focusWithRing(box, { preventScroll: true });
    (box.previousElementSibling ?? box).scrollIntoView?.({ block: "nearest" });
  }, [drawn, opened]);
  if (view === undefined) return null;
  const save = (patch: Partial<Extract<ClaudeTokenPoolChange, { op: "save" }>>) =>
    send({
      op: "save",
      rule: view.rule,
      reservePercent: view.reservePercent,
      source: view.source,
      ...(view.allowance ? { allowance: view.allowance } : {}),
      allowPlainHttp: view.allowPlainHttp,
      ...patch,
    }).then((refused) => {
      setProblem(refused);
      return refused;
    });
  return (
    <section
      ref={section}
      tabIndex={-1}
      className="fm-pool"
      data-claude-token-pool=""
      aria-labelledby="fm-pool-title"
    >
      <div className="fm-pool-box">
        <div className="fm-pool-head">
          <div>
            <div className="fm-pool-title" id="fm-pool-title">
              {m.settingsClaudePoolTitle()}
            </div>
            <div className="fm-pool-sub" data-pool-summary="">
              {poolSummary(view)}
            </div>
          </div>
          {onClose ? (
            <Button variant="secondary" size="sm" data-pool-close="" onClick={onClose}>
              {m.settingsClaudePoolClose()}
            </Button>
          ) : null}
        </div>
        <div className="fm-pool-next" data-pool-next="">
          <span className="fm-pool-label">{m.settingsClaudePoolNextLabel()}</span>
          {view.next && !view.overridden ? (
            <span className="fm-pool-next-name">{view.next.account}</span>
          ) : null}
          <span className="fm-pool-next-why" data-pool-why="">
            {poolNextReason(view)}
          </span>
        </div>
        <RuleChoice view={view} save={save} />
        <SourceChoice view={view} save={save} />
        {problem ? (
          <span className="fm-pool-error" role="alert" data-pool-error="">
            {problem}
          </span>
        ) : null}
      </div>
      <div className="fm-pool-box">
        <span className="fm-pool-label">{m.settingsClaudePoolTokensLabel()}</span>
        <ClaudeTokenPoolRows view={view} send={send} announce={setSaid} changes={changes} />
        <AddToken send={send} />
        <span className="fm-pool-live" role="status" aria-live="polite">
          {said}
        </span>
      </div>
    </section>
  );
}

function RuleChoice({
  view,
  save,
}: {
  view: ClaudeTokenPoolView;
  save: (patch: { rule?: "order" | "most-left"; reservePercent?: number }) => Promise<unknown>;
}) {
  const group = useId();
  const choices = [
    {
      rule: "order",
      label: m.settingsClaudePoolRuleOrder(),
      hint: m.settingsClaudePoolRuleOrderHint(),
    },
    {
      rule: "most-left",
      label: m.settingsClaudePoolRuleMostLeft(),
      hint: m.settingsClaudePoolRuleMostLeftHint(),
    },
  ] as const;
  return (
    <fieldset className="fm-pool-group" data-pool-rule="">
      <legend>{m.settingsClaudePoolRuleLabel()}</legend>
      {choices.map((choice) => (
        <label key={choice.rule} className="fm-pool-choice">
          <input
            type="radio"
            name={group}
            checked={view.rule === choice.rule}
            onChange={() => void save({ rule: choice.rule })}
          />
          <span>
            {choice.label}
            <small>{choice.hint}</small>
          </span>
        </label>
      ))}
      {view.rule === "order" ? (
        <div className="fm-pool-reserve" data-pool-reserve="">
          <span className="fm-pool-label">
            {m.settingsClaudePoolReserveValue({ percent: String(view.reservePercent) })}
          </span>
          <IconButton
            label={m.settingsClaudePoolReserveLess()}
            size={28}
            disabled={view.reservePercent <= 0}
            data-pool-reserve-less=""
            onClick={() =>
              void save({ reservePercent: Math.max(0, view.reservePercent - POOL_RESERVE_STEP) })
            }
          >
            −
          </IconButton>
          <IconButton
            label={m.settingsClaudePoolReserveMore()}
            size={28}
            disabled={view.reservePercent >= POOL_RESERVE_MAX}
            data-pool-reserve-more=""
            onClick={() =>
              void save({
                reservePercent: Math.min(POOL_RESERVE_MAX, view.reservePercent + POOL_RESERVE_STEP),
              })
            }
          >
            +
          </IconButton>
          {view.source === "none" ? (
            <span className="fm-pool-hint">{m.settingsClaudePoolReserveNeedsSource()}</span>
          ) : null}
        </div>
      ) : null}
    </fieldset>
  );
}

function SourceChoice({
  view,
  save,
}: {
  view: ClaudeTokenPoolView;
  save: (patch: {
    source?: "none" | "url" | "file";
    allowance?: string;
    allowPlainHttp?: boolean;
  }) => Promise<string | null | unknown>;
}) {
  const [source, setSource] = useState(view.source);
  const [place, setPlace] = useState(view.allowance ?? "");
  const [plain, setPlain] = useState(view.allowPlainHttp);
  const id = useId();
  useEffect(() => {
    setSource(view.source);
    setPlace(view.allowance ?? "");
    setPlain(view.allowPlainHttp);
  }, [view.source, view.allowance, view.allowPlainHttp]);
  const dirty =
    source !== view.source ||
    (source !== "none" &&
      (place !== (view.allowance ?? "") || (source === "url" && plain !== view.allowPlainHttp)));
  return (
    <form
      className="fm-pool-group"
      data-pool-source=""
      onSubmit={(event) => {
        event.preventDefault();
        void save({
          source,
          ...(source === "none" ? {} : { allowance: place.trim() }),
          allowPlainHttp: source === "url" && plain,
        });
      }}
    >
      <label className="fm-pool-label" htmlFor={id}>
        {m.settingsClaudePoolSourceLabel()}
      </label>
      <div className="fm-pool-source">
        <select
          id={id}
          value={source}
          onChange={(event) => setSource(event.target.value as typeof source)}
        >
          <option value="none">{m.settingsClaudePoolSourceNone()}</option>
          <option value="url">{m.settingsClaudePoolSourceUrl()}</option>
          <option value="file">{m.settingsClaudePoolSourceFile()}</option>
        </select>
        {source === "none" ? null : (
          <div className="fm-pool-grow">
            <Input
              mono
              value={place}
              onChange={(event) => setPlace(event.target.value)}
              aria-label={
                source === "url"
                  ? m.settingsClaudePoolSourceUrl()
                  : m.settingsClaudePoolSourceFile()
              }
              placeholder={
                source === "url"
                  ? m.settingsClaudePoolSourceUrlPlaceholder()
                  : m.settingsClaudePoolSourceFilePlaceholder()
              }
            />
          </div>
        )}
        {dirty ? (
          <Button type="submit" variant="secondary" size="sm">
            {m.settingsClaudePoolSourceSave()}
          </Button>
        ) : null}
      </div>
      {source === "url" ? (
        <Switch
          label={m.settingsClaudePoolSourcePlainHttp()}
          labelPosition="after"
          checked={plain}
          onChange={setPlain}
        />
      ) : null}
      {source === "none" ? (
        <span className="fm-pool-hint">{m.settingsClaudePoolSourceNoneHint()}</span>
      ) : null}
    </form>
  );
}

function AddToken({ send }: { send: PoolSend }) {
  const [open, setOpen] = useState(false);
  const [byFile, setByFile] = useState(false);
  const [name, setName] = useState("");
  const [file, setFile] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const field = useRef<SecretFieldHandle>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const close = () => {
    setOpen(false);
    setByFile(false);
    setName("");
    setFile("");
    setProblem(null);
    queueMicrotask(() => opener.current?.focus());
  };
  if (!open)
    return (
      <div>
        <Button
          ref={opener}
          variant="secondary"
          size="sm"
          data-pool-add=""
          onClick={() => setOpen(true)}
        >
          {m.settingsClaudePoolAdd()}
        </Button>
      </div>
    );
  return (
    <form
      className="fm-pool-form"
      data-pool-add-form=""
      onSubmit={(event) => {
        event.preventDefault();
        const value = field.current?.value ?? "";
        if (field.current) field.current.value = "";
        setBusy(true);
        void send({
          op: "add",
          account: name,
          ...(byFile ? { file: file.trim() } : { value }),
        }).then((refused) => {
          setBusy(false);
          setProblem(refused);
          if (refused === null) close();
        });
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.stopPropagation();
          close();
        }
      }}
    >
      <div className="fm-pool-label">
        <span>{m.settingsClaudePoolAddNameLabel()}</span>
        <Input
          aria-label={m.settingsClaudePoolAddNameLabel()}
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder={m.settingsClaudePoolAddNamePlaceholder()}
          autoFocus
        />
      </div>
      {byFile ? (
        <div className="fm-pool-label">
          <span>{m.settingsClaudePoolAddFileLabel()}</span>
          <Input
            aria-label={m.settingsClaudePoolAddFileLabel()}
            mono
            value={file}
            onChange={(event) => setFile(event.target.value)}
            placeholder={m.settingsClaudePoolAddFilePlaceholder()}
          />
        </div>
      ) : (
        <>
          <div className="fm-pool-label">
            <span>{m.settingsClaudePoolAddTokenLabel()}</span>
            <SecretField aria-label={m.settingsClaudePoolAddTokenLabel()} handle={field} />
          </div>
          <span className="fm-pool-hint">{m.settingsClaudePoolAddTokenHint()}</span>
        </>
      )}
      {problem ? (
        <span className="fm-pool-error" role="alert" data-pool-add-error="">
          {problem}
        </span>
      ) : null}
      <div className="fm-pool-acts">
        <Button type="submit" variant="secondary" size="sm" pending={busy}>
          {m.settingsClaudePoolAddSubmit()}
        </Button>
        <Button variant="ghost" size="sm" onClick={() => setByFile((was) => !was)}>
          {byFile ? m.settingsClaudePoolAddPasteLink() : m.settingsClaudePoolAddFileLink()}
        </Button>
        <Button variant="ghost" size="sm" onClick={close}>
          {m.settingsClaudePoolCancel()}
        </Button>
      </div>
    </form>
  );
}
