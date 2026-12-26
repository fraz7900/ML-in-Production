// Executable counterexamples to the paper rules. No filesystem or database access.
// Same trusted deployment unless changed. Backups store the last number seen at snapshot.
import assert from 'node:assert/strict'
const boot=(backup,lines,folder=true)=>{
  if (!folder || (lines.at(-1)?.n??0)<backup.n) return 'refused'
  const state={...backup.accounts}
  for (const line of lines) if (state[line.id]==='active') state[line.id]='closed'
  return state
}
const old={n:1,accounts:{D:'active',R:'active'}}
const a={n:1,id:'A'}, d={n:2,id:'D'}, b={n:3,id:'B'}
assert.equal(boot(old,[a,d]).D,'closed')
assert.equal(boot(old,[],false),'refused')
assert.equal(boot({...old,n:3},[a,d]),'refused')
// 362. A complete external list of explicit deletions omits R's replacement.
assert.equal(boot(old,[a,d]).R,'active')
// 363. Lose the machine after returning 200 and before another copy.
assert.equal(boot(old,[a]).D,'active')
// 364. Current external history is [a,d,b]. Each is a separate bad copy.
for (const lines of [[a],[a,b],[a,{n:2,id:'other'},b],[a,{n:2,id:'A'},b]]) {
  assert.equal(boot(old,lines).D,'active')
}
// A pre-list backup has no high-water mark. Even a readable empty copy passes.
assert.equal(boot({...old,n:0},[]).D,'active')
// 365. Snapshot taken before deletion completes after it. Pruning on completion time loses D.
const snapshot=10, deletion=11, finished=12
assert(snapshot<deletion && finished>deletion)
assert.equal(boot(old,[a,b]).D,'active')
// 366. Person C suspended at backup. Clock times and status alone cannot restore
// the outcome of two histories with the same deletion line, with and without later lift.
const barred={n:1,accounts:{D:'suspended'}}
assert.equal(boot(barred,[a,d]).D,'suspended')
// 367. Content still present in a backup taken after the request, before erasure.
const copy={n:2,accounts:{D:'closed'},text:'still present'}
assert.equal(boot(copy,[a,d]).D,'closed')
assert(copy.text)
// 368. A fast clock writes a message an hour ahead, then is corrected at deletion.
const start=28*24, sent=1
assert(start-sent<28*24)
// 369. The map visits all D tables, but the account link has gone.
const after={calls:[],attendance:[{call:'c',who:'L'}],refs:['c'],report:['c']}
assert.equal(after.attendance.filter(x=>x.who==='D'||after.calls.includes(x.call)).length,0)
assert.equal(after.attendance.length,1)
console.log('Paper counterexamples reproduced')
