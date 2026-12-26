# S review at db08f5f1a3592a8e8bf1f9a997ad06f90aace91b

Keep this directory at data/k3l-s below the worktree root with the shared build and the existing locked packages. Run from the root with local test services available and yaarian_k3ls_test absent. Each command uses one worker and creates and drops that exact database on 127.0.0.1. Terminal tests use private sockets. Commands overwrite their named logs. Inspect individual assertions in those logs, as the runner prints Vitest status and can succeed with expected red tests. No setup script is needed for the saved directory.

    node --import ./projects/yaarian/node_modules/tsx/dist/loader.mjs data/k3l-s/replay.mjs old extra,own/redraw,state,own/final
    node --import ./projects/yaarian/node_modules/tsx/dist/loader.mjs data/k3l-s/replay.mjs tty own/route,own/pause
    node --import ./projects/yaarian/node_modules/tsx/dist/loader.mjs data/k3l-s/replay.mjs screens screen
    node --import ./projects/yaarian/node_modules/tsx/dist/loader.mjs data/k3l-s/replay.mjs notice notice

old.log covers the eleven original cases. tty.log covers real stops, changed widths, a read held at a database lock, re-registration and Ctrl-C. The three same-width checks are soft assertions before a successful refresh. screens.log supersedes screen.log, whose first fixture tried to PUT an invalid empty string. The corrected case uses the other staff member's emptyBio. The decline case adds a second same-pair report and deletes via the app while the question stands. notice.log uses PUT, real emptyBio and optionally a thrown error after a real COMMIT. It checks the report immediately after Enter.

    node --import ./projects/yaarian/node_modules/tsx/dist/loader.mjs data/k3l-s/batch.mjs 0
    node --import ./projects/yaarian/node_modules/tsx/dist/loader.mjs data/k3l-s/batch.mjs 1
    node --import ./projects/yaarian/node_modules/tsx/dist/loader.mjs data/k3l-s/batch.mjs 2

Group 0 is the five original 742 and 391 faults from plants.mjs. Groups 1 and 2 run eight independent faults in new.mjs and repeat wrongKind against the old wording on both sides of the assertion. They also run screen and the focused baseline. The Vite transform edits only the loaded module and appends to marks.txt. fsModuleCache is false. Green applies only to the selected tests. See each fault's log for the test and exact failure. Code-display faults are synthetic, with no evidence of repeated printing in ordinary issuance on the unmodified head.
