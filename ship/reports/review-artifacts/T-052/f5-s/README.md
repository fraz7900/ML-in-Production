# Astra S at 2763e844

Keep the folder under data/f5-s in the review worktree. The cache directory is disposable and need not be copied. The inputs are the installed dependencies, shared build and checkout at the reviewed head. Run one command at a time.

From repository root, run `python3 data/f5-s/series.py test type probe base faults`. Each run is serial. See touched.log, type.log, probe.log, base.log and the individual fault logs. The base control substitutes the 12 changed product files from 652270b8 in memory using faulty.js. prepare.py captured those files and assembled probe.test.ts from the current F5 helpers and extra.ts. The base lacks the new warning and LateReportThanks, so use base only to compare behaviours present on both heads. The fault table is faults.log. A zero means the fault survived the three touched suites. Each log includes the transform marker.

From projects/yaarian/apps/mobile, unchanged reproductions (old.log) and extra cases (more.log) run as follows.

```sh
../../node_modules/.bin/jest --config ../../../../data/f5-s/jest.config.js --runInBand --no-cache --forceExit --testTimeout=90000 'f5-s/(draft|q/(empty|once|friends|real|o_(landing|report|profile|more)|n_.*)|o/(lift|session|remount)).test'
../../node_modules/.bin/jest --config ../../../../data/f5-s/jest.config.js --runInBand --no-cache --forceExit --testTimeout=90000 --verbose 'f5-s/more.test'
```

Use old.log for the original rows. Disregard replay.log from the initial unresolved harness imports. jest.config.js maps the older worktree imports to this head. verbose.log has extra diagnostic output for the original rows. Its initial Android helper was incomplete, corrected in more.test.ts and rerun in more.log. check.log records the source comparison, exact wording and gates. No physical devices or running backend were used.

