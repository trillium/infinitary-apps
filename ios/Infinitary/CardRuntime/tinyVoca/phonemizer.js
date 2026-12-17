// The entry the phone bundles (scripts/generate-phone-cards.ts): tiny-voca's phonemizer in the app's script engine.
// The swift side supplies `__gunzip` and `__utf8`, hands the package's phonemizer file to `__tvLoad` and asks `__tvIds`
// for each line. Format: scripts/tiny-voca-package.mjs, "The phonemizer file".
import { fromGGUF } from "./dizione/engine.js";
import { utterancesOf } from "./text.js";

let phonemizer;
// The longest run of phoneme tokens one utterance holds, as tiny-voca's own page cuts text.
const LIMIT = 500;

globalThis.performance ??= { now: () => Date.now() };
globalThis.TextDecoder ??= class { decode(bytes) { return globalThis.__utf8(bytes); } };

function readFile(buffer) {
  const view = new DataView(buffer);
  if (view.getUint32(0, true) !== 0x48505654) throw new Error("not a phonemizer file");
  const size = view.getUint32(4, true);
  const index = JSON.parse(globalThis.__utf8(new Uint8Array(buffer, 8, size)));
  const start = 8 + size, files = {}, tensors = {};
  for (const [name, { at, size: n }] of Object.entries(index.files)) files[name] = new Uint8Array(buffer, start + at, n);
  for (const [name, { shape, at }] of Object.entries(index.tensors)) {
    tensors[name] = { shape, data: new Float32Array(buffer.slice(start + at, start + at + 4 * shape.reduce((a, b) => a * b, 1))) };
  }
  return { files, tensors };
}

globalThis.__tvLoad = (buffer) => {
  fromGGUF(readFile(buffer)).then(
    (made) => { phonemizer = made; globalThis.__tvReady = true; },
    (error) => { globalThis.__tvError = `${error}`; },
  );
};

globalThis.__tvIds = (text) => JSON.stringify(
  utterancesOf(text, phonemizer, LIMIT).map(({ ids, stress }) => ({ ids: Array.from(ids), stress: Array.from(stress) })),
);
