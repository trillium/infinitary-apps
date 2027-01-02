# The name a home sends its app under

`src/core/devices/fork_sentAppName.integration.test.ts` carries a 20 s budget.
It runs the real update order over TLS on loopback and the real SSH update script under `sh`,
with the Mac's own tar and an ad hoc `codesign`, which reads no keychain.
It needs a Mac, so `scripts/fork_mac-unit-tests.ts` lists it.
