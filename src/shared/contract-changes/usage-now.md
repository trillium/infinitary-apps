A new request, `inf:usage:now`, answers how many crewmates work now and, for each inference account, its newest call: when, the model, the task and the computer, with its calls in 24 hours, the crewmates working on it now and the percent of each allowance window used (`usageNowSchema`).
Two new requests read and set whether it is served, `inf:connector:usage:get` and `inf:connector:usage:set`, each answering `{ on }`; with the switch off `inf:usage:now` is refused.
A window whose home lacks them is refused all three and shows no Serve crew and account use row.
