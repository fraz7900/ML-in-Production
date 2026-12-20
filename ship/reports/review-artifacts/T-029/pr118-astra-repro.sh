#!/usr/bin/env bash
# From the repo root with the local stack running. Use an unused ignored scratch directory.
# Run agent-scratch-clean data/t029-118-astra after inspecting the results.
set -eu
d="$PWD/data/t029-118-astra"
mkdir "$d"
export TMPDIR="$d" npm_config_cache="$d/cache"
git archive 42279de projects/yaarian | tar -x -C "$d"
git archive e4a1e26 projects/yaarian/services/backend/src/{pair-lock-harness,pair-lock.test,lock-sites,lock-sites.test}.ts | tar -x -C "$d"
cd "$d/projects/yaarian"
npm ci --ignore-scripts
npm run build:shared
cd services/backend
runpair() { ../../node_modules/.bin/vitest run src/pair-lock.test.ts "$@" --reporter=verbose; }
cp src/pair-lock.test.ts "$d/pair"
cp src/calls/routes.ts "$d/calls"
cp src/safety/routes.ts "$d/routes"
cp src/db.ts "$d/db"
cp src/friends.ts "$d/friends"
# 304. Abort the ring transaction after the actual wait and insert. 161.4 stays green.
sed -i '/if (!call) throw new HttpError(409, "conflict", true);/a\      throw new Error("probe after INSERT");' src/calls/routes.ts
runpair -t '161\.4'
cp "$d/calls" src/calls/routes.ts
# Sensitivity check. Removing the account lock globally trips 161.1, 161.3 and 161.4.
sed -i '133s/ FOR UPDATE//' src/db.ts
runpair -t '161\.' || true
cp "$d/db" src/db.ts
# 301-303, 305. Deliberately incomplete fence. No A keys, request writes still use account FU,
# only the sender has the terminal precheck. Block uses P X and ordinary pair paths take P S.
python3 - <<'PY'
# Run only in a disposable copy of services/backend at 42279de with the four PR files added.
from pathlib import Path
def edit(file,a,b):
 p=Path('src/'+file+'.ts')
 s=p.read_text()
 assert a in s
 p.write_text(s.replace(a,b,1))
Path("migrations/016_probe.sql").write_text("ALTER TABLE accounts ADD COLUMN lock_seq int GENERATED ALWAYS AS IDENTITY UNIQUE;")
edit("db","  const result = await db.query<Account>(",'''  if(ids.length===2){
    const {rows}=await db.query("SELECT lock_seq FROM accounts WHERE id=ANY($1) ORDER BY lock_seq",[ids]);
    if(rows.length===2) await db.query("SELECT pg_advisory_xact_lock_shared($1,$2)",rows.map(r=>r.lock_seq));
  }
  const result = await db.query<Account>(''')
edit("safety/routes","const accounts = await lockAccounts(db, me, other);",'''const {rows}=await db.query("SELECT * FROM accounts WHERE id=ANY($1) ORDER BY lock_seq",[[me,other]]);
      await db.query("SELECT pg_advisory_xact_lock($1,$2)",rows.map(r=>r.lock_seq));
      const accounts=new Map(rows.map(r=>[r.id,r]));''')
edit("friends","const accounts = await lockAccounts(db, initial.sender, initial.recipient);",'''if(initial.sender===me && initial.status!=="pending") throw new HttpError(409,"conflict");
      const accounts = await lockAccounts(db, initial.sender, initial.recipient);''')
# Keep request create/respond on the old helper with just shared P and account FU via an alias.
edit("friends","export function registerFriends", "const readPair = lockAccounts;\nexport function registerFriends")
edit("friends","await lockAccounts(db, me, body.to)", "await readPair(db, me, body.to)")
edit("friends","await lockAccounts(db, initial.sender, initial.recipient)", "await readPair(db, initial.sender, initial.recipient)")
PY
export YAARIAN_T029_S0_FENCE=1
# 303. All 13 pass, zero scan violations.
runpair src/lock-sites.test.ts
# 301. C9 with the target row busy. Both tests now report coupled.
sed -i '111c\      await s.hold(holder, [["SELECT id FROM accounts WHERE id=$1 FOR UPDATE", [blocked.accountId]]]);' src/pair-lock.test.ts
runpair -t 'H-124|H-101' || true
cp "$d/pair" src/pair-lock.test.ts
# 302. Make F the original acceptor. H-141 now reports coupled.
sed -i '136s/callEnabled(f!, v!/callEnabled(v!, f!/' src/pair-lock.test.ts
runpair -t 'H-141' || true
cp "$d/pair" src/pair-lock.test.ts
# 305. Delay only the block reply, after commit. H-121 gets 204 and 404 then fails on 2 < 1.
sed -i '/return reply.code(204).send();/i\    await new Promise(resolve=>setTimeout(resolve,150));' src/safety/routes.ts
runpair -t 'H-121' || true
cp "$d/routes" src/safety/routes.ts
cp "$d/db" src/db.ts
cp "$d/friends" src/friends.ts
# Column-only control for H-121. The block completes before the expected wait.
runpair -t 'H-121' || true
mv migrations/016_probe.sql "$d/probe.sql"
