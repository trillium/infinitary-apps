#!/usr/bin/env node
// electron-builder's `mac.sign` hook for electron-builder.fork.yml.
//
// With an Apple-team certificate installed (scripts/team-codesign.mjs) the
// fork's bundle is signed with it, so macOS files the Keychain grants of
// Secrets and the Claude credential under `teamid:<team>` instead of the
// launcher's cdhash. Without one it signs with the local certificate as
// before, so a Mac that has not installed the certificate still builds.
// Once installed there is no fallback: a missing identity fails the build
// rather than quietly signing with a certificate that gets re-asked.

import { LOCAL_SIGNING_IDENTIFIER, ensureLocalSigningIdentity, readDesignatedRequirement } from "./local-codesign.mjs";
import {
  assertSignedByTeam,
  readTeamIdentity,
  teamDesignatedRequirement,
} from "./team-codesign.mjs";
import { identityIsInKeychain, signWithIdentity, sign as signLocal } from "./sign-local-mac.mjs";

export async function sign(configuration) {
  const team = readTeamIdentity();
  if (team === null) {
    console.log("  • no Apple-team certificate installed; signing with the local certificate");
    return signLocal(configuration);
  }
  const local = ensureLocalSigningIdentity({ log: (message) => console.log(`  • ${message}`) });
  if (!identityIsInKeychain(local.paths.keychain, team.name)) {
    throw new Error(
      `the signing keychain does not hold ${team.name}; run scripts/team-codesign.mjs install again`,
    );
  }
  await signWithIdentity(configuration, { name: team.name, keychain: local.paths.keychain });
  assertSignedByTeam(configuration.app, team.teamId);
  console.log(`  • team designated requirement: ${readDesignatedRequirement(configuration.app)}`);
  console.log(`  • expected: ${teamDesignatedRequirement(LOCAL_SIGNING_IDENTIFIER, team.teamId)}`);
}

export default sign;
