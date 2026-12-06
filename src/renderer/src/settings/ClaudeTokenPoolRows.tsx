import type { ClaudeTokenPoolChange, ClaudeTokenPoolView } from "@shared/claudeTokenPool";
import * as m from "@shared/i18n/messages.generated";
import { useEffect, useRef, useState } from "react";
import {
  Button,
  IconButton,
  Input,
  RowMenu,
  SecretField,
  type SecretFieldHandle,
  Switch,
} from "../design";
import { focusWithRing } from "../design/focus";
import { clockOf } from "./accountRows";

type Token = ClaudeTokenPoolView["tokens"][number];

/** What the box does with one request: the answer's problem words, or null once it went through. */
export type PoolSend = (change: ClaudeTokenPoolChange) => Promise<string | null>;

type Edit = "rename" | "replace" | "remove";

/**
 * The tokens in the order a turn tries them. Each row moves by its arrows or
 * by a drag, and holds Paused, Rename, Replace token and Remove. A row names
 * a pasted token only by its fingerprint, and a token file by its path.
 */
export function ClaudeTokenPoolRows({
  view,
  send,
  announce,
}: {
  view: ClaudeTokenPoolView;
  send: PoolSend;
  announce: (words: string) => void;
}) {
  const [dragging, setDragging] = useState<string | null>(null);
  const [over, setOver] = useState<{ account: string; after: boolean } | null>(null);
  const move = (account: string, to: number) => {
    const name = account;
    void send({ op: "move", account, to }).then(() =>
      announce(m.settingsClaudePoolMoved({ name, place: String(to + 1) })),
    );
  };
  const drop = (target: string, after: boolean) => {
    const from = view.tokens.findIndex((token) => token.account === dragging);
    const at = view.tokens.findIndex((token) => token.account === target);
    setDragging(null);
    setOver(null);
    if (from < 0 || at < 0 || !dragging || dragging === target) return;
    // The dragged row leaves its place first, so a place after it counts one less.
    const place = at + (after ? 1 : 0) - (from < at ? 1 : 0);
    if (place !== from) move(dragging, place);
  };
  if (view.tokens.length === 0) return null;
  return (
    <ol className="fm-pool-rows" data-pool-rows="">
      {view.tokens.map((token, index) => (
        <ClaudeTokenPoolRow
          key={token.account}
          token={token}
          index={index}
          lastIndex={view.tokens.length - 1}
          next={!view.overridden && view.next?.account === token.account}
          left={view.left[token.account]}
          send={send}
          onMove={(to) => move(token.account, to)}
          dragging={dragging === token.account}
          drop={over?.account === token.account ? (over.after ? "after" : "before") : null}
          onDragStart={() => setDragging(token.account)}
          onDragEnd={() => {
            setDragging(null);
            setOver(null);
          }}
          onDragOver={(after) => dragging && setOver({ account: token.account, after })}
          onDrop={(after) => drop(token.account, after)}
        />
      ))}
    </ol>
  );
}

function ClaudeTokenPoolRow({
  token,
  index,
  lastIndex,
  next,
  left,
  send,
  onMove,
  dragging,
  drop,
  onDragStart,
  onDragEnd,
  onDragOver,
  onDrop,
}: {
  token: Token;
  index: number;
  lastIndex: number;
  next: boolean;
  left: number | undefined;
  send: PoolSend;
  onMove: (to: number) => void;
  dragging: boolean;
  drop: "before" | "after" | null;
  onDragStart: () => void;
  onDragEnd: () => void;
  onDragOver: (after: boolean) => void;
  onDrop: (after: boolean) => void;
}) {
  const [edit, setEdit] = useState<Edit | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const row = useRef<HTMLLIElement>(null);
  const name = token.account;
  // A move to an end disables the arrow that was pressed, which would drop focus to the page.
  const refocus = useRef<{ to: number; arrow: string } | null>(null);
  useEffect(() => {
    const wanted = refocus.current;
    if (!wanted || wanted.to !== index) return;
    refocus.current = null;
    const arrow = row.current?.querySelector<HTMLElement>(wanted.arrow);
    if (arrow) focusWithRing(arrow);
  }, [index]);
  const arrowTo = (to: number) => {
    if (to === 0) refocus.current = { to, arrow: "[data-pool-down]" };
    else if (to === lastIndex) refocus.current = { to, arrow: "[data-pool-up]" };
    onMove(to);
  };
  const close = () => {
    setEdit(null);
    setProblem(null);
    const menu = row.current?.querySelector<HTMLElement>("[data-pool-menu] button");
    if (menu) focusWithRing(menu);
  };
  const run = async (change: ClaudeTokenPoolChange, then?: () => void) => {
    setBusy(true);
    const refused = await send(change);
    setBusy(false);
    setProblem(refused);
    if (refused === null) then?.();
  };
  // A paused row is told by its switch, so the line beside it names only a hold or the share left.
  const state =
    token.heldUntil !== undefined
      ? m.settingsClaudePoolTokenHeld({ time: clockOf(token.heldUntil) })
      : left !== undefined
        ? m.settingsClaudePoolTokenLeft({ percent: String(left) })
        : null;
  return (
    <li
      ref={row}
      className="fm-pool-row"
      data-pool-row={name}
      data-next={next ? "" : undefined}
      data-dragging={dragging}
      data-drop-before={drop === "before"}
      data-drop-after={drop === "after"}
      draggable={edit === null}
      onDragStart={(event) => {
        event.dataTransfer.effectAllowed = "move";
        event.dataTransfer.setData("text/plain", name);
        onDragStart();
      }}
      onDragEnd={onDragEnd}
      onDragOver={(event) => {
        event.preventDefault();
        const box = event.currentTarget.getBoundingClientRect();
        onDragOver(event.clientY > box.top + box.height / 2);
      }}
      onDrop={(event) => {
        event.preventDefault();
        const box = event.currentTarget.getBoundingClientRect();
        onDrop(event.clientY > box.top + box.height / 2);
      }}
    >
      <span
        className="fm-pool-handle"
        aria-hidden="true"
        title={m.settingsClaudePoolTokenDrag({ name })}
      >
        ⠿
      </span>
      <span className="fm-pool-place">{index + 1}</span>
      <div className="fm-pool-who">
        <span className="fm-pool-name">{name}</span>
        <span className="fm-pool-print" data-pool-print="">
          {token.kept === "file"
            ? m.settingsClaudePoolTokenFile({ file: token.file ?? "" })
            : token.fingerprint
              ? m.settingsClaudePoolTokenPrint({ fingerprint: token.fingerprint })
              : m.settingsClaudePoolTokenKept()}
        </span>
      </div>
      {next ? <span className="fm-pool-state">{m.settingsClaudePoolTokenNext()}</span> : null}
      {state ? <span className="fm-pool-state">{state}</span> : null}
      <IconButton
        label={m.settingsClaudePoolTokenMoveUp({ name })}
        size={28}
        disabled={index === 0}
        data-pool-up=""
        onClick={() => arrowTo(index - 1)}
      >
        ↑
      </IconButton>
      <IconButton
        label={m.settingsClaudePoolTokenMoveDown({ name })}
        size={28}
        disabled={index === lastIndex}
        data-pool-down=""
        onClick={() => arrowTo(index + 1)}
      >
        ↓
      </IconButton>
      <Switch
        aria-label={m.settingsClaudePoolTokenPauseLabel({ name })}
        label={m.settingsClaudePoolTokenPaused()}
        labelPosition="before"
        checked={token.paused}
        onChange={(paused) => void run({ op: "pause", account: name, paused })}
      />
      <span data-pool-menu="">
        <RowMenu
          label={m.settingsClaudePoolTokenMenu({ name })}
          items={[
            {
              id: "rename",
              label: m.settingsClaudePoolTokenRename(),
              onSelect: () => setEdit("rename"),
            },
            {
              id: "replace",
              label: m.settingsClaudePoolTokenReplace(),
              onSelect: () => setEdit("replace"),
            },
            {
              id: "remove",
              label: m.settingsClaudePoolTokenRemove(),
              tone: "danger",
              onSelect: () => setEdit("remove"),
            },
          ]}
        />
      </span>
      {edit === "rename" ? (
        <RenameForm
          name={name}
          busy={busy}
          problem={problem}
          onCancel={close}
          onSave={(next) => run({ op: "rename", account: name, name: next }, close)}
        />
      ) : null}
      {edit === "replace" ? (
        <ReplaceForm
          name={name}
          busy={busy}
          problem={problem}
          onCancel={close}
          onSave={(value) => run({ op: "replace", account: name, value }, close)}
        />
      ) : null}
      {edit === "remove" ? (
        <div className="fm-pool-form" data-pool-remove="">
          <span className="fm-pool-hint">{m.settingsClaudePoolRemoveWarning({ name })}</span>
          {problem ? (
            <span className="fm-pool-error" role="alert">
              {problem}
            </span>
          ) : null}
          <div className="fm-pool-acts">
            <Button
              variant="secondary"
              size="sm"
              data-pool-remove-confirm=""
              pending={busy}
              onClick={() => void run({ op: "remove", account: name })}
            >
              {m.settingsClaudePoolRemoveConfirm()}
            </Button>
            <Button variant="ghost" size="sm" onClick={close}>
              {m.settingsClaudePoolKeep()}
            </Button>
          </div>
        </div>
      ) : null}
    </li>
  );
}

function RenameForm({
  name,
  busy,
  problem,
  onCancel,
  onSave,
}: {
  name: string;
  busy: boolean;
  problem: string | null;
  onCancel: () => void;
  onSave: (name: string) => void;
}) {
  const [next, setNext] = useState(name);
  return (
    <form
      className="fm-pool-form"
      data-pool-rename=""
      onSubmit={(event) => {
        event.preventDefault();
        onSave(next);
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.stopPropagation();
          onCancel();
        }
      }}
    >
      <div className="fm-pool-label">
        <span>{m.settingsClaudePoolRenameLabel({ name })}</span>
        <Input
          aria-label={m.settingsClaudePoolRenameLabel({ name })}
          value={next}
          onChange={(event) => setNext(event.target.value)}
          autoFocus
        />
      </div>
      {problem ? (
        <span className="fm-pool-error" role="alert">
          {problem}
        </span>
      ) : null}
      <div className="fm-pool-acts">
        <Button type="submit" variant="secondary" size="sm" pending={busy}>
          {m.settingsClaudePoolRenameSave()}
        </Button>
        <Button variant="ghost" size="sm" onClick={onCancel}>
          {m.settingsClaudePoolCancel()}
        </Button>
      </div>
    </form>
  );
}

function ReplaceForm({
  name,
  busy,
  problem,
  onCancel,
  onSave,
}: {
  name: string;
  busy: boolean;
  problem: string | null;
  onCancel: () => void;
  onSave: (value: string) => void;
}) {
  const field = useRef<SecretFieldHandle>(null);
  return (
    <form
      className="fm-pool-form"
      data-pool-replace=""
      onSubmit={(event) => {
        event.preventDefault();
        const value = field.current?.value ?? "";
        if (field.current) field.current.value = "";
        onSave(value);
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.stopPropagation();
          onCancel();
        }
      }}
    >
      <div className="fm-pool-label">
        <span>{m.settingsClaudePoolReplaceLabel({ name })}</span>
        <SecretField
          aria-label={m.settingsClaudePoolReplaceLabel({ name })}
          handle={field}
          autoFocus
        />
      </div>
      <span className="fm-pool-hint">{m.settingsClaudePoolAddTokenHint()}</span>
      {problem ? (
        <span className="fm-pool-error" role="alert">
          {problem}
        </span>
      ) : null}
      <div className="fm-pool-acts">
        <Button type="submit" variant="secondary" size="sm" pending={busy}>
          {m.settingsClaudePoolReplaceSave()}
        </Button>
        <Button variant="ghost" size="sm" onClick={onCancel}>
          {m.settingsClaudePoolCancel()}
        </Button>
      </div>
    </form>
  );
}
