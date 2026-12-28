# S6b1b Astra checks

Run each command separately from the worktree root with the scratch folder in the same place. Historical commands only. Use fresh log names for a replay. The two review databases have been dropped.

```bash
git switch --detach d86c7b89e8165ce04684ef58d571b1c5d5140e6b

mkdir -p data/t052-s6bb-a/

cd projects/yaarian/services/backend && env NODE_ENV=test DEPLOY_ENV=test node --input-type=module -e 'import {Client} from "pg"; const db=new Client({connectionString:"postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/postgres"});await db.connect();try {await db.query("CREATE DATABASE yaarian_t052s6bba_test")} finally {await db.end()}'

cd projects/yaarian && export NODE_ENV=test DEPLOY_ENV=test && npm run typecheck > ../../data/t052-s6bb-a/typecheck.log 2>&1 && npm run lint > ../../data/t052-s6bb-a/lint.log 2>&1

cd projects/yaarian/services/backend && flock -w 1500 /tmp/yaarian-tests-b.lock env DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian YAARIAN_TEST_DATABASE=yaarian_t052s6bba_test ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 src/safety/erase src/logging src/lock-sites*.test.ts > ../../../../data/t052-s6bb-a/suite.log 2>&1

cd projects/yaarian/services/backend && flock -w 1500 /tmp/yaarian-tests-b.lock env DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian YAARIAN_TEST_DATABASE=yaarian_t052s6bba_test ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --config ../../../../data/t052-s6bb-a/faults.mjs src/safety/erase/{last-step,last-step-finish,queue,loop-all,call-step}.test.ts -t 'takes only the row|code of another|friendships.account_b|in the second try too|moves the mark|stopped in the middle|further batches of consent|two loops at once|erase_late for a closed account|erase_late for a friend request|once room_provisioning' > ../../../../data/t052-s6bb-a/faults.log 2>&1

cd projects/yaarian/services/backend && flock -w 1500 /tmp/yaarian-tests-b.lock env DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian YAARIAN_TEST_DATABASE=yaarian_t052s6bba_test ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --config ../../../../data/t052-s6bb-a/probe.mjs src/safety/erase/loop-all.test.ts -t Astra > ../../../../data/t052-s6bb-a/probe.log 2>&1

env NODE_ENV=test DEPLOY_ENV=test node --input-type=module -e 'import {execFileSync} from "node:child_process";import {readFileSync} from "node:fs";import {stripTypeScriptTypes} from "node:module";import {runInNewContext} from "node:vm";import assert from "node:assert/strict";const file="projects/yaarian/services/backend/src/safety/erase/call-step.ts";const prefix=s=>s.slice(s.includes("const ROOM_WORK")?s.indexOf("const ROOM_WORK"):s.indexOf("const ready"),s.indexOf("const due ="));const ready=s=>runInNewContext(stripTypeScriptTypes(prefix(s))+"\nready"); const prior=ready(execFileSync("git",["show","cf54e45bb19a4022c61f72b0b3c443285bf66cb0:"+file],{encoding:"utf8"})); const now=ready(readFileSync(file,"utf8"));assert.equal(now,prior);console.log("identical",now)' > data/t052-s6bb-a/ready2.log 2>&1

cd projects/yaarian/services/backend && flock -w 1500 /tmp/yaarian-tests-b.lock env DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian YAARIAN_TEST_DATABASE=yaarian_t052s6bba_test ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --config ../../../../data/t052-s6bb-a/live.mjs src/safety/erase/loop-all.test.ts -t Astra > ../../../../data/t052-s6bb-a/live.log 2>&1

cd projects/yaarian/services/backend && flock -w 1500 /tmp/yaarian-tests-b.lock env DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian YAARIAN_TEST_DATABASE=yaarian_t052s6bba_test ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --config ../../../../data/t052-s6bb-a/probe.mjs src/safety/erase/loop-all.test.ts -t 'Astra (?!close under real)' > ../../../../data/t052-s6bb-a/probe2.log 2>&1

cd projects/yaarian/services/backend && flock -w 1500 /tmp/yaarian-tests-b.lock env DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian YAARIAN_TEST_DATABASE=yaarian_t052s6bba_test ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --config ../../../../data/t052-s6bb-a/probe.mjs src/safety/erase/loop-all.test.ts -t 'Astra (?!close under real|stop at each)' > ../../../../data/t052-s6bb-a/controls.log 2>&1

cd projects/yaarian/services/backend && env NODE_ENV=test DEPLOY_ENV=test node --input-type=module -e 'import {Client} from "pg"; const db=new Client({connectionString:"postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/postgres"});await db.connect();try {await db.query("DROP DATABASE IF EXISTS yaarian_t052s6bba_guard_test");await db.query("DROP DATABASE yaarian_t052s6bba_test");console.log((await db.query("SELECT count(*) FROM pg_database WHERE datname=ANY($1)",[["yaarian_t052s6bba_test","yaarian_t052s6bba_guard_test"]])).rows)} finally {await db.end()}'
```

The first Git switch needed sandbox escalation for index.lock. The first SQL comparison (ready.log) hit spawnSync git EPERM and passed on escalation (ready2.log). No dcg block or permission refusal.

The probe config adds tests to the existing suite in memory. The first run recorded both shutdown failures and three invalid scratch fixtures (short practice IDs and reused call references). The second used corrected fixtures, omitted the long wait and still had one incorrect expectation about retry. The final controls run split the failing and recovered ticks and passed 9/9. The saved probe.txt contains the corrected controls and both unchanged shutdown tests. The independent live case uses live.mjs and live.txt alone. The faults config scopes each injected change to one test or test family. No later run used it.
