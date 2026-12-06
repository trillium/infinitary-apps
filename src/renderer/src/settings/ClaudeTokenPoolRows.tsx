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
  changes,
}: {
  view: ClaudeTokenPoolView;
  send: PoolSend;
  announce: (words: string) => void;
  /** Counts the changes that went through, which answer a refusal; a reload of the same view does not. */
  changes: number;
}) {
  const list = useRef<HTMLOListElement>(null);
  // A row that renames or is removed unmounts, so the menu to take focus is named before the
  // request goes and found once the new view is drawn; "" means the Add token button.
  const menuToFocus = useRef<string | null>(null);
  useEffect(() => {
    const account = menuToFocus.current;
    if (account === null) return;
    menuToFocus.current = null;
    if (account !== "" && !view.tokens.some((token) => token.account === account)) return;
    const rows = Array.from(list.current?.querySelectorAll<HTMLElement>("[data-pool-row]") ?? []);
    const menu = rows
      .find((row) => row.dataset.poolRow === account)
      ?.querySelector<HTMLElement>("[data-pool-menu] button");
    const target = account === "" ? document.querySelector<HTMLElement>("[data-pool-add]") : menu;
    if (target) focusWithRing(target);
  }, [view.tokens]);
  // A refused move or pause is drawn under the list; the live line alone is hidden from sight.
  const [refused, setRefused] = useState<{ changes: number; words: string } | null>(null);
  const refusal = refused?.changes === changes ? refused.words : null;
  const setRefusal = (words: string | null) =>
    setRefused(words === null ? null : { changes, words });
  const [dragging, setDragging] = useState<string | null>(null);
  const [over, setOver] = useState<{ account: string; after: boolean } | null>(null);
  /** Says where the token went, or why it did not, and returns the refusal for the row to act on. */
  const move = async (account: string, to: number): Promise<string | null> => {
    const refused = await send({ op: "move", account, to });
    setRefusal(refused);
    announce(refused ?? m.settingsClaudePoolMoved({ name: account, place: String(to + 1) }));
    return refused;
  };
  const drop = (target: string, after: boolean) => {
    const from = view.tokens.findIndex((token) => token.account === dragging);
    const at = view.tokens.findIndex((token) => token.account === target);
    setDragging(null);
    setOver(null);
    if (from < 0 || at < 0 || !dragging || dragging === target) return;
    // The dragged row leaves its place first, so a place after it counts one less.
    const place = at + (after ? 1 : 0) - (from < at ? 1 : 0);
    if (place !== from) void move(dragging, place);
  };
  if (view.tokens.length === 0) return null;
  return (
    <>
      <ol ref={list} className="fm-pool-rows" data-pool-rows="">
        {view.tokens.map((token, index) => (
          <ClaudeTokenPoolRow
            key={token.account}
            token={token}
            index={index}
            lastIndex={view.tokens.length - 1}
            neighbour={view.tokens[index + 1]?.account ?? view.tokens[index - 1]?.account ?? ""}
            onFocusMenu={(account) => {
              menuToFocus.current = account;
            }}
            next={!view.overridden && view.next?.account === token.account}
            left={view.left[token.account]}
            send={send}
            onRefuse={setRefusal}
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
      {refusal ? (
        <span className="fm-pool-error" role="alert" data-pool-refusal="">
          {refusal}
        </span>
      ) : null}
    </>
  );
}

function ClaudeTokenPoolRow({
  token,
  index,
  lastIndex,
  neighbour,
  onFocusMenu,
  next,
  left,
  send,
  onRefuse,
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
  neighbour: string;
  onFocusMenu: (account: string | null) => void;
  next: boolean;
  left: number | undefined;
  send: PoolSend;
  onRefuse: (words: string | null) => void;
  onMove: (to: number) => Promise<string | null>;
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
  // After a move focus returns to the arrow that can press on: the pressed one mid-list, the other
  // at an end, where the move disables the pressed one.
  const refocus = useRef<{ to: number; arrow: string } | null>(null);
  useEffect(() => {
    const wanted = refocus.current;
    if (!wanted || wanted.to !== index) return;
    refocus.current = null;
    const arrow = row.current?.querySelector<HTMLElement>(wanted.arrow);
    if (arrow) focusWithRing(arrow);
  }, [index]);
  const arrowTo = (to: number) => {
    const arrow =
      to === 0
        ? "[data-pool-down]"
        : to === lastIndex
          ? "[data-pool-up]"
          : to < index
            ? "[data-pool-up]"
            : "[data-pool-down]";
    refocus.current = { to, arrow };
    void onMove(to).then((refused) => {
      if (refused !== null) refocus.current = null;
    });
  };
  const open = (next: Edit) => {
    setProblem(null);
    setEdit(next);
  };
  const close = () => {
    setEdit(null);
    setProblem(null);
    const menu = row.current?.querySelector<HTMLElement>("[data-pool-menu] button");
    if (menu) focusWithRing(menu);
  };
  const run = async (change: ClaudeTokenPoolChange, then?: () => void, focus?: string) => {
    setBusy(true);
    if (focus !== undefined) onFocusMenu(focus);
    const refused = await send(change);
    setBusy(false);
    setProblem(refused);
    if (refused === null) then?.();
    else if (focus !== undefined) onFocusMenu(null);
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
        onChange={(paused) => void send({ op: "pause", account: name, paused }).then(onRefuse)}
      />
      <span data-pool-menu="">
        <RowMenu
          label={m.settingsClaudePoolTokenMenu({ name })}
          items={[
            {
              id: "rename",
              label: m.settingsClaudePoolTokenRename(),
              onSelect: () => open("rename"),
            },
            {
              id: "replace",
              label: m.settingsClaudePoolTokenReplace(),
              onSelect: () => open("replace"),
            },
            {
              id: "remove",
              label: m.settingsClaudePoolTokenRemove(),
              tone: "danger",
              onSelect: () => open("remove"),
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
          onSave={(next) =>
            run({ op: "rename", account: name, name: next }, () => setEdit(null), next.trim())
          }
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
              onClick={() => void run({ op: "remove", account: name }, undefined, neighbour)}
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
