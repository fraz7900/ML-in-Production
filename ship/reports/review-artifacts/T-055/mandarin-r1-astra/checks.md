# T-055 Mandarin, reviewer A

Run each command separately from projects/yaarian. All test runs used the reviewer B lock as assigned to reviewer A. Shared built once with npm run build:shared.

## Head

30 tests passed, then another 106 passed in five related files.

```
flock -w 7000 /tmp/yaarian-tests-b.lock npm test -w @yaarian/mobile -- --maxWorkers=2 --runTestsByPath __tests__/lookPeople.test.ts __tests__/practiceTexts.test.ts
flock -w 7000 /tmp/yaarian-tests-b.lock npm test -w @yaarian/mobile -- --maxWorkers=2 --runTestsByPath __tests__/profileSetup.test.ts __tests__/unfriendAskAgain.test.ts __tests__/unfriend.test.ts __tests__/question.test.ts __tests__/practiceAsk.test.ts
```

First command below initially exited 1 at test setup with connect EPERM 127.0.0.1:5433. The identical command with approved localhost access passed 4 selected tests, 83 skipped. The second command passed through the isolated test harness. The test database yaarian_mandarin_a_test remains.

```
flock -w 7000 /tmp/yaarian-tests-b.lock env -u REDIS_URL DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian YAARIAN_DB_TESTS=1 DEPLOY_ENV=test YAARIAN_TEST_DATABASE=yaarian_mandarin_a_test npm test -w @yaarian/backend -- --maxWorkers=2 src/backend.test.ts -t 'seeds 32 profiles|offers Chinese|authenticates discovery cursors|validates fixed intros'
flock -w 7000 /tmp/yaarian-tests-b.lock env -u REDIS_URL DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian YAARIAN_DB_TESTS=1 DEPLOY_ENV=test YAARIAN_TEST_DATABASE=yaarian_mandarin_a_test npx --no-install tsx ../../data/language-mandarin-review/pages.mts
```

A fresh seed includes three Mandarin speakers at positions 9, 18 and 27. With one new speaker, four pages of one distinct person matched, the Bengali-only profile did not, and changing the cursor filter was refused. Public profile reads and the Mandarin friend request passed. Existing seeded handles are left alone by ON CONFLICT DO NOTHING. e2e-consent-call takes the first catalogue entry, e2e-practice-app and e2e-practice-call use English. app-body-limit takes the first MAX_LANGUAGES entries. The app permits 200 catalogue entries and five selected languages.

## Text and staff report

```
flock -w 7000 /tmp/yaarian-tests-b.lock node --import tsx ../../data/language-mandarin-review/text.mts
flock -w 7000 /tmp/yaarian-tests-b.lock node --import tsx ../../data/language-mandarin-review/staff.mts
```

All nine languages and eight interests passed, including every pair of interests in the common line. The longest language intro was 60 characters and practice sentence 66. The display pattern uses Chinese alone for capitalisation and excludes the parenthetical from the regex. Chips wrap, the request and practice text can span lines, and standard push carries no sentence. Layout checked in code and shim tests only.

F-T-055-911 printed the following in the 80-column staff report renderer.

```
Interests and languages of the reported account:
│ music
│ en, zh
```

## Negative controls

Base modules are from 28ca1819d. The practice copy uses adjusted runtime import paths. Jest loads the base app names with the head server catalogue. Vitest loads the base catalogue. Both commands intentionally exit 1. The Jest run needs modulePaths for Babel when the modules are in review scratch.

```
flock -w 7000 /tmp/yaarian-tests-b.lock npm test -w @yaarian/mobile -- --maxWorkers=2 --modulePaths=../../node_modules --setupFilesAfterEnv=../../../../data/language-mandarin-review/use-base.js --runTestsByPath __tests__/lookPeople.test.ts __tests__/practiceTexts.test.ts
flock -w 7000 /tmp/yaarian-tests-b.lock env -u REDIS_URL DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian YAARIAN_DB_TESTS=1 DEPLOY_ENV=test YAARIAN_TEST_DATABASE=yaarian_mandarin_a_test npm test -w @yaarian/backend -- --maxWorkers=2 --config ../../../../data/language-mandarin-review/use-base.mjs src/backend.test.ts -t 'offers Chinese'
```

Jest had 27 passes and 3 expected failures. The practice name and discovery chip returned zh and the catalogue comparison found an undefined name. Vitest failed on the missing zh catalogue entry at backend.test.ts:494. The diff retains all previous assertions.

## Map

D-650 answer 109(a) and D-651 answer 110(a) on origin/ship-ledger match sections 2 and 6. No decision found on Arabic dialect or Punjabi script. The date matches the brief. Commits ce82f742f and 6db4e3651 already in the base and the unfriend tests support the section 4 change.
