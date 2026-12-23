#!/bin/bash
set -eu
root=$PWD
b=$PWD/projects/yaarian/services/backend
d=$(mktemp -d "$root/data/astra205.XXXXXXXX")
echo "$d"
cp -R "$b"/{src,migrations,package.json,test-fixtures} "$d/"
ln -s "$root/projects/yaarian/node_modules" "$d/node_modules"
git show 3208f1f2:projects/yaarian/services/backend/src/lock-sites.ts > "$d/oldscan.txt"
cd "$d"
export YAARIAN_DB_TESTS=1
runone() { node_modules/.bin/vitest run --maxWorkers=1 --no-cache "$@"; }
sed -n '1,68p;209,232p' src/one-live-call.test.ts > src/upgrade.test.ts
sed -n '/^it("Astra timed upgrade"/,/^},30000);/p' "$root/data/pr205-astra-check.sh" | sed 's/},30000);/},80000);/;s/await client.query("BEGIN");await client.query("LOCK TABLE/await client.query("BEGIN");await client.query("SET LOCAL statement_timeout=60000");await client.query("LOCK TABLE/;s/await client.query("BEGIN");await expect(client.query(sql))/await client.query("BEGIN");await client.query("UPDATE calls SET state=\x27expired\x27");await expect(client.query(sql))/' >> src/upgrade.test.ts
sed -i 's/await client.query(sql);await client.query("COMMIT");/try { await client.query(sql);await client.query("COMMIT"); } catch (e) { console.log("failed after ms",Math.round(performance.now()-t)); throw e; }/' src/upgrade.test.ts
runone src/upgrade.test.ts --reporter=verbose || echo "upgrade failed"
sed -n '1,16p' src/lock-sites.one-live-call.test.ts > src/comment.test.ts
cat >>src/comment.test.ts <<'TS'
it.each([
 ["safety/routes.ts","-- end on block\nUPDATE calls SET state = 'ended' WHERE id = $1 AND state = 'accepted'",1],
 ["calls/routes.ts","UPDATE calls SET state = 'expired' -- old calls only\n WHERE id = $1 AND state = 'ringing'",0],
 ["rooms/media.ts","WITH target AS (SELECT id FROM calls WHERE id=$1) UPDATE calls SET state = 'ended' FROM target WHERE calls.id=target.id",1],
])("scanner %s %s", (file,sql,n)=>{
 const sources=production();
 sources.set(file,sources.get(file)+"\nasync function closeOld(db) { await db.query(`"+sql+"`); }");
 expect(s012(sources).length).toBe(n);
});
TS
runone src/comment.test.ts > comment.log 2>&1 || head -35 comment.log
cp oldscan.txt src/lock-sites.ts
runone src/lock-sites.one-live-call.test.ts > scan.log 2>&1 || head -18 scan.log
cp "$b/src/lock-sites.ts" src/lock-sites.ts
sed -i '/if (facts.theirsBusy)/d' src/calls/routes.ts
sed -i '/^LOCK TABLE calls/d;s/DO UPDATE SET retry_at = clock_timestamp(), stale_sid = NULL/DO NOTHING/;s/call_\[A-Za-z0-9_-\]{22,64}/call_[A-Za-z0-9_-]{22,}/' migrations/027_one_live_call.sql
runone src/one-live-call.test.ts -t "F-T-041-403|F-T-041-404|ends duplicate live|enforces F-T-041-382" > mutant.log 2>&1 || grep -E "×|Expected:|Received:|error:|TestTimeout|failed|FAIL" mutant.log | cut -c1-180 | head -28
