// Scoped by test name so faults in a single run never mask one another.
const helper = `
import {expect as astraExpect} from "vitest";
const fault=(name,needle)=>{
 if(!astraExpect.getState().currentTestName?.includes(needle))return false;
 console.log("HIT",name);
 return true;
};
`
export default {test:{testTimeout:15000,hookTimeout:15000},plugins:[{
 name:"astra",enforce:"pre",transform(code,id){
 if(!id.includes("/src/safety/erase/"))return;
 let names=[]
 function change(file,name,a,b){
 if(!id.endsWith("/"+file+".ts"))return
 if(code.split(a).length!==2) throw Error(name+" anchor")
 code=code.replace(a,()=>b);names.push(name)
 }
 change("last-step","1560","DELETE FROM friendships f WHERE f.id = $1",
 'DELETE FROM friendships f WHERE ${fault("1560","takes only the row")?"f.id <> $1":"f.id = $1"}')
 change("last-step","1580","AND NOT (${leftSql(\"a.id\")})",
 'AND NOT (${leftSql("a.id")}) ${fault("1580","code of another")?"AND NOT EXISTS(SELECT 1 FROM invitations i JOIN accounts b ON b.id=i.after_account_id WHERE b.status=a.status AND i.expires_at<now())":""}')
 change("last-step","1581","accountKeys.map","accountKeys.filter(([t,c])=>!(t==='friendships' && c==='account_b' && fault('1581','friendships.account_b'))).map")
 change("call-step","1680","if (!await lockErasePair(db, friendshipId))",
 "if(batchSize===1 && fault('1680','in the second try too')) await db.query('SELECT pg_advisory_xact_lock_shared(LEAST(a.lock_seq,b.lock_seq),GREATEST(a.lock_seq,b.lock_seq)) FROM friendships f JOIN accounts a ON a.id=f.account_a JOIN accounts b ON b.id=f.account_b WHERE f.id=$1',[friendshipId]); else if (!await lockErasePair(db, friendshipId))")
 change("queue","mark","!list.seen.has(item.id)", "(!list.seen.has(item.id) && !(item.id==='c' && fault('mark','moves the mark')))")
 change("queue","stop","if (turns.stopped()) return;\n        let list","if (turns.stopped() && !(queues.indexOf(queue)===3 && fault('stop','stopped in the middle'))) return;\n        let list")
 change("queue","batch","if (more && !queue.drain)", "if (more && !queue.drain && !(list.seen.has(item.id)&&fault('batch','further batches of consent')))")
 change("loop","overlap","export function createEraseLoop", "let running=0, poisoned=false; export function createEraseLoop")
 change("loop","overlap","inFlight = tick().finally(() => { inFlight = undefined; });",
 "if (++running>1 && fault('overlap','two loops at once')) poisoned=true; inFlight = tick().finally(() => { running--; inFlight = undefined; });")
 change("loop","overlap","await minute(now()", "if(poisoned)return; await minute(now()")
 change("all-queues","account","720 - 24","fault('account','a closed account')?698:720 - 24")
 change("all-queues","request",'["erase_late", requestEraseLateSql]', '["erase_late", fault("request","erase_late for a friend request")?requestEraseLateSql.replace("60 hours","62 hours"):requestEraseLateSql]')
 change("all-queues","room","[\"erase_waits_for_room\", callWaitsForRoomSql]",'["erase_waits_for_room", fault("room","once room_provisioning")?callWaitsForRoomSql.replaceAll("1 hour","62 minutes"):callWaitsForRoomSql]')
 if(names.length) return helper+"console.log('LOADED',"+JSON.stringify([...new Set(names)].join(","))+");\n"+code
 }}]}

