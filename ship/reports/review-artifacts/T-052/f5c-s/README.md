# Astra S, F5b + F5c, round 2

Base 2763e844858103471bc875ec55d253e3600b8046. Head 881de50994e081d73cc659ce3747d61458092f6f. Keep the folder at data/f5c-s for replay. From projects/yaarian/apps/mobile after building shared, use one worker.

```
node ../../node_modules/jest/bin/jest.js --config ../../../../data/f5c-s/jest.config.js --runInBand --no-cache --forceExit --testTimeout=55000 'f5c-s/(orders|live|dual|profile)\.test'
```

The failing retry sequences in orders and live are 760. For comparison prefix the command with FAULT=base (loads the five original product files in base/). With two actual successes the base merges them. With a 500 or timeout following one actual success the head repeats it. The two changed-words failures in orders are 761 on both revisions. The live probe observes empty-to-filled transitions on the live Notice via a layout effect. All phones and HTTP replies are simulated.

For 762 use FAULT=snapshotSkip with profile.test alone, then compare with profile.log and snapshotSkip.log. For 700 use FAULT=m11_onlyUnseen with q2.test and compare m11full.log and control.log. These old probes print discrepancies. The all-green Jest summary alone does not evaluate them. marks.txt records in-memory source substitutions. From the root, bash data/f5c-s/batch.sh followed by one fault name runs both touched tests against that fault. Names and substitutions are in faults.js, o/faults.js and s/faults.js.

The original F5 and F5b cases are in s/, o/ and q*.test.ts. Use log-replay2.txt and isolate.log (T3 and M5 use cumulative spy counts in the combined run), control.log and finalControls.log. Four unrelated backlog assertions remain red in s/probe. P2 uses a provider closing over the original boolean. dual.test.ts checks the same order with the real Underneath. See live.log. The first two subprocess attempts yielded no test data. m11.log hit Jest's default timeout and was replaced by m11full.log with a longer limit. Ignore cache/ when copying.
