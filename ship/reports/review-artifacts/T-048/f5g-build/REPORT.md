# F5g, the builder's report (Sol 977d3e5e, codex-work), a claim

Head `d8b6aeadc626bc7d3624d8e2e000c987ff70729b`, pushed. Commits: `8ddaa6a0` tests (31 red, 22 green on the start code), `93267152` test 701 gets `unseen = true` (green on the start code and with the repair), `d8b6aead` the repair (53 of 53 green).
Whole app suite outside the sandbox: 288 suites, 4,143 passed, 10 todo, none failed; typecheck and lint pass. One shard logged a delayed-exit warning and ended with code 0.
Two uncovered 204s: the start code thanked twice without words, once with words; now once in both. First 204 under a cover: two thanks, as settled.
`CallLayer.tsx` gives receipts of Blocks only (builder's check of my reason for test 701).

Planted faults, one by one, cache off, each marked as loaded. All in `src/ui/ReportPanel.tsx`; the first three replace the condition `!showingBlockConfirmation.current && pendingReportKey.current === keyOf(request)`:

| Name | Change | What failed |
|---|---|---|
| noWordlessClaim | `false` | the first receipt must be thanked in the form |
| claimAnyWordless | only `!showingBlockConfirmation.current` | a receipt for another reason must wait until the form is left |
| noBlockConfirmationGuard | only the `pendingReportKey` half | the thanks must wait until the confirmation is left |
| thankInherited | `thank = true;` in the catch | one covered receipt, one thanks |
| inheritedStaysOpen | form closes only `if (thank && ...)` | the reopened profile form must close |
| ownSilent | `finish` never says the thanks | an own 204 must say thanks |
| spokenOnlyFree | from `../f5f-o/faults.js` | iOS says it once across a cover (796) |

The builder had already removed its scratch when I went to copy it: its scripts are not kept. I read `fault-transform.cjs` and `run-faults.cjs` before they ran; the table's changes are from there.
Not run: device, server suite, repo-wide check.
