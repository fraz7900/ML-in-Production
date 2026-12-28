# Astra A5 at 3e5c3945fd132d09a01ab0f2a461fa2c3d361107

Use a fresh scratch directory data/t056-a5-a with the three files cases.ts, faults.config.mjs and overlap.config.mjs from here. Start in projects/yaarian/services/backend. The shared package must already be built. Use the test server on 5433 and the assigned isolated database. Run separately under the queue lock. Both commands are expected to fail.

```sh
flock -w 5000 /tmp/yaarian-tests-a.lock env DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian YAARIAN_TEST_DATABASE=yaarian_t056a5a_test ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 src/files-switch.test.ts src/files-off.test.ts --config ../../../../data/t056-a5-a/overlap.config.mjs -t 'is used by nobody|opens no connection for files' --reporter verbose
flock -w 5000 /tmp/yaarian-tests-a.lock env DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian YAARIAN_TEST_DATABASE=yaarian_t056a5a_test ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 src/files-switch.test.ts src/files-off.test.ts src/staff/read-shape.test.ts src/safety/erase/files-ground.test.ts --config ../../../../data/t056-a5-a/faults.config.mjs -t '^(?!.*(the start of the real program|lets the staff command)).*$' --reporter verbose
```

- 260. Project extra appends cases.ts to files-switch.test.ts without modifying production code. Both fractional settings returned starts instead of startup_failed. fraction.test.ts is a standalone extraction for the fix pass.
- 261. Overlap only stretches the interval between observations. HELD and OBSERVED both reported PID 176603. The off test failed its negative assertion for yaarian_files.
- 262. Projects options and v3 introduce JPEG routes. PROBE options reported 200. PROBE v3 reported 404 in the default build, then the enabled control got 200 instead of 415. Both original route tests passed.
- 263. Project object logged CATCHALL true for a picture object. The exact keys and old checks passed.
- 264. Project decoy logs START second AFTER third for both endings. Both original races passed.
- 265. Inspect the two readConfig inputs in src/safety/erase/app-wiring.test.ts and the fallback in src/config.ts. No additional access to the default database is needed.
