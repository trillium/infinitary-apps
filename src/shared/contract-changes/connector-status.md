Two new requests read and set whether connected programs may read the first mate's status: `inf:connector:status:get` and `inf:connector:status:set`, each answering `{ on }`.
A window whose home lacks them is refused both, and shows no Let programs read the first mate's status row.
The connector's `first_mate_status` tool reads only `inf:observe:detail` of the first mate, which the home already answers.
