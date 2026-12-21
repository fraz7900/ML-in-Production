// Run from services/backend using Node 24. Source mutations stay in memory.
import { readFileSync, readdirSync } from 'node:fs';
import assert from 'node:assert/strict';
const {s0Violations}=await import(process.cwd()+'/src/lock-sites.ts');
const src=new Map(readdirSync('src',{recursive:true}).filter(f=>f.endsWith('.ts')&&!/\.test\.ts$|test-|pair-lock-harness|lock-sites\.ts$/.test(f)).map(f=>[f,readFileSync('src/'+f,'utf8')]));
assert.deepEqual(s0Violations(src),[]);
console.log("PASS real sources");
const grant='"SELECT * FROM calls WHERE id = $1 FOR UPDATE"';
const own='"SELECT status FROM accounts WHERE id = $1 FOR NO KEY UPDATE", [me]';
function probe(name,replacement,account=false,anchor=account?own:grant) {
 const file=account?'consent/routes.ts':'calls/routes.ts', rule=account?'S0-1':'S0-8';
 const changed=src.get(file).replace(anchor,()=>replacement);
 assert.notEqual(changed===src.get(file),true);
 const hits=s0Violations(new Map(src).set(file,changed));
 const caught=hits.some(h=>h.rule.startsWith(rule));
 console.log(caught?'PASS':'FAIL',name,rule,JSON.stringify(hits.map(h=>h.rule)));
 if(!caught)process.exitCode=1;
}
probe("CTE",'"WITH x AS (SELECT * FROM calls c WHERE c.id = $1 FOR SHARE OF c SKIP LOCKED) SELECT * FROM x"');
probe("subquery",'"SELECT * FROM (SELECT * FROM calls WHERE id = $1 FOR SHARE NOWAIT) x"');
probe("split",'\x60SELECT * FROM calls WHERE id = $1 \x60 + \x60FOR SHARE NOWAIT\x60');
probe("plain JOIN calls",'"SELECT c.* FROM friendships JOIN calls c ON c.friendship_id = friendships.id WHERE c.id = $1 FOR SHARE OF c"');
probe("aliased JOIN calls",'"SELECT c.* FROM friendships f JOIN calls c ON c.friendship_id = f.id WHERE c.id = $1 FOR SHARE OF c"');
probe("plain JOIN accounts",'"SELECT a.status FROM friendships JOIN accounts a ON a.id = friendships.account_b WHERE friendships.account_a = $1 FOR UPDATE OF a NOWAIT", [me]',true);
probe("UPDATE NOWAIT",'"SELECT status FROM accounts WHERE id = $1 FOR UPDATE NOWAIT", [me]',true);
probe("UPDATE SKIP LOCKED",'"SELECT status FROM accounts WHERE id = $1 FOR UPDATE SKIP LOCKED", [me]',true);
const keys='await lockPairKeys(db, [me], "shared");';
probe("shadow viewer",keys+`
      const others = await db.query("SELECT id FROM accounts WHERE id <> $1 LIMIT 1", [me]);
      for (const me of others.rows.map(row => row.id)) {
        await db.query(${own});
      }`,true,keys);
