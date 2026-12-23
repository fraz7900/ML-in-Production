# T-039 S4.1 and S4.2a review probes

Run from `projects/yaarian/apps/mobile` at ca5c53a46459a59b5a09ed57b379ed4a2047472d. The command assumes the supplied worktree and scratch paths.

```
../../node_modules/.bin/jest --runInBand --no-cache --cacheDirectory=/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-201-review-opus/data/s4-1-2a-astra-r1/cache --roots /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-201-review-opus/projects/yaarian/apps/mobile /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-201-review-opus/data/s4-1-2a-astra-r1 --modulePaths /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-201-review-opus/projects/yaarian/apps/mobile/../../node_modules --runTestsByPath /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-201-review-opus/data/s4-1-2a-astra-r1/entry.test.ts /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-201-review-opus/data/s4-1-2a-astra-r1/pair.test.ts /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-201-review-opus/data/s4-1-2a-astra-r1/call.test.ts
```

The two fixtures adapt the same-head mobile pairing and call tests. The entry probe uses the mobile copy of React and the repository hook shim. No phone, server or network needed.

Expected on the reviewed code

- 1081 fails in entry.test.ts and pair.test.ts. The entry test checks what AppRoot receives. The resolver example shows why the default client configuration is insufficient by itself. Keep the ordinary app configurable.
- 1082, 1083 and 1084 fail once each in pair.test.ts.
- 1141 fails twice in call.test.ts.
- The remaining seven probes describe current behaviour, including the limitations in 1085, 1142 and 1143. The screen cleanup probe stops the panel, then closes the session. It does not unmount an Android root.
- The separate Metro graph helper stopped with spawnSync EPERM, errno -1. No graph result.
