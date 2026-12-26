## T-053 K2f: a lift never saves a live call; no suspension starts after its own end

Base: K3b2 (`34376f07`). No migration, no change in `packages/shared`, no package.

| Finding | What holds now | Test (`staff/lift-and-end.test.ts`) | Deliberate faults |
|---|---|---|---|
| F-T-053-401 (BLOCKER) | `lift` refuses with `call_ending` while a call of the person is live (ringing or accepted, any kind). Nothing is stored and no log line is written. The command says to try again in a few seconds and that the server must be running. `calls/must-end.ts` is unchanged. | suspend and ban with the call's row held; a ringing friend call | lift-ignores-calls, lift-ignores-ringing, lift-ignores-accepted, lift-only-as-caller, lift-only-as-callee, no-call-words |
| F-T-053-402 (MAJOR) | The end is judged again by the database's clock after the last write. If it is over, everything is rolled back and the answer is `bad_end`. | the account row held past the end | end-not-rechecked, rollback-as-not-stored |
| Point 3 | The header of `decide.ts` and the confirmation screen say that it looks like a block only while it lasts. | none (words) | none |

The two red tests are the first commit. 8 faults, each loaded and red.

### The brief's questions
- **Can a call begin or be accepted between the read and the commit?** No. Creating and accepting a call take the account key A shared (`lockPairKeys`), and `lift` holds it exclusive until COMMIT.
- **The same hole where a lift closes a deleted account?** No: `closed` stays, so the cause for the pass stays. The refusal applies there too.
- **A live call the pass never ends?** None found: the pass lists every live call of an account that is not active. It needs the server to be running, and a call row held by another writer is tried again in the next pass.

### Results
At `032823a1`: staff, calls and lock scans 877 passed (before a one-word type repair in the new test); typecheck, lint and `check.sh` pass; full backend suite 2976 passed, 10 skipped (205 files, 1 skipped, 781 s). 124 changed lines.

### Limits
- Between the second clock check and the COMMIT the end can still pass, by the time the COMMIT takes.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
