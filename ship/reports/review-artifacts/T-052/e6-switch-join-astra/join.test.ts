import {readConfig} from '../../projects/yaarian/services/backend/src/config.ts'
import {KINDS} from '../../projects/yaarian/services/backend/src/files/kinds.ts'
import {storeOn, suite, useStoreSuite, KEY, CONTENT} from '../../projects/yaarian/services/backend/src/files/test-store.ts'
import {runSmallCleanOnce} from '../../projects/yaarian/services/backend/src/auth/small-clean.ts'
import {eraseReport} from '../../projects/yaarian/services/backend/src/safety/erase/report.ts'
import {createEraseLoop} from '../../projects/yaarian/services/backend/src/safety/erase/loop.ts'

it('all does not open files, even with both limits', () => {
 const env = {DEPLOY_ENV:'test',ERASING:'all',FILES_MAX_TOTAL_MB:'100',FILES_MAX_EVIDENCE_MB:'10'}
 expect(KINDS).toEqual([])
 expect(readConfig(env)).toMatchObject({FILES:'off',ERASING:'all'})
 expect(()=>readConfig({...env,ERASING:'all\n'})).toThrow()
 expect(()=>readConfig({...env,FILES:'on'})).toThrow(expect.objectContaining({startupCode:'files_not_built'}))
})
describe('file store and final account stamps',()=>{
 useStoreSuite()
 it('keeps each blocker until its own cleanup, refuses a stale upload and agrees with both reports',async()=>{
  const pool=suite.pool
  const sql=async(text:string)=>(await pool.query(text)).rows
  await sql(`INSERT INTO accounts(id,handle,terms_version,declared_adult,line_id)
    SELECT id,id,current_date,true,gen_random_uuid() FROM unnest(ARRAY['file','day','session','receipt','clear']) id`)
  await sql("INSERT INTO sessions VALUES ('key','file',now()+interval '1 day')")
  const store=storeOn(), session={accountId:'file',tokenHash:'key'}
  const take=(key:string)=>store.take('trial2',{key,target:'x',bytes:CONTENT})
  await store.keep(take(KEY),session)
  const pending=take('SECRETKEY_SECRETKEY_02')
  await sql("DELETE FROM sessions WHERE account_id='file'")
  await sql(`UPDATE accounts SET status='closed',closed_at=now()-interval '700 hours'`)
  await sql(`INSERT INTO account_erasures SELECT id,closed_at,closed_at+interval '720 hours',
     CASE WHEN id='receipt' THEN 'keep' END, CASE WHEN id='receipt' THEN closed_at+interval '24 hours' END FROM accounts`)
  await sql("INSERT INTO sessions VALUES ('left','session',now()-interval '1 day')")
  await sql("UPDATE file_days SET day=current_date-5")
  await sql("INSERT INTO file_days VALUES ('day','trial2',current_date,1)")
  await sql("UPDATE erase_line SET line=now()-interval '48 hours'")
  const words:string[]=[]
  const loop=createEraseLoop({pool,mode:'all',warn:w=>words.push(w),pause:async()=>{},consentEra:1})
  const done=async()=>(await sql('SELECT id FROM accounts WHERE erased_at IS NOT NULL ORDER BY id')).map(r=>r.id)
  const report=async(cmd:'dry-run'|'check')=>(await eraseReport(pool,cmd,{erasing:'all'})).lines.join('\n')
  expect(await report('dry-run')).toContain('kind=profiles accounts=5')
  await loop.tick()
  expect(await done()).toEqual(['clear'])
  expect(await report('check')).toContain('kind=accounts due=4 late=4')
  expect(await report('dry-run')).toContain('kind=finished accounts=0 after_the_others=4')
  await expect(store.keep(pending,session)).rejects.toMatchObject({status:401})
  await runSmallCleanOnce(pool,w=>words.push(w))
  expect(await report('dry-run')).toContain('kind=finished accounts=1 after_the_others=3')
  await loop.tick()
  expect(await done()).toEqual(['clear','receipt'])
  expect(await sql('SELECT owner_id FROM file_days')).toEqual([{owner_id:'day'}])
  expect(await sql('SELECT owner_id FROM files')).toEqual([{owner_id:'file'}])
  await sql("UPDATE files SET removed_at=now()-interval '51 hours'")
  await sql("UPDATE file_days SET day=current_date-5")
  await sql("DELETE FROM sessions WHERE account_id='session'")
  await runSmallCleanOnce(pool,w=>words.push(w))
  expect(await report('dry-run')).toContain('kind=finished accounts=3 after_the_others=0')
  await loop.tick()
  expect(await done()).toEqual(['clear','day','file','receipt','session'])
  expect(await sql('SELECT account_id FROM account_erasures WHERE sign_in_hash IS NULL')).toHaveLength(5)
  expect(await sql('SELECT file_id FROM file_bytes')).toEqual([])
  expect(await report('check')).toContain('kind=accounts due=0 late=0')
  expect(words).toEqual(['erase_late'])
  await loop.close()
 })
})
