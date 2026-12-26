# Astra S at 90322c2338daca496fe63e0ccc4a209561814c7a

Keep this folder at data/k3r-s in an isolated worktree with the locked packages and shared build. Use the local test services at 127.0.0.1 and an absent yaarian_k3rs_test. Each runner creates and drops that named database. Run from the worktree root, one command at a time. Replays overwrite logs. The runner reports each Vitest exit in stdout. Inspect the named logs for assertions.

## New cases

    node --import ./projects/yaarian/node_modules/tsx/dist/loader.mjs data/k3r-s/replay.mjs redraw extra,own/redraw
    node --import ./projects/yaarian/node_modules/tsx/dist/loader.mjs data/k3r-s/remaining.mjs state
    node --import ./projects/yaarian/node_modules/tsx/dist/loader.mjs data/k3r-s/replay.mjs cuts own/cut

In redraw.log the four failures are expected on this head. The delete test uses real profile PUTs, a report, DELETE and a tmux resize. The retained copy and subsequent profile text are distinct. The reflow case uses an invalid menu choice after an ordinary shrink, then stops and resumes at that width. The stand-in terminal isolates plain Enter and a separate stale account race. extra.log was an earlier exploratory run in which the current and kept bio happened to match. Use redraw.log for the distinct texts. The cut cases are in extra.log. In state.log look for two failures, stale status and the Ctrl-C route. headtty.log covers the 16 K3k terminal tests.

## Old cases

    node --import ./projects/yaarian/node_modules/tsx/dist/loader.mjs data/k3r-s/replay.mjs prior fresh,ack,own/truth,own/races
    node --import ./projects/yaarian/node_modules/tsx/dist/loader.mjs data/k3r-s/replay.mjs oldtty c/hold,c/resume
    node --import ./projects/yaarian/node_modules/tsx/dist/loader.mjs data/k3r-s/replay.mjs opusTTY own/tty -t "^(A |B |J |I )"

The first batch can also be split by file. Its only red case renames the same closed account directly with SQL. That is different from the supported registration path and the account id stays unchanged. ack is the corrected COMMIT wrapper from round 1 and includes the realistic handle reuse. Socket names are private. prepare.mjs documents the original copy step. Do not rerun it over this folder as it initializes results.

## Faults

    node --import ./projects/yaarian/node_modules/tsx/dist/loader.mjs data/k3r-s/batch.mjs 0 12
    node --import ./projects/yaarian/node_modules/tsx/dist/loader.mjs data/k3r-s/batch.mjs 12 25
    node --import ./projects/yaarian/node_modules/tsx/dist/loader.mjs data/k3r-s/batch.mjs 25 37
    node --import ./projects/yaarian/node_modules/tsx/dist/loader.mjs data/k3r-s/remaining.mjs faults
    node --import ./projects/yaarian/node_modules/tsx/dist/loader.mjs data/k3r-s/batch.mjs 47 62
    node --import ./projects/yaarian/node_modules/tsx/dist/loader.mjs data/k3r-s/remaining.mjs child
    node data/k3r-s/table.mjs

Each run uses one worker and fsModuleCache false. Each fault is loaded separately and appends to marks.txt from the altered module. The main module is loaded by a tmux child using child.mjs. mutations.tsv identifies the first red test or the filter for a green run. The first three mutants originally ran against all 49 repro tests before narrowing the filters for time. Green applies only to the selected tests. In particular the older K3i test checks 14 days. falseOwner originally hit the first matching string which now belongs to closedMeanwhile. ownerOnAccount is the corrected replay of the old fault. found-oldest is equivalent under the accounts_handle unique index. Matching edits were adapted for the changed signatures. The old sticky-kept-at-idle edit no longer applies because running now clears the notice.
