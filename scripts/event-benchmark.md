# Offline event benchmark

Run from the repository root with Node. Keep research files in a private directory outside the repository. This command never starts the studio, reads a database, fetches media, or writes clip edits.

```sh
node scripts/event-benchmark.cjs manifest.json FROZEN_SHA256 decisions.json > result.json
node --test test/event-benchmark.test.js
```

Record the SHA-256 of the exact manifest bytes before the operator runs the selector. Supply that independent receipt as the second argument. Retain the selector revision, settings, decision digest and provenance separately. A digest checks that the file stayed the same. It cannot establish whether a reviewer saw the output in advance.

The manifest contains a mode of `design` or `holdout` and an array of windows. For a holdout, also provide full development windows in `design` and a list of prior identities in `exposed`, including excluded, paired and reserved records. Each identity can contain creator, source, recording, fingerprint and events with IDs. Resolve alternative broadcaster names, reposts and different angles of the same event to canonical identifiers in advance. The guard checks supplied identifiers, normalizes simple creator spelling differences and rejects overlap. It cannot discover an unknown alias or an incorrectly declared source.

A window uses local seconds relative to its start. The offset is measured in the original recording clock. The fingerprint identifies the fixed input passage. Each event ID is global, including across alternative edits. Give the primary action, payoff and latest necessary response distinct roles even if two timestamps coincide. Bands are the acceptable intervals for opening and closing cuts.

```json
{"mode":"design","windows":[
 {"id":"a","creator":"creator-1","source":"file-1","recording":"broadcast-1","offset":72,"seconds":30,
  "fingerprint":"fixture-a","controls":[[0,4]],"events":[
   {"id":"e1","priority":"major","range":[5,24],"startBand":[4.8,5.1],"stopBand":[23.9,24.2],
    "cue":5.2,"action":12,"payoff":18,"lastResponse":23.7}
  ]}
]}
```

A holdout requires explicit true values for unseen, original and screened on every window. Include at least one event and one fully negative passage. Mark only known negative intervals as controls. Leave uncertain material out of controls. Freeze the independent review before making predictions.

Decisions must be a complete array with one record per window. Rank picks in descending preference. Use the same input fingerprint. Proposals are contiguous intervals and may include a rejection reason. Omit proposals when tracing failed. An empty array records a successful run with zero proposals. Mark incomplete runs with a status other than done. Technical errors produce a nonzero process exit. Never use a partial report to qualify a release.

```json
[{"id":"a","fingerprint":"fixture-a","status":"done","proposals":[{"start":2,"end":25}],"picks":[{"segments":[[5,12],[12,24]]}]}]
```

Use either start and end, or ordered segments as shown, for each pick. Only touching cuts in the same source order merge. An event spanning a real gap cannot earn continuous coverage. Score at most the first three picks, count each event once, and keep repeated hits separately. Coverage tests temporal containment. Alignment additionally tests both edit bands. Neither is an editorial verdict. A control midpoint flag needs review because a valid event may extend into a control. Tightest enclosing spans explain why broad alternatives fail and must never be treated as blind predictions.
