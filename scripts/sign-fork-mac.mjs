#!/usr/bin/env node
// electron-builder's `mac.sign` hook for electron-builder.fork.yml.
//
// With an Apple-team certificate installed (scripts/team-codesign.mjs) the
// fork's bundle is signed with it, so macOS files the Keychain grants of
// Secrets and the Claude credential under `teamid:<team>` instead of the
// launcher's cdhash. Without one it signs with the local certificate as
// before, so a Mac that has not installed the certificate still builds.
// Once installed there is no fallback: an identity missing from the keychain
// is imported again from its bundle, and the build fails when the bundle is
// gone too, rather than quietly signing with a certificate that gets re-asked.

import { LOCAL_SIGNING_IDENTIFIER, ensureLocalSigningIdentity, readDesignatedRequirement } from "./local-codesign.mjs";
import {
  assertSignedByTeam,
  ensureTeamIdentityInKeychain,
  readTeamIdentity,
  teamDesignatedRequirement,
} from "./team-codesign.mjs";
import { signWithIdentity, sign as signLocal } from "./sign-local-mac.mjs";

export async function sign(configuration) {
  const log = (message) => console.log(`  • ${message}`);
  const team = readTeamIdentity();
  if (team === null) {
    log("no Apple-team certificate installed; signing with the local certificate");
    return signLocal(configuration);
  }
  const local = ensureLocalSigningIdentity({ log });
  ensureTeamIdentityInKeychain(team, local.paths, { log });
  // By hash: a renewed certificate of the same name may sit beside the old one.
  await signWithIdentity(configuration, { name: team.sha1, keychain: local.paths.keychain });
  assertSignedByTeam(configuration.app, team.teamId);
  log(`team designated requirement: ${readDesignatedRequirement(configuration.app)}`);
  log(`expected: ${teamDesignatedRequirement(LOCAL_SIGNING_IDENTIFIER, team.teamId)}`);
}

export default sign;
