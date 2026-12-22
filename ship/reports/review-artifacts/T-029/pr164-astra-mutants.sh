#!/usr/bin/env bash
# Run at the PR worktree root after the requested install and shared build.
set -eu
root=$PWD
backend=$root/projects/yaarian/services/backend
mkdir -p data/review
export TMPDIR=$root/data/review YAARIAN_DB_TESTS=1
scratch=$(mktemp -d "$TMPDIR/oracles.XXXXXXXX")
ln -s "$root/projects/yaarian/node_modules" "$scratch/node_modules"
cp -R "$backend"/{package.json,src,migrations,test-fixtures} "$scratch/"
cd "$scratch"
run_test() { node_modules/.bin/vitest run "src/$1.test.ts" -t "$2"; }
# Only B receives the edge, twice. A's own PUT can stand in for the missing event.
sed -i 's/for (const account of \[account_a, account_b\])/for (const account of [account_b, account_b])/' src/consent/routes.ts
grep -F '[account_b, account_b]' src/consent/routes.ts
run_test consent-s5b-guards H-122
cp "$backend/src/consent/routes.ts" src/consent/
# 1402 still passes with almost no patience. 601 passes if all mutual frames are discarded after authorization.
sed -i "96,110s/lock_timeout = '3s'/lock_timeout = '100ms'/" src/consent/routes.ts
grep '100ms' src/consent/routes.ts
sed -i '/if (socket.bufferedAmount < 256_000)/i\          if (minted && "mutual" in minted && minted.mutual) return;' src/delivery.ts
grep 'minted.mutual' src/delivery.ts
run_test consent-receipts '601 closing|1402 returns'
cp "$backend/src/delivery.ts" src/
cp "$backend/src/consent/routes.ts" src/consent/
# Wrong 201 response for the descending request only.
sed -i 's/return reply.code(201).send(result);/return reply.code(201).send(me > body.to ? {} : result);/' src/friends.ts
grep 'me > body.to' src/friends.ts
run_test pair-lock-deadlock 'descending request'
cp "$backend/src/friends.ts" src/
# Stronger than KEY SHARE, would block an own-settings NKU.
sed -i '/SELECT 1 FROM accounts WHERE id = ANY/s/FOR KEY SHARE/FOR SHARE/' src/db.ts
grep 'C" FOR SHARE' src/db.ts
run_test calls-keyed-lockcall 'FOR UPDATE probe'
