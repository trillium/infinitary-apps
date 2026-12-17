// Builds the one file the phone downloads for the tiny-voca voice (docs/ios.md, "The tiny-voca voice"): the three Core
// ML models tiny-voca-ane exports plus the phonemizer's tables, in the app's own plain archive, and prints its size
// and SHA-256 for `TinyVocaPackage.current` in ios/Infinitary/InfinitaryApp/TinyVoca/TinyVocaPackage.swift.
//
//   node scripts/tiny-voca-package.mjs <tiny-voca checkout> <tiny-voca-js.gguf> <models folder> <output file>
//
// The models folder holds Encoder.mlpackage, Decoder.mlpackage and Vocoder.mlpackage from
// `python -m tiny_voca_ane.export` (the phone compiles them once, after the download).
//
// The archive: the 8 bytes "INFTVOC1", a little-endian u32 length of the index, the index as JSON
// [{"path": "...", "size": n}] and the files' bytes one after another in index order.
//
// The phonemizer file: the 4 bytes "TVPH", a little-endian u32 length of the index, the index as JSON
// {files: {name: {at, size}}, tensors: {name: {shape, at}}} and the bytes it points into (offsets are from the end of
// the index; tensors are float32). It holds what dizione needs, 2.5 MB of the 8 MB tiny-voca-js.gguf, which also holds
// the sound model the phone runs through Core ML instead.
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { pathToFileURL } from "node:url";

const [checkout, gguf, models, output] = process.argv.slice(2);
if (!output) {
  console.error("usage: node scripts/tiny-voca-package.mjs <tiny-voca checkout> <tiny-voca-js.gguf> <models folder> <output file>");
  process.exit(1);
}
const { readGGUF } = await import(pathToFileURL(join(checkout, "js/tiny-voca.js")).href);
const file = readGGUF(new Uint8Array(readFileSync(gguf)).buffer);

function u32(value) { const out = Buffer.alloc(4); out.writeUInt32LE(value); return out; }
function container(magic, index, parts) {
  const json = Buffer.from(JSON.stringify(index));
  return Buffer.concat([Buffer.from(magic), u32(json.length), json, ...parts]);
}

const files = {}, tensors = {}, parts = [];
let at = 0;
for (const [name, bytes] of Object.entries(file.files)) {
  if (!name.startsWith("phonemizer/")) continue;
  files[name] = { at, size: bytes.length };
  parts.push(Buffer.from(bytes)); at += bytes.length;
}
for (const [name, { shape, data }] of Object.entries(file.tensors)) {
  if (!name.startsWith("g2p/")) continue;
  tensors[name] = { shape, at };
  const bytes = Buffer.from(new Float32Array(data).buffer);
  parts.push(bytes); at += bytes.length;
}
const phonemizer = container("TVPH", { files, tensors }, parts);

function walk(folder) {
  return readdirSync(folder).sort().flatMap((name) => {
    const path = join(folder, name);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });
}
const entries = [{ path: "phonemizer.bin", bytes: phonemizer }];
for (const name of ["Encoder", "Decoder", "Vocoder"]) {
  for (const path of walk(join(models, `${name}.mlpackage`))) entries.push({ path: relative(models, path), bytes: readFileSync(path) });
}
const archive = container("INFTVOC1", entries.map(({ path, bytes }) => ({ path, size: bytes.length })), entries.map(({ bytes }) => bytes));
writeFileSync(output, archive);
console.log(`${output}: ${archive.length} bytes, sha256 ${createHash("sha256").update(archive).digest("hex")}`);
