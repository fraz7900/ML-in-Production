import {test} from 'node:test'
import assert from 'node:assert/strict'
import {newTrack,takeLogLine,writeRecord} from '../../projects/yaarian/scripts/phone-record.ts'
import {writeFileSync,statSync,mkdtempSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
test('1609 invalid log message should be dropped',()=>{
 const track=newTrack({index:1,apiLevel:'34',androidVersion:'14',serial:'x',abi:'x'})
 track.uid=10234
 takeLogLine(track,'1766500000.123456 10234  1234  1250 I ReactNativeJS: YHARNESS1 {"name":"Example Person"}',200)
 assert.equal(track.invalid,1)
 assert.ok(![...track.seen].some(s=>s.includes('Example Person')))
})
test('1610 owner only if old part file exists',()=>{
 const path=mkdtempSync(fileURLToPath(new URL('./file-',import.meta.url)))+'/run.json'
 writeFileSync(path+'.part','old',{mode:0o644})
 writeRecord(path,'{}')
 assert.equal(statSync(path).mode & 0o777,0o600)
})
