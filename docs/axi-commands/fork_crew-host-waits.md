# A command in a crew host

The launcher waits 120 seconds for its answer, or as many as `INFINITARY_AXI_MAX_TIME` says.
Only a crew host's shell carries that variable, set to a day, so a command there waits for an app that is being replaced (`docs/helper/fork_crew-host.md`).
The minute after which a command that has not answered is given up stands still there while no app is on the link ("Limits that stand still", same page).
