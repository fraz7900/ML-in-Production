import assert from "node:assert/strict"
import {isolatedDatabase} from "../../projects/yaarian/services/backend/src/test-db.ts"
import {eraseRequestStep} from "../../projects/yaarian/services/backend/src/safety/erase/request-step.ts"
import {accountUsage} from "../../projects/yaarian/services/backend/src/auth/replace.ts"
import {transact} from "../../projects/yaarian/services/backend/src/db.ts"
process.env.DATABASE_URL="postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian"
process.env.YAARIAN_TEST_DATABASE="yaarian_t052s3a_test"
process.env.NODE_ENV="test"
const {pool,close}=await isolatedDatabase()
const step=()=>eraseRequestStep(pool),q=(s,v=[])=>pool.query(s,v)
try {
await q("INSERT INTO accounts(id,handle,terms_version,declared_adult) SELECT x,x,'2026-12-16',true FROM unnest(ARRAY['a','b','c']) x")
await q("UPDATE erase_line SET line=now()-interval '46h'")
await q("INSERT INTO friend_requests(id,sender,recipient,status,intro_prompt_id,created_at,expires_at) VALUES ('old','a','b','accepted','new_here',now()-interval '17 days',now()-interval '49 hours')")
await q(`CREATE FUNCTION lose_clock() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN UPDATE friend_requests SET expires_at=statement_timestamp()-interval '47h';RETURN NEW;END $$;
CREATE TRIGGER lose_clock BEFORE UPDATE OF used ON accounts FOR EACH ROW EXECUTE FUNCTION lose_clock()`)
assert.equal(await step(),'nothing_due')
assert.equal((await q("select 1 from accounts where used<>'no'")).rowCount,0)
assert.equal((await q("select 1 from friend_requests where expires_at<now()-interval '48h'")).rowCount,1)
console.log("clock only lost at delete, marks rolled back")
await q("DROP TRIGGER lose_clock ON accounts")
await q("UPDATE accounts SET used='reached' WHERE id='a'")
await transact(pool,async db=>{
await db.query("SELECT id FROM accounts WHERE id='a' FOR UPDATE")
assert.equal(await step(),"erased")
})
console.log("marked sender locked elsewhere, unmarked recipient saved")
await q("UPDATE accounts SET used='no'")
const use=()=>Promise.all(['a','b','c'].map(id=>accountUsage(pool,id)))
for (const status of ['pending','declined','accepted','cancelled','expired']){
 for(const held of [true,false]){
 await q("UPDATE accounts SET used='no'")
 await q("INSERT INTO friend_requests(id,sender,recipient,status,held,intro_prompt_id,created_at,expires_at) VALUES ('first','a','b',$1,$2,'new_here',now()-interval '17d',now()-interval '49h'),('second','c','b','accepted',false,'new_here',now()-interval '17d',now()-interval '48.5h')",[status,held])
 const before=await use()
 assert.equal(await step(),"erased");assert.deepEqual(await use(),before)
 assert.equal((await q("select used from accounts where id='b'")).rows[0].used,'reached')
 assert.equal(await step(),"erased");assert.deepEqual(await use(),before)
 console.log(status,held,"shared recipient OK")
 }
}
} finally {await close()}
