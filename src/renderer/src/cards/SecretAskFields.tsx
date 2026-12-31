import { SECRET_ASK_CARD_WORDS, type SecretAskField } from "@shared/secrets";
import type React from "react";
import { useEffect, useRef, useState } from "react";
import { SecretField, type SecretFieldHandle } from "../design";
import { thisDesktop } from "../design/core/desktop";
import { isWebViewPage } from "../webView/webViewPage";

/**
 * The masked fields of an ask to keep a secret (docs/secrets.md, "Asking to
 * keep a secret"): host chrome between Infinitary's own ask card's body and
 * its buttons, one write-only field per secret the Save secret button names
 * (`secretKeepFields`), each under its secret's name with its place and the
 * version it replaces, at the body's measure (INF-5516's plan). The values
 * stay in these inputs alone, never in a store, a card answer or the body's
 * frame, until Save reads them (`readSecretValues`) and sends them with the
 * button's one-time pass. Tab reaches each field; Enter moves to the next
 * and, in the last, saves. Each field keeps the line breaks of a pasted key
 * (`SecretField`).
 */
export function SecretAskFields({
  cardId,
  fields,
  drop,
  disabled,
  onKeep,
}: {
  cardId: string;
  fields: readonly SecretAskField[];
  /** Where the home keeps a drop folder for this ask (`secrets-ask-file`); `local` when this window is the first mate's own. */
  drop?: { pass: string; template: boolean; local: boolean };
  disabled?: boolean;
  onKeep: () => void;
}) {
  const inputs = useRef(new Map<string, SecretFieldHandle>());
  useEffect(() => {
    const reader: SecretFieldsReader = {
      read: () =>
        fields.map((field) => ({
          field: field.id,
          value: inputs.current.get(field.id)?.value ?? "",
        })),
      clear: () => {
        for (const input of inputs.current.values()) input.value = "";
      },
    };
    readers.set(cardId, reader);
    return () => {
      if (readers.get(cardId) === reader) readers.delete(cardId);
    };
  }, [cardId, fields]);
  // A field the card no longer asks for leaves nothing behind.
  useEffect(
    () => () => {
      for (const input of inputs.current.values()) input.value = "";
    },
    [],
  );
  const words = SECRET_ASK_CARD_WORDS;
  return (
    <fieldset
      data-secret-ask={cardId}
      style={{
        display: "flex",
        flexDirection: "column",
        gap: "var(--space-3)",
        minWidth: 0,
        // The body's measure and left edge (`secretAskBody`): the card's body
        // pads 20px and its frame one step more, 8px past this row's own pad.
        maxWidth: "44rem",
        margin: 0,
        marginInlineStart: "var(--space-2)",
        padding: "var(--space-1) 0 0",
        border: "none",
      }}
    >
      <legend style={HIDDEN}>{words.fields}</legend>
      {fields.map((field, at) => {
        const id = `secret-ask-${cardId}-${field.id}`;
        return (
          <div key={field.id} style={{ minWidth: 0 }}>
            <div
              style={{
                display: "flex",
                flexWrap: "wrap",
                alignItems: "baseline",
                columnGap: 10,
                marginBottom: 6,
                fontSize: "var(--text-sm)",
                minWidth: 0,
              }}
            >
              <label
                htmlFor={id}
                style={{ fontWeight: 500, color: "var(--fg-1)", overflowWrap: "anywhere" }}
              >
                {field.name}
              </label>
              {field.place ? (
                <span style={{ color: "var(--fg-3)", minWidth: 0, overflowWrap: "anywhere" }}>
                  {words.place(field.place)}
                </span>
              ) : null}
              {field.replaces ? (
                <span style={{ color: "var(--fg-3)" }}>
                  {words.replaces(field.replaces.version)}
                </span>
              ) : null}
            </div>
            {field.scope || field.file !== undefined ? (
              <p
                style={{
                  margin: "0 0 6px",
                  fontSize: "var(--text-xs)",
                  color: "var(--fg-3)",
                  overflowWrap: "anywhere",
                }}
              >
                {[
                  field.scope ? words.scope(field.scope) : "",
                  field.file !== undefined ? words.file(field.file) : "",
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
            ) : null}
            {field.filled ? (
              <p
                data-secret-ask-filled={field.id}
                style={{
                  margin: 0,
                  padding: "8px 12px",
                  border: "1px solid var(--line-2)",
                  borderRadius: "var(--radius-m)",
                  color: "var(--fg-1)",
                  fontSize: "var(--text-sm)",
                  overflowWrap: "anywhere",
                }}
              >
                {words.dropFilled(field.filled)}
              </p>
            ) : (
              <SecretField
                id={id}
                data-secret-ask-field={field.id}
                placeholder={words.placeholder}
                handle={(handle) => {
                  if (handle) inputs.current.set(field.id, handle);
                  else inputs.current.delete(field.id);
                }}
                disabled={disabled}
                onKeyDown={(event) => {
                  if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
                  event.preventDefault();
                  const next = fields[at + 1];
                  if (next) inputs.current.get(next.id)?.focus();
                  else onKeep();
                }}
              />
            )}
          </div>
        );
      })}
      <p style={{ margin: 0, fontSize: "var(--text-xs)", color: "var(--fg-3)" }}>
        {words.note(fields.length > 1)}
      </p>
      {drop ? <DropStrip cardId={cardId} drop={drop} disabled={disabled} /> : null}
    </fieldset>
  );
}

/**
 * The drop strip (host chrome, like the fields): a drag target, Choose file,
 * Show drop folder on the first mate's own computer, and Save template. A
 * file goes to the home by its path when this window is the home's own, and
 * as bytes from another computer, which then removes its own copy once the
 * home answers taken. A window with no path to the file, as in a paired
 * browser, can remove nothing and says the file stays. The home reads the
 * file and fills the card, and nothing here ever holds a value.
 */
function DropStrip({
  cardId,
  drop,
  disabled,
}: {
  cardId: string;
  drop: { pass: string; template: boolean; local: boolean };
  disabled?: boolean;
}) {
  const words = SECRET_ASK_CARD_WORDS;
  const [said, setSaid] = useState<string>();
  const [over, setOver] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  if (isWebViewPage())
    return (
      <p style={{ margin: 0, fontSize: "var(--text-xs)", color: "var(--fg-3)" }}>
        {words.dropWebWhere}
      </p>
    );
  const send = async (file: File) => {
    setSaid(undefined);
    const own = window.infinitary.secrets.pathOf(file);
    const path = drop.local ? own : "";
    try {
      const answer = await window.infinitary.secrets.keepFile(
        path
          ? { pass: drop.pass, path, name: file.name }
          : {
              pass: drop.pass,
              name: file.name,
              bytes: await toBase64(await file.arrayBuffer()),
            },
      );
      if (answer.words) setSaid(answer.words);
      else if (!path && !own) setSaid(words.dropStays);
      else if (!path)
        // The first mate's computer holds the values and cannot reach this computer's copy.
        await window.infinitary.secrets.removeCopy(file).catch(() => setSaid(words.dropNotRemoved));
    } catch {
      setSaid(words.dropRefused("changed"));
    }
  };
  const saveTemplate = async () => {
    try {
      const saved = await window.infinitary.secrets.saveTemplate(drop.pass);
      setSaid(words.dropTemplateSaved(saved.savedAs));
    } catch (error) {
      setSaid(
        error instanceof Error && error.message ? error.message : words.dropTemplateNotSaved(),
      );
    }
  };
  const button: React.CSSProperties = {
    font: "inherit",
    fontSize: "var(--text-sm)",
    padding: "4px 10px",
    border: "1px solid var(--line-2)",
    borderRadius: "var(--radius-m)",
    background: "var(--bg-1)",
    color: "var(--fg-1)",
    cursor: disabled ? "default" : "pointer",
  };
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: a file dropped here is a pointer's way; Choose file beside it is the keyboard's.
    <div
      data-secret-ask-drop={cardId}
      onDragOver={(event) => {
        if (disabled) return;
        event.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(event) => {
        event.preventDefault();
        setOver(false);
        const file = event.dataTransfer.files[0];
        if (file && !disabled) void send(file);
      }}
      style={{
        display: "flex",
        flexWrap: "wrap",
        alignItems: "center",
        gap: "var(--space-2)",
        padding: "var(--space-3)",
        border: `1px dashed ${over ? "var(--accent)" : "var(--line-2)"}`,
        borderRadius: "var(--radius-m)",
      }}
    >
      <span style={{ flex: "1 1 12rem", color: "var(--fg-2)", fontSize: "var(--text-sm)" }}>
        {words.dropTitle}: {words.dropTarget}
      </span>
      <input
        ref={picker}
        type="file"
        hidden
        data-secret-ask-file={cardId}
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) void send(file);
        }}
      />
      <button
        type="button"
        style={button}
        disabled={disabled}
        onClick={() => picker.current?.click()}
      >
        {words.dropChoose}
      </button>
      {drop.local ? (
        <button
          type="button"
          style={button}
          disabled={disabled}
          onClick={() => void window.infinitary.secrets.openDrop(drop.pass)}
        >
          {words.dropShow}
        </button>
      ) : null}
      {drop.template ? (
        <button
          type="button"
          style={button}
          disabled={disabled}
          onClick={() => void saveTemplate()}
        >
          {words.dropTemplate}
        </button>
      ) : null}
      <p style={{ flexBasis: "100%", margin: 0, fontSize: "var(--text-xs)", color: "var(--fg-3)" }}>
        {said ?? (thisDesktop().inBrowser ? words.dropNoteStays : words.dropNote)}
      </p>
    </div>
  );
}

async function toBase64(bytes: ArrayBuffer): Promise<string> {
  let binary = "";
  const view = new Uint8Array(bytes);
  for (let at = 0; at < view.length; at += 0x8000)
    binary += String.fromCharCode(...view.subarray(at, at + 0x8000));
  view.fill(0);
  return btoa(binary);
}

/** The fields' group name, read by a screen reader and drawn nowhere: each field's own name labels it. */
const HIDDEN: React.CSSProperties = {
  position: "absolute",
  width: 1,
  height: 1,
  padding: 0,
  margin: -1,
  overflow: "hidden",
  clip: "rect(0 0 0 0)",
  whiteSpace: "nowrap",
  border: 0,
};

type SecretFieldsReader = {
  read: () => { field: string; value: string }[];
  clear: () => void;
};

/** The drawn ask fields, by card id: only Save reads them. */
const readers = new Map<string, SecretFieldsReader>();

/** What the captain typed into a card's ask fields, read now; undefined where none are drawn. */
export function readSecretValues(cardId: string): { field: string; value: string }[] | undefined {
  return readers.get(cardId)?.read();
}

/** Empties a card's ask fields once Infinitary kept what they held. */
export function clearSecretValues(cardId: string): void {
  readers.get(cardId)?.clear();
}
