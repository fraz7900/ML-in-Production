# T-039 second-round probes at 34b097c3

Run each command separately from `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-201-review-opus/projects/yaarian/apps/mobile`. Both use the first 113 lines of the checked-in two-phone call test with imports adjusted for scratch. The controller and runtime are real. The server, native media and clock are simulated. The controls probe uses the mobile React hook shim.

```
/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-201-review-opus/projects/yaarian/node_modules/.bin/jest --runInBand --no-cache --cacheDirectory=/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-201-review-opus/data/phone-screens-astra-r2/cache --silent --forceExit --roots /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-201-review-opus/projects/yaarian/apps/mobile /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-201-review-opus/data/phone-screens-astra-r2 --modulePaths /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-201-review-opus/projects/yaarian/node_modules --runTestsByPath /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-201-review-opus/data/phone-screens-astra-r2/review.test.ts /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-201-review-opus/projects/yaarian/apps/mobile/__tests__/t039-s4-2b-report.test.ts
```

Seven failures reproduce 1141, 1144 and 1261–1265. The four checked-in report tests pass.

```
/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-201-review-opus/projects/yaarian/node_modules/.bin/jest --runInBand --no-cache --cacheDirectory=/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-201-review-opus/data/phone-screens-astra-r2/cache --silent --forceExit --roots /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-201-review-opus/projects/yaarian/apps/mobile /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-201-review-opus/data/phone-screens-astra-r2 --modulePaths /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-201-review-opus/projects/yaarian/node_modules --runTestsByPath /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-201-review-opus/data/phone-screens-astra-r2/controls.test.ts /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-201-review-opus/projects/yaarian/apps/mobile/__tests__/privacy.test.ts
```

1266 fails with no hearing button at 250 seconds. The live microphone track test for 1143 and both privacy tests pass. For 1267 see the checked-in 1081 wiring assertion which explicitly expects an address.
