# T-051 H10 and H12a, fix passes after the server review (F-T-051-71, 81 to 84)

Results in the main checkout: `data/reviews/t051-h12a-opus-r1.json` (FAIL, one MAJOR), `t051-h10-opus-r1.json` (PASS, four MINOR); probes in `ship/reports/review-artifacts/T-051/h10-opus-r1/`. The first commit of each pass: the reproduction as a red test. Commands, checks and the way to finish as in `h10-brief.md` and `h12-brief.md`; no full suite, except where it stands here.

## A. H12a, builder of H12a, same branch, on top of `811a3015`
**71 (MAJOR):** with the setting on, a refused request that wants an upgrade (WebSocket) keeps its socket for good, past every limit, and the server no longer stops. `f71.probe.test.ts` is the reproduction.
1. The refusal ends such a connection once the answer is out. The reviewer's one line works; look first whether a request to a path that takes no upgrade, or a refused one of another hook (the rate limits, admission, a 404 with an upgrade), has the same trap TODAY without the setting. If so, one place for all of them is better than one line here: tell me before you build it.
2. Tests that stay in the suite: many refused upgrades leave no socket; `app.close()` ends soon after one; a client that never reads the answer or never closes its side is let go too; an ordinary refused request on a kept-alive connection stays usable.
3. The full backend suite once, when no other full suite runs.

## B. H10, builder of H10, same branch, on top of `5e8378fe`
1. **82 and 81 together: a code that is used is DELETED**, in the registration's own transaction, instead of being marked. Then nothing in the database leads from a code to an account, and a used code is simply unknown, which is the same answer already. `used_at` leaves migration 036 (it is on no server yet). The one statement returns whether the code is still good AFTER a wait (the clock of the database); if not, 403 and everything rolls back. A registration that fails gives the code back, as now. README and text say it.
2. **83:** the scan refuses the word `invitations` in any SQL text outside `auth/invitations.ts`, however it is written.
3. **84:** the three missing tests, each red with the reviewer's fault: the time of the claim, not of the start; the same 403 for a code of any length up to what the server takes as a header; a suspended and a banned phone with a GOOD code get `suspended`, and the code stays unused.
4. Merge `67f35029` (the contract's repair, plain merge), `npm run build:shared`.
5. The full backend suite once, when no other full suite runs.
