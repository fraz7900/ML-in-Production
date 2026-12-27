# K3p Astra S at aff002ca572fce5f6dc29f2fa9e55d3982492585

Run from the detached root with Node 24, existing dependencies, local services and tmux. Each batch requires yaarian_k3ps_test absent, creates it on 127.0.0.1 and drops it by full name in finally. All three drops completed. One worker, sequential jobs, fsModuleCache false. Check individual logs and marks.txt as the runner continues after assertions.

```sh
TSX_DISABLE_CACHE=1 node --import ./projects/yaarian/node_modules/tsx/dist/loader.mjs data/k3p-s/runner.mjs terminal:tty 'routes:routes:780 follow|780 committed' code:code clean::::k3p-notice 'old::790|792|450::k3o-once' 'kept::780|781|785' swallow::792:swallowFailed:k3o-once short::'Type code':shortAdvice:k3p-notice double::'Type new':doubleNew:k3p-notice
TSX_DISABLE_CACHE=1 node --import ./projects/yaarian/node_modules/tsx/dist/loader.mjs data/k3p-s/runner.mjs split:split:'780 committed' exits:exits fresh:fresh:head comparison:fresh:delta
TSX_DISABLE_CACHE=1 node --import ./projects/yaarian/node_modules/tsx/dist/loader.mjs data/k3p-s/runner.mjs minute::'Type code':repeatMinute:k3p-notice counted:split:'780 committed':repeatMinute
```

The seven saved tty cases pass. Only paths, database guard and private k3ps_ socket changed for replay. The session adds a separate delta mode. before.mts is the older saved control. delta.mts is the ad5d066c menu with imports redirected and a load mark. comparison fails on both resumed Type new pages there. fresh passes on the head. The tracked terminal test runs with the socket prefix changed in memory.

routes has one obsolete p[0] assertion at line 97. The clear moves Type code to p[1]. split checks that page and all four counts across three pages. exits checks 13 cases via each entry. clean, old, kept and code pass.

swallowFailed breaks 792. shortAdvice and doubleNew break 840 on code and new respectively. For F-T-053-845, repeatMinute passes the new Type code test in minute.log but fails the independent check in counted.log. Both loads are marked. GitHub CI not verified.
