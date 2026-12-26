# S review of 27db3829ac580eaf7a052962ecf2da227924b48d

Run from the review worktree root with the installed packages, shared build, local services and no yaarian_k3ms_test database. Each command creates and drops that full database on 127.0.0.1. One worker, no file parallelism, Vitest file cache off. Each log gives the test status even when the wrapper succeeds. Use the assertions in each log. The scripts expect some red tests.

    node --import ./projects/yaarian/node_modules/tsx/dist/loader.mjs data/k3m-s/replay.mjs old
    node --import ./projects/yaarian/node_modules/tsx/dist/loader.mjs data/k3m-s/replay.mjs faults
    node --import ./projects/yaarian/node_modules/tsx/dist/loader.mjs data/k3m-s/replay.mjs tty own/terminal
    node --import ./projects/yaarian/node_modules/tsx/dist/loader.mjs data/k3m-s/replay.mjs compare

The old run uses K3l notice, screen, route and pause probes. The only test expectation adapted was the replacement prompt on a changed width. The two 753 faults use the new helper name where needed. Test kits and tmux names use the S suffix for this round.

Faults runs the clean K3m rule and sorting tests, then one file per fault. See replay.mjs for file selection, new.mjs for earlyCode and rawRepeat, mutations.mjs for independent faults. Vite transforms only in memory. The module appends its mark to marks.txt when evaluated. A green result refers only to the named suite.

Review.log is the first exploratory run. Use only own/terminal there. The loops part was superseded by head.log and base.log after isolating each case and matching both query formats at COMMIT. The compare command also runs the identity assertion against wrongPage in distinguish.log. The comparison uses git show to load the K3l modules in memory and prints which ones ran. It covers menu behavior only. Terminal probes use private tmux sockets and the real head command.

