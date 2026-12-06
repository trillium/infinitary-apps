Adds the requests `inf:settings:claude-pool:get`, which answers the Claude token pool's view for its box in Settings, and `inf:settings:claude-pool:change`, which saves one change to it.
The view names each token, where it is kept and a fingerprint, and the token the next turn runs on with the reason, and never carries a token's value.
A change adds, replaces, renames, moves, pauses or removes a token, or saves the usage rule, the reserve and the allowance source; a pasted token reaches the home once and is kept in Secrets.
A home without them refuses both requests, so an older home's window shows no pool box.
