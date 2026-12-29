# T-056 J3 fix 1, head 5796c1b267aafa4c14940eb01e24e4f6dded9045 (reviewed head aae1364063278f1a36887f09bdbc394c5b1e142c)

Faults are planted in memory by `faults.config.mjs` (FAULT=names, OLD=1 gives the reviewed head's test files); it runs
from `data/<folder>/` of a worktree.

| Id | Repair | Fault | Old test | New test | Message (new) |
|---|---|---|---|---|---|
| 712 | lower limit 250; start unchanged | none; the test 200 times, `many,slow900` | red, 9 of 200 | 0 of 200 red, plain and with 900 ms | old: `expected 298.77 to be greater than 300` |
| 721 | `50 < ttl <= 60` | `window10`, `window30`, `window3600` | green at 10 and 30 (3600 was red before) | red at all three | `expected false to be true` |
| 722 | status, then the text compared as true or false | `wrong404` | red, prints the marker | red, marker in no line | `expected false to be true` |
| 723 | each connection noted as it is got | `partialOld` / `partialNew` | red after 15.2 s, then `Hook timed out` | red after 0.2 s, no hook time-out | `probe checkout` |
| 725 = 710 | the two gates come from `gated()` | `brkSave` | 5.2 s and 5.1 s | 0.1 s and 0.07 s | `probe save`, `probe total` |
| 724 | one sentence on `reach` | | | | |
| 720 | **none**, see below | `split` / `later` | | 1.4 s red (3 sums for 2), **2.4 s still green** | |

## 720: why nothing is changed
In `files/receive.ts`, between the key's answer and joining the sum nothing is waited for:

    122    const known = await still(one(pool, "SELECT 1 FROM files WHERE owner_id = $1 AND kind = $2 AND upload_key = $3",
    123      [owner, kind.name, key]));
    124    if (known) return session;
    126    let hint, total;
    127    do {
    128      hint = stored();
    129      total = await still(hint.value);

`one` resolving and `still` going on are microtasks, which the test's `setImmediate` drains. `stored` and the promise it
gives are inside `createReceiver`: a caller that joins it does nothing that the test can see until the sum settles. The
reviewer's fault puts a wait after the pool's answer, where only the product could report it. To see it from the test's
side would need a hook in the product, or a trick on `performance.now` or `Promise.prototype.then`.

## Other points of the brief
- Lower limits of time in `receive.test.ts`: the one of 712 is the only one (the other limits are upper ones).
- The stage limit of "goes no further" stays at 4 s: with 3.5 s a sign-in 1.5 s slower would leave less than 2 s.
- The whole of `receive.test.ts`: 65/65 with 900 ms and with 1.5 s added (`slow900.log`, `slow1500.log`).
- `j3-build/table.md` again: `f660`, `f661`, `split` (662), `window3600`, `asQuestion`, `noKind`, `readTrue` each red
  (`window3600-new.log` for the hour); `breakWhileHeld` 4 broken cases red, 61 pass, no hook time-out.
- Listed files without a fault: 13 files, 294/294. Typecheck and lint exit 0. The full run was not run.
