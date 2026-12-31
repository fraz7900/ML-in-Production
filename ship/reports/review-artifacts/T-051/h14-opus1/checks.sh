#!/usr/bin/env bash
# app.test.ts with my own database name, typecheck of the backend and eslint on the test file, side by side.
root=/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-205-review-opus
cd "$root/projects/yaarian/services/backend" || exit 1
YAARIAN_TEST_DATABASE=yaarian_h14_rev_o_test npx --no-install vitest run src/app.test.ts >"$root/data/h14-review/test.log" 2>&1 & one=$!
npx --no-install tsc --noEmit -p tsconfig.json >"$root/data/h14-review/typecheck.log" 2>&1 & two=$!
(cd "$root/projects/yaarian" && npx --no-install eslint services/backend/src/app.test.ts) >"$root/data/h14-review/eslint.log" 2>&1 & three=$!
wait "$one"; echo "app.test.ts: exit $?"
wait "$two"; echo "typecheck: exit $?"
wait "$three"; echo "eslint: exit $?"
tail -n 12 "$root/data/h14-review/test.log"
head -n 20 "$root/data/h14-review/typecheck.log" "$root/data/h14-review/eslint.log"
