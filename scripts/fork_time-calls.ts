import { relative, sep } from "node:path";
import { parseAst, type Plugin } from "vite";

/**
 * Times every named function of the built app (docs/fork_slow-calls.md): at
 * build time each one's body goes inside a timer that tells
 * `src/shared/fork_slowCalls.ts` its name, its file and how long it took. No
 * source file holds a timer, so a function written tomorrow, here or
 * upstream, is timed by the next build.
 *
 * Only the two builds that carry it time anything: the app's main code and its
 * window. Workers, the preload, the frames' library and the browser bridge are
 * built apart, and unit tests read the source as it is.
 *
 * Every insertion stays on the line it is made on, so a stack trace keeps its
 * line numbers.
 */

const RUNTIME = "src/shared/fork_slowCalls.ts";

/** Code copied in from elsewhere, and generated tables of one-line functions. */
const LEFT_OUT = /\/vendor\/|\/renderer\/src\/cursorless\/|\.generated\./;

/** Array methods: what one runs for each item is time of the function that called it. */
const PER_ITEM = new Set(
  "every filter find findIndex findLast findLastIndex flatMap forEach map reduce reduceRight some sort toSorted replace replaceAll from".split(
    " ",
  ),
);

/** A function with none of these only hands back what it was given, and cannot be slow. */
const WORK = new Set([
  "AwaitExpression",
  "CallExpression",
  "DoWhileStatement",
  "ForInStatement",
  "ForOfStatement",
  "ForStatement",
  "NewExpression",
  "TaggedTemplateExpression",
  "WhileStatement",
]);

// biome-ignore lint/suspicious/noExplicitAny: a syntax tree walked by its node types
type Node = any;
type Insert = { at: number; text: string };

export function timeCallsPlugin(root: string): Plugin {
  const src = `${root}${sep}src${sep}`;
  return {
    name: "fork-time-calls",
    apply: "build",
    // After TypeScript and JSX are gone.
    enforce: "post",
    transform(code, id) {
      if (!id.startsWith(src) || !/\.tsx?$/.test(id)) return null;
      const file = relative(root, id).split(sep).join("/");
      if (file === RUNTIME || LEFT_OUT.test(`/${file}`)) return null;
      const timed = timeCalls(code, file.slice("src/".length));
      if (timed === null) return null;
      return {
        code: `import{callBegan as __slowBegan,callEnded as __slowEnded,asyncCallBegan as __slowAsync}from${JSON.stringify(`${root}/${RUNTIME}`)};${timed}`,
        map: null,
      };
    },
  };
}

/** `code` with each named function timed, or null when it has none; the timers' imports are the caller's. */
export function timeCalls(code: string, file: string): string | null {
  const inserts: Insert[] = [];
  const add = (at: number, text: string) => inserts.push({ at, text });
  walk(parseAst(code), null, "", { names: [], timer: null }, code, add);
  if (inserts.length === 0) return null;
  // Equal places keep the order they were found in: outer openings first, inner closings first.
  inserts.sort((a, b) => a.at - b.at);
  // `var`: a function called while modules load in a circle finds no name yet, rather than an error.
  let out = `var __slowFile=${JSON.stringify(file)};`;
  let from = 0;
  for (const { at, text } of inserts) {
    out += code.slice(from, at) + text;
    from = at;
  }
  return out + code.slice(from);
}

/**
 * Where a node sits: the names round it, the async timer its own function's
 * waits tell, if any, and the name a call's answer is given, which the
 * function handed to that call goes by (`const Row = memo(() => ...)`).
 */
type Place = { names: string[]; timer: "stretches" | null; given?: string | null };

function walk(
  node: Node,
  parent: Node,
  key: string,
  place: Place,
  code: string,
  add: (at: number, text: string) => void,
): void {
  if (isFunction(node)) return walkFunction(node, parent, key, place, code, add);
  const given =
    node.type === "CallExpression" ? (assignedName(parent, key) ?? place.given ?? null) : null;
  let inside: Place = { ...place, given };
  if (node.type === "ClassDeclaration" || node.type === "ClassExpression") {
    inside = { ...inside, names: [...place.names, node.id?.name ?? assignedName(parent, key) ?? "class"] };
  }
  const waits = node.type === "AwaitExpression" && place.timer !== null;
  if (waits) {
    add(node.start, "__slowCall.r(");
    add(node.start + "await".length, " __slowCall.w(");
  }
  if (place.timer !== null && node.type === "CatchClause") add(node.body.start + 1, "__slowCall.c();");
  if (place.timer !== null && node.type === "TryStatement" && node.finalizer)
    add(node.finalizer.start + 1, "__slowCall.c();");
  children(node, (child, childKey) => walk(child, node, childKey, inside, code, add));
  if (waits) add(node.end, "))");
}

function walkFunction(
  node: Node,
  parent: Node,
  key: string,
  place: Place,
  code: string,
  add: (at: number, text: string) => void,
): void {
  const argument = parent?.type === "CallExpression" && key === "arguments";
  const own = ownName(node, parent, key) ?? (argument ? (place.given ?? null) : null);
  const block = node.body.type === "BlockStatement";
  const around = place.names.at(-1);
  const name = own
    ? parent?.type === "MethodDefinition" && parent.kind === "constructor"
      ? `new ${around ?? "class"}`
      : around
        ? `${around}.${own}`
        : own
    : `a callback in ${place.names.join(".") || "the module"}`;
  const inside: Place = { names: own ? [...place.names, own].slice(-2) : place.names, timer: null };
  const facts = factsOf(node.body);
  const perItem = argument && PER_ITEM.has(callee(parent));
  // An arrow that hands on to one other call adds nothing to that call's own time.
  const handsOn = !block && !node.async && facts.calls === 1 && !facts.perItem;
  // A callback without a name is timed when it has a body of its own, as a timer's or an event's does.
  const timed =
    !node.generator && facts.works && !handsOn && !perItem && (own !== null || block);
  if (!timed) {
    children(node, (child, childKey) => walk(child, node, childKey, inside, code, add));
    return;
  }
  const named = JSON.stringify(name);
  const stretches = node.async && !facts.forAwait;
  const open = node.async
    ? `const __slowCall=__slowAsync(${named},__slowFile${stretches ? "" : ",false"});try{`
    : "const __slowStart=__slowBegan();try{";
  const close = node.async
    ? "}finally{__slowCall.e()}"
    : `}finally{__slowEnded(__slowStart,${named},__slowFile)}`;
  for (const param of node.params) walk(param, node, "params", inside, code, add);
  if (block) add(afterDirectives(node.body), open);
  else {
    const last = node.params.at(-1);
    add(code.indexOf("=>", last ? last.end : node.start) + 2, `{${open}return(`);
  }
  const within: Place = { ...inside, timer: stretches ? "stretches" : null };
  walk(node.body, node, "body", within, code, add);
  if (block) add(node.body.end - 1, close);
  else add(node.end, `)${close}}`);
}

function isFunction(node: Node): boolean {
  return (
    node.type === "FunctionDeclaration" ||
    node.type === "FunctionExpression" ||
    node.type === "ArrowFunctionExpression"
  );
}

/** Each child node in the order it is written. */
function children(node: Node, visit: (child: Node, key: string) => void): void {
  for (const key in node) {
    const value = node[key];
    if (Array.isArray(value)) {
      for (const item of value) if (item && typeof item.type === "string") visit(item, key);
    } else if (value && typeof value === "object" && typeof value.type === "string") visit(value, key);
  }
}

type Facts = {
  /** It calls, loops or waits. */
  works: boolean;
  calls: number;
  /** It runs something for each item of a list. */
  perItem: boolean;
  /** It loops over waits, which carry no `await` of their own to mark. */
  forAwait: boolean;
};

/** What a function's own body does, the functions written inside it left out. */
function factsOf(body: Node): Facts {
  const facts: Facts = { works: false, calls: 0, perItem: false, forAwait: false };
  const look = (node: Node): void => {
    if (isFunction(node)) return;
    if (WORK.has(node.type)) {
      facts.works = true;
      facts.calls++;
    }
    if (node.type === "CallExpression" && PER_ITEM.has(callee(node))) facts.perItem = true;
    if (node.type === "ForOfStatement" && node.await) facts.forAwait = true;
    if (node.type === "VariableDeclaration" && node.kind === "await using") facts.forAwait = true;
    children(node, look);
  };
  look(body);
  return facts;
}

/** The name the source gives a function, by its own, by its key or by what it is assigned to. */
function ownName(node: Node, parent: Node, key: string): string | null {
  return node.id?.name ?? assignedName(parent, key);
}

function assignedName(parent: Node, key: string): string | null {
  if (!parent) return null;
  switch (parent.type) {
    case "VariableDeclarator":
      return key === "init" && parent.id.type === "Identifier" ? parent.id.name : null;
    case "MethodDefinition":
    case "PropertyDefinition":
    case "Property":
      return key === "value" ? keyName(parent) : null;
    case "AssignmentExpression":
      if (key !== "right") return null;
      return parent.left.type === "MemberExpression"
        ? keyName({ key: parent.left.property, computed: parent.left.computed })
        : (parent.left.name ?? null);
    case "AssignmentPattern":
      return key === "right" ? (parent.left.name ?? null) : null;
    default:
      return null;
  }
}

function keyName({ key, computed }: { key: Node; computed?: boolean }): string | null {
  if (key.type === "PrivateIdentifier") return `#${key.name}`;
  if (key.type === "Literal") return String(key.value);
  return computed ? null : (key.name ?? null);
}

function callee(call: Node): string {
  return call.callee.type === "MemberExpression" ? (call.callee.property.name ?? "") : "";
}

/** Just inside a body's brace, past a directive such as "use no memo", which must stay first. */
function afterDirectives(body: Node): number {
  let at = body.start + 1;
  for (const statement of body.body) {
    if (!statement.directive) break;
    at = statement.end;
  }
  return at;
}
