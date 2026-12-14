// The local model's two jobs: a second opinion on whether a hunk is safe for the plain rule, and a proposed merge for a hunk that is not.
// It runs through Ollama on this computer at temperature 0. Its answers are never applied unreviewed: see route.mjs.
import { sideDiff, trimContext, violations } from "./threeway.mjs";

export const DEFAULT_MODEL = "qwen3-coder:30b";
export const DEFAULT_HOST = "http://127.0.0.1:11434";
/** Retries after a failed hard check. */
const RETRIES = 2;
/** Both calls use one context size: Ollama reloads the model when it changes, and a retry conversation needs the room. */
const NUM_CTX = 16384;
const TIMEOUT_MS = 10 * 60 * 1000;

const LABEL_SYSTEM =
  "You review one git merge conflict hunk in a fork of a TypeScript app. BASE is the common ancestor, FORK is the fork's side, " +
  "UPSTREAM is upstream's side. MECHANICAL is a merge that keeps every line either side added and drops every line either side deleted. " +
  "Decide whether MECHANICAL is correct as it stands. It is NOT correct when: upstream renamed, removed or moved something that the fork's lines still use; " +
  "upstream added a condition, argument or check that the fork's new lines should also carry; both sides changed the same line or the same number; " +
  "or the fork's lines depend on code upstream deleted. Answer with exactly one word: SAFE or JUDGMENT.";

// The deleted-line rule comes first: a model told to keep every fork feature otherwise keeps lines one side deleted.
const PROPOSE_SYSTEM =
  "You resolve one git merge conflict hunk in a repository where FORK is a fork and UPSTREAM is the original project. " +
  "You get BASE (the hunk's common ancestor) and each side's change to BASE as a diff: a line starting '-' was removed by that side, '+' was added, ' ' is unchanged. " +
  "Write the hunk after applying BOTH sides' changes to BASE:\n" +
  "1. A line either side removed stays removed, unless the other side edited that same line.\n" +
  "2. Every line either side added stays, unless it repeats a line the other side added.\n" +
  "3. When both sides edited the same line, write one line carrying both edits; where they contradict, upstream wins, but keep the fork's addition (an extra argument, condition, field or option) on upstream's version.\n" +
  "4. When upstream renamed or removed a name that the fork's added lines use, use upstream's new name.\n" +
  "Reply with only the resolved lines that replace BASE, inside one ```code block. Never include CONTEXT BEFORE or CONTEXT AFTER lines.";

const block = (lines, lang = "") => `\`\`\`${lang}\n${lines.join("\n")}\n\`\`\`\n`;

function proposePrompt(h) {
  return (
    `File: ${h.file}\n\nCONTEXT BEFORE:\n${block(h.before.slice(-8))}` +
    `BASE:\n${block(h.base)}FORK'S CHANGE TO BASE:\n${block(sideDiff(h.base, h.fork), "diff")}` +
    `UPSTREAM'S CHANGE TO BASE:\n${block(sideDiff(h.base, h.upstream), "diff")}CONTEXT AFTER:\n${block(h.after.slice(0, 8))}`
  );
}

function feedback(v) {
  const s = ["Your answer breaks these checks. Fix them and reply with the whole corrected hunk in one ```code block."];
  if (v.echo) s.push(`It repeats context lines, which already sit outside the hunk; remove: ${v.echo.join(" | ")}`);
  if (v.keptUpstreamRemoved) s.push(`UPSTREAM removed these lines and FORK left them unchanged, so they must not appear: ${v.keptUpstreamRemoved.join(" | ")}`);
  if (v.keptForkRemoved) s.push(`FORK removed these lines and UPSTREAM left them unchanged, so they must not appear: ${v.keptForkRemoved.join(" | ")}`);
  if (v.droppedForkAdded) s.push(`FORK added these lines and they are missing; keep each one unless your answer carries it in a combined line: ${v.droppedForkAdded.join(" | ")}`);
  if (v.droppedUpstreamAdded) s.push(`UPSTREAM added these lines and they are missing; keep each one unless your answer carries it in a combined line: ${v.droppedUpstreamAdded.join(" | ")}`);
  return s.join("\n");
}

function codeOf(text) {
  const m = /```[a-zA-Z]*\n(.*?)```/s.exec(text);
  const body = (m ? m[1] : text).replace(/\n+$/, "");
  return body.trim() === "" ? [] : body.split("\n");
}

/** A client for one Ollama model. fetchImpl is a parameter so a test can stand in for the service. */
export function localModel({ host = DEFAULT_HOST, model = DEFAULT_MODEL, fetchImpl = fetch } = {}) {
  // After one failed or timed-out call the service is treated as down for the rest of the run, so a wedged one costs one wait, not one per hunk.
  let failure = null;
  async function chat(messages, options = {}) {
    if (failure) throw new Error(failure);
    try {
      const res = await fetchImpl(`${host}/api/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ model, stream: false, options: { temperature: 0, num_ctx: NUM_CTX, ...options }, messages }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (!res.ok) throw new Error(`the local model answered ${res.status}`);
      return (await res.json()).message.content;
    } catch (e) {
      failure = `the local model stopped answering: ${e.message}`;
      throw new Error(failure);
    }
  }

  return {
    model,
    /** Why the model stopped answering during this run, or null. */
    get failure() {
      return failure;
    },
    /** Whether the service answers and has the model, so a missing one is found once rather than on every hunk. */
    async available() {
      try {
        const res = await fetchImpl(`${host}/api/tags`, { signal: AbortSignal.timeout(5000) });
        if (!res.ok) return `the local model service answered ${res.status}`;
        const names = ((await res.json()).models ?? []).map((m) => m.name);
        return names.includes(model) ? null : `the local model service has no ${model}`;
      } catch (e) {
        return `the local model service is not reachable: ${e.message}`;
      }
    },

    /** "safe" only for an answer that is exactly SAFE; anything else, an error included, is not a yes. */
    async label(h, draft) {
      const user =
        `File: ${h.file}\nBASE:\n${block(h.base)}FORK:\n${block(h.fork)}UPSTREAM:\n${block(h.upstream)}MECHANICAL:\n${block(draft)}Answer SAFE or JUDGMENT.`;
      try {
        const text = await chat([{ role: "system", content: LABEL_SYSTEM }, { role: "user", content: user }], { num_predict: 8 });
        const word = /^[\s`*"']*([A-Za-z]+)/.exec(text)?.[1]?.toUpperCase();
        return word === "SAFE" ? { answer: "safe" } : word === "JUDGMENT" ? { answer: "judgment" } : { answer: "unreadable", text: text.slice(0, 80) };
      } catch (e) {
        return { answer: "error", text: e.message };
      }
    },

    /**
     * A proposed hunk. It is retried when it breaks a hard check, naming the broken line, and cleaned of repeated context.
     * The result says whether the final lines pass the checks; a passing proposal is still a guess for a stronger model to review.
     */
    async propose(h) {
      const messages = [{ role: "system", content: PROPOSE_SYSTEM }, { role: "user", content: proposePrompt(h) }];
      const tries = [];
      try {
        let text = await chat(messages);
        let answer = codeOf(text);
        tries.push(answer);
        for (let k = 0; k < RETRIES; k++) {
          const v = violations(answer, h);
          if (Object.keys(v).length === 0) break;
          messages.push({ role: "assistant", content: text }, { role: "user", content: feedback(v) });
          text = await chat(messages);
          answer = codeOf(text);
          tries.push(answer);
        }
        const lines = trimContext(answer, h.before, h.after, h);
        const failed = violations(lines, h);
        return { lines, tries: tries.length, passesChecks: Object.keys(failed).length === 0, failedChecks: failed };
      } catch (e) {
        return { lines: null, tries: tries.length, passesChecks: false, error: e.message };
      }
    },
  };
}
