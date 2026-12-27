# K3p, the builder's report (Sol 4a412ff2, codex-academic), a claim

Head `aff002ca572fce5f6dc29f2fa9e55d3982492585`, pushed. Red commit `4835631f`: four intended failures, five passes. Green: the same nine tests; staff and lock run 964 passed; lock scan alone 467 passed; typecheck and lint pass.

| Planted fault | Loaded | What failed |
|---|---|---|
| Notice omitted in `lostPhone` | yes | "Type code" and "Type close": zero copies instead of one |
| Notice omitted in `inviteCode` | yes | "Type new": zero copies instead of one |
| No clear | yes | both 790 cases: two copies instead of one |
| `swallowFailed` | yes | test 792: zero copies of the warning instead of one |

The builder removed its own scratch, so its fault script is not kept here. Not run: repo-wide gate, whole server suite, CI.
