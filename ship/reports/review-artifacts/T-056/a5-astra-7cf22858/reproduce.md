# T-056 A5 delta, Astra
Head 7cf228585c19bf1a8c6080755f717002936e9867

Use the built worktree and copy review.config.mjs and cases.ts together into data/t056-a5r2-a/. Use a fresh isolated test database reserved for this run. From projects/yaarian/services/backend, set NODE_ENV=test, DEPLOY_ENV=test and ASTRA_MODE=fault. Set DATABASE_URL to the local development URL on 127.0.0.1 port 5433 and YAARIAN_TEST_DATABASE to the reserved test name. Run the following with those variables exported.

```bash
flock -w 7000 /tmp/yaarian-tests-a.lock env DATABASE_URL="$DATABASE_URL" YAARIAN_TEST_DATABASE="$YAARIAN_TEST_DATABASE" ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 src/files-switch.test.ts src/files-off.test.ts src/safety/erase/files-ground.test.ts --config ../../../../data/t056-a5r2-a/review.config.mjs -t 'is used by nobody|opens no connection for files|leaves no half file|is made with three|refuses a limit|takes the largest safe' --reporter verbose
```

Expect exit 1. Look for runtime LOADED marks and assertion details in fault.log.
330 uses pid-error. The test-only teardown counts unreleased clients, starts pool shutdown, then releases leaked clients to let shutdown complete before asserting zero.
331 compares named-skip-now and named-skip-prior. Only the name in the fixture differs. suppress-files-log checks the generic listener and wrong-real-name checks the app-created name.
Use ASTRA_MODE=control with the filter 'ASTRA|is used by nobody|opens no connection for files|leaves no half file|is made with three' for the passing comparisons in control2.log.
