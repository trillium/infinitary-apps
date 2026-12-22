#!/usr/bin/env node
// The fork's Apple-team code identity (docs/local-code-signing.md, "A fork signed by an Apple team").
//
// macOS files a Keychain item's allowed callers under the caller's partition
// id. Code signed by a certificate Apple did not issue (the local certificate
// of scripts/local-codesign.mjs) is filed as `cdhash:<hash of the launcher>`,
// which moves whenever the compiler does. Code signed by an Apple-issued
// certificate is filed as `teamid:<team>`, which no build or toolchain update
// moves. The fork signs with a certificate of its owner's own team so the
// Secrets key and the Claude credential trust the team.
//
// The private key never leaves the dedicated signing keychain's material
// folder, and nothing here reads, imports from or prompts on the login
// keychain. Apple issues the certificate from this script's request, so the
// steps are:
//
//   node scripts/team-codesign.mjs request            # makes the key and team-codesign.csr
//   (the team's owner gets Apple to issue a certificate for that request)
//   node scripts/team-codesign.mjs install <cert.cer> # puts the certificate in the signing keychain
//   node scripts/team-codesign.mjs status

import { spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  codesignBin,
  ensureLocalSigningIdentity,
  localCodesignDir,
  localCodesignPaths,
  opensslBin,
  run,
  securityBin,
} from "./local-codesign.mjs";

/** The team of the fork's owner; its Apple-issued certificates carry it as the subject's OU. */
export const FORK_TEAM_ID = "85PWBA3B59";

export function teamCodesignPaths(dir = localCodesignDir()) {
  return {
    dir,
    key: join(dir, "team-codesign.key.pem"),
    request: join(dir, "team-codesign.csr"),
    certificate: join(dir, "team-codesign.cert.pem"),
    bundle: join(dir, "team-codesign.p12"),
    identity: join(dir, "team-identity.json"),
  };
}

/**
 * The designated requirement of code signed by any certificate Apple issued to
 * `teamId`. It names the team and no certificate, so a yearly renewal keeps it.
 */
export function teamDesignatedRequirement(identifier, teamId = FORK_TEAM_ID) {
  return `identifier "${identifier}" and anchor apple generic and certificate leaf[subject.OU] = "${teamId}"`;
}

/** `{ name, sha1, teamId }` of the installed certificate, or null before `install`. */
export function readTeamIdentity(dir = localCodesignDir()) {
  const path = teamCodesignPaths(dir).identity;
  if (!existsSync(path)) {
    return null;
  }
  const identity = JSON.parse(readFileSync(path, "utf8"));
  if (typeof identity.name !== "string" || typeof identity.teamId !== "string") {
    throw new Error(`${path} does not name a certificate and a team`);
  }
  return identity;
}

/** `subject=OU=85PWBA3B59,CN=Apple Development: A (B)` (RFC 2253) -> `{ OU, CN, ... }`. */
export function parseSubject(output) {
  const text = output.replace(/^subject\s*=\s*/, "").trim();
  const fields = {};
  for (const part of text.split(/,(?=[A-Za-z0-9.]+=)/)) {
    const at = part.indexOf("=");
    fields[part.slice(0, at).trim()] = part.slice(at + 1).trim();
  }
  return fields;
}

function toPem(certificatePath) {
  for (const form of ["PEM", "DER"]) {
    const result = spawnSync(opensslBin(), ["x509", "-inform", form, "-in", certificatePath], {
      encoding: "utf8",
    });
    if (result.status === 0) {
      return result.stdout;
    }
  }
  throw new Error(`${certificatePath} is not an X.509 certificate`);
}

const openssl = (args, input) => run(opensslBin(), args, input);

/** Make the key and the signing request Apple issues a certificate for. Returns the request's path. */
export function createRequest({ log = () => {} } = {}) {
  const paths = teamCodesignPaths();
  mkdirSync(paths.dir, { recursive: true, mode: 0o700 });
  if (existsSync(paths.bundle)) {
    throw new Error("a team certificate is already installed; remove team-identity.json to start over");
  }
  if (!existsSync(paths.key) || !existsSync(paths.request)) {
    openssl([
      "req", "-new", "-newkey", "rsa:2048", "-nodes", "-keyout", paths.key,
      "-out", paths.request, "-subj", "/CN=Infinitary fork signing",
    ]);
    chmodSync(paths.key, 0o600);
    log(`made the signing request ${paths.request}`);
  }
  return paths.request;
}

/**
 * Put Apple's certificate in the dedicated signing keychain with the key made
 * by `createRequest`, refusing one that is not the team's, not Apple's, or not
 * for that key. The key is kept only in the keychain and the PKCS#12 bundle
 * under the keychain's own secret.
 */
export function installCertificate(certificatePath, { log = () => {}, teamId = FORK_TEAM_ID } = {}) {
  const paths = teamCodesignPaths();
  if (!existsSync(paths.key)) {
    throw new Error("no pending signing request: run `team-codesign.mjs request` first");
  }
  const pem = toPem(certificatePath);
  const subject = parseSubject(openssl(["x509", "-noout", "-subject", "-nameopt", "RFC2253"], pem));
  if (subject.OU !== teamId) {
    throw new Error(`the certificate belongs to team ${subject.OU ?? "(none)"}, not ${teamId}`);
  }
  const issuer = openssl(["x509", "-noout", "-issuer"], pem);
  if (!/Apple/.test(issuer)) {
    throw new Error("the certificate was not issued by Apple");
  }
  const certificateKey = openssl(["x509", "-noout", "-pubkey"], pem);
  const pendingKey = openssl(["pkey", "-in", paths.key, "-pubout"]);
  if (certificateKey !== pendingKey) {
    throw new Error("the certificate is not for the pending signing request's key");
  }
  const name = subject.CN;
  if (!name) {
    throw new Error("the certificate has no common name to sign with");
  }
  const sha1 = /=\s*([0-9A-Fa-f:]+)/
    .exec(openssl(["x509", "-noout", "-fingerprint", "-sha1"], pem))?.[1]
    .replaceAll(":", "")
    .toLowerCase();

  // The signing keychain and its stored secret already exist after this call;
  // it opens that file and nothing else.
  const local = ensureLocalSigningIdentity({ log });
  const secretFile = local.paths.secret;
  const secret = readFileSync(secretFile, "utf8").trim();
  writeFileSync(paths.certificate, pem, { mode: 0o600 });
  openssl([
    "pkcs12", "-export", "-inkey", paths.key, "-in", paths.certificate, "-name", name,
    "-out", paths.bundle, "-passout", `file:${secretFile}`,
  ]);
  chmodSync(paths.bundle, 0o600);
  run(securityBin(), [
    "import", paths.bundle, "-k", local.paths.keychain, "-f", "pkcs12", "-P", secret,
    "-T", "/usr/bin/codesign",
  ]);
  // Without a partition list codesign raises a GUI "allow access" prompt.
  run(securityBin(), [
    "set-key-partition-list", "-S", "apple-tool:,apple:,codesign:", "-s", "-k", secret,
    local.paths.keychain,
  ]);
  writeFileSync(paths.identity, `${JSON.stringify({ name, sha1, teamId }, null, 2)}\n`);
  rmSync(paths.key, { force: true });
  log(`installed ${name} (team ${teamId}) in ${local.paths.keychain}`);
  return { name, sha1, teamId };
}

/** The `TeamIdentifier` codesign recorded in `target`'s signature, or null. */
export function teamIdentifierOf(target) {
  const result = spawnSync(codesignBin(), ["-d", "--verbose=2", target], { encoding: "utf8" });
  return /^TeamIdentifier=(.+)$/m.exec(`${result.stdout ?? ""}${result.stderr ?? ""}`)?.[1]?.trim() ?? null;
}

/** Throw unless `target` is signed by the team: the team id is the very thing a Keychain grant is filed under. */
export function assertSignedByTeam(target, teamId) {
  const actual = teamIdentifierOf(target);
  if (actual !== teamId) {
    throw new Error(`${target} is signed with team ${actual ?? "(none)"}, not ${teamId}`);
  }
}

function main(argv) {
  const [command, argument] = argv;
  const log = (message) => console.log(`  • ${message}`);
  if (command === "request") {
    console.log(createRequest({ log }));
    return 0;
  }
  if (command === "install" && argument) {
    installCertificate(argument, { log });
    return 0;
  }
  if (command === "status") {
    const identity = readTeamIdentity();
    console.log(identity === null ? "no team certificate installed" : `${identity.name} (team ${identity.teamId})`);
    return 0;
  }
  console.error("usage: team-codesign.mjs request | install <certificate.cer> | status");
  return 2;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  process.exit(main(process.argv.slice(2)));
}
