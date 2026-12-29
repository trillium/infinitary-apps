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
import { randomBytes } from "node:crypto";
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
    // The bundle's own secret, apart from the signing keychain's: the keychain
    // may be rebuilt or regenerated, which replaces its secret, and the team
    // bundle must stay openable to be imported again.
    secret: join(dir, "team-codesign.secret"),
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

/**
 * Make the key and the signing request Apple issues a certificate for, or
 * return the pending one. Allowed beside an installed certificate: a renewal
 * asks for a new one, and the installed identity keeps signing until `install`
 * replaces it.
 */
export function createRequest({ log = () => {} } = {}) {
  const paths = teamCodesignPaths();
  mkdirSync(paths.dir, { recursive: true, mode: 0o700 });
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
 * under the bundle's own secret.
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

  // Makes sure the signing keychain exists and opens with its stored secret;
  // the import below goes into that one file.
  const local = ensureLocalSigningIdentity({ log });
  const teamSecret = teamBundleSecret(paths);
  writeFileSync(paths.certificate, pem, { mode: 0o600 });
  openssl([
    "pkcs12", "-export", "-inkey", paths.key, "-in", paths.certificate, "-name", name,
    "-out", paths.bundle, "-passout", `file:${paths.secret}`,
  ]);
  chmodSync(paths.bundle, 0o600);
  // A retry after a refused chain check finds the identity already there, and
  // `security import` refuses an item it holds.
  if (!identityIsListed(local.paths.keychain, sha1)) {
    importBundle(paths, local.paths, teamSecret);
  }
  // codesign needs a chain up to Apple's root; a certificate whose Apple
  // intermediate is missing imports cleanly and fails at the first build.
  if (!identityIsValidForSigning(local.paths.keychain, sha1)) {
    throw new Error(
      `${name} is not valid for code signing in ${local.paths.keychain}: Apple's intermediate ` +
        "certificate may be missing on this Mac (Worldwide Developer Relations for a development " +
        "certificate, Developer ID Certification Authority for a Developer ID one). Install it, then run install again.",
    );
  }
  writeFileSync(paths.identity, `${JSON.stringify({ name, sha1, teamId }, null, 2)}\n`);
  rmSync(paths.key, { force: true });
  log(`installed ${name} (team ${teamId}) in ${local.paths.keychain}`);
  return { name, sha1, teamId };
}

function teamBundleSecret(paths) {
  if (!existsSync(paths.secret)) {
    writeFileSync(paths.secret, `${randomBytes(32).toString("base64url")}\n`, { mode: 0o600 });
  }
  return readFileSync(paths.secret, "utf8").trim();
}

/** Put the bundle's identity in the signing keychain, non-prompting for codesign. */
function importBundle(paths, localPaths, teamSecret) {
  const keychainSecret = readFileSync(localPaths.secret, "utf8").trim();
  run(securityBin(), [
    "import", paths.bundle, "-k", localPaths.keychain, "-f", "pkcs12", "-P", teamSecret,
    "-T", "/usr/bin/codesign",
  ]);
  // Without a partition list codesign raises a GUI "allow access" prompt.
  run(securityBin(), [
    "set-key-partition-list", "-S", "apple-tool:,apple:,codesign:", "-s", "-k", keychainSecret,
    localPaths.keychain,
  ]);
}

/** True when the keychain holds an identity with this SHA-1, valid or not. */
function identityIsListed(keychain, sha1) {
  return run(securityBin(), ["find-identity", keychain]).toUpperCase().includes(sha1.toUpperCase());
}

/** True when `sha1` is listed by `find-identity -v -p codesigning`, which hides identities with no valid chain. */
function identityIsValidForSigning(keychain, sha1) {
  return run(securityBin(), ["find-identity", "-v", "-p", "codesigning", keychain])
    .toUpperCase()
    .includes(sha1.toUpperCase());
}

/**
 * Make sure the installed team identity is in the signing keychain, importing
 * its bundle again when a rebuilt or regenerated keychain lost it. Throws only
 * when the bundle is gone too, which needs a new certificate.
 */
export function ensureTeamIdentityInKeychain(identity, localPaths, { log = () => {} } = {}) {
  if (identityIsListed(localPaths.keychain, identity.sha1)) {
    return;
  }
  const paths = teamCodesignPaths(localPaths.dir);
  if (!existsSync(paths.bundle) || !existsSync(paths.secret)) {
    throw new Error(
      `the signing keychain lost ${identity.name} and its bundle is gone: ` +
        "run `team-codesign.mjs request` and have Apple issue a new certificate",
    );
  }
  importBundle(paths, localPaths, readFileSync(paths.secret, "utf8").trim());
  log(`imported ${identity.name} into ${localPaths.keychain} again from its bundle`);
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
