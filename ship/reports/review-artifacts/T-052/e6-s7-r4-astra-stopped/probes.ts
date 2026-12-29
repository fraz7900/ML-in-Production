import {it,expect} from 'vitest'
import {world} from './test-s7-world.js'
import {Pool} from 'pg'

it('audit watcher',async()=>{
 const w=await world(1)
 const p=new Pool({connectionString:w.suite.config.DATABASE_URL,max:1})
 try{
  const looks=[]
  const c=await w.db.watched(p,async why=>{looks.push(why??"look")}).connect()
  try{
   proof(['new client',c.getTransactionStatus()])
   expect(c.getTransactionStatus()).toBe('I')
   await expect(c.query('SELECT 1/0')).rejects.toMatchObject({code:'22012'})
   expect(looks.pop()).toContain('outside a transaction')
   await c.query('BEGIN')
   await c.query('SAVEPOINT s')
   await expect(c.query("DO $$ BEGIN COMMIT; END $$")).rejects.toMatchObject({code:'2D000'})
   await c.query('ROLLBACK TO s')
   await expect(c.query('SELECT 1/0')).rejects.toMatchObject({code:'22012'})
   await c.query('ROLLBACK TO s')
   expect(looks).toEqual([])
   await c.query('COMMIT')
   expect(looks.splice(0)).toEqual(['look'])
   await c.query('BEGIN')
   await c.query("INSERT INTO file_bytes VALUES ('missing','x')")
   await expect(c.query('COMMIT')).rejects.toMatchObject({code:'23503'})
   expect(looks.splice(0)).toEqual(['look'])
   await Promise.all([c.query('SELECT 1'),c.query('SELECT 2')])
   proof(['parallel reads',looks])
   expect(looks.join()).toContain('several statements')
  }finally{c.release()}
 }finally{await p.end();await w.close()}
})
it('audit catalog, replica truncate and clock connections',async()=>{
 const w=await world(2)
 try {
  const rows=(await w.eyes.query(`SELECT b.table_name,t.tgname,t.tgenabled,t.tgtype
    FROM information_schema.tables b JOIN pg_class c ON c.relnamespace=current_schema()::regnamespace AND c.relname=b.table_name
    LEFT JOIN pg_trigger t ON t.tgrelid=c.oid AND t.tgname IN ('s7_rows','s7_all')
    WHERE b.table_schema=current_schema() AND b.table_type='BASE TABLE' AND b.table_name<>'s7_journal'
    ORDER BY b.table_name,t.tgname`)).rows
  proof(rows)
  const tables=[...(await w.db.snap()).keys()].sort()
  expect(rows).toEqual(tables.flatMap(table_name=>[{table_name,tgname:'s7_all',tgenabled:'A',tgtype:32},{table_name,tgname:'s7_rows',tgenabled:'A',tgtype:29}]))
  const state="SELECT pg_backend_pid() AS pid,current_setting('s7.moving',true) AS moving,current_setting('session_replication_role') AS role"
  const id=(await w.eyes.query(state)).rows[0].pid
  const app=(await w.suite.pool.query(state)).rows[0]
  const mark=await w.writes.mark()
  await w.clock(1)
  const again=(await w.eyes.query(state)).rows[0]
  proof({id,app,again})
  expect(id).toEqual(again.pid)
  expect(app.pid).not.toEqual(id)
  expect(again.moving).not.toEqual('on')
  expect(again.role).toEqual('origin')
  expect(await w.writes.since(mark)).toEqual([])
  const c=await w.eyes.connect()
  try{
   await c.query('BEGIN')
   await c.query("SET LOCAL s7.moving='on'")
   await c.query('ROLLBACK')
   expect((await c.query(state)).rows[0].moving).not.toEqual('on')
   await c.query('BEGIN')
   await c.query('SET LOCAL session_replication_role=replica')
   await c.query('TRUNCATE pair_notice')
   await c.query("UPDATE erase_line SET line=line+interval '1 microsecond'")
   await c.query('COMMIT')
  } finally {c.release()}
  expect((await w.writes.since(mark)).map(r=>[r.op,r.onward])).toEqual([['TRUNCATE',null],['UPDATE',true]])
 }finally{await w.close()}
})
it('audit line boundaries',async()=>{
 const w=await world(3)
 try{
  async function trial(name,sql,expected,red){
   const m=await w.writes.mark()
   const run=w.onlyTheLine(async p=>{
    const c=await p.connect()
    try{ for(const statement of sql)await c.query(statement) }finally{c.release()}
   })
   if(red)await expect(run).rejects.toThrow('more than the line changed, or the line went back')
   else await run
   const writes=await w.writes.since(m)
   proof([name,writes])
   expect(writes.map(r=>[r.op,r.onward])).toEqual(expected)
  }
  const up="UPDATE erase_line SET line=line+interval '1 microsecond'"
  const down="UPDATE erase_line SET line=line-interval '1 microsecond'"
  await trial('same',['UPDATE erase_line SET line=line'],[],false)
  await trial('rollback',['BEGIN',down,'ROLLBACK'],[],false)
  await trial('two forward',['BEGIN',up,up,'COMMIT'],[['UPDATE',true],['UPDATE',true]],false)
  await trial('retreat and restore',['BEGIN',down,up,'COMMIT'],[['UPDATE',false],['UPDATE',true]],true)
  await trial('delete',['DELETE FROM erase_line'],[['DELETE',null]],true)
  await trial('empty',[up],[],false)
  await trial('insert',["INSERT INTO erase_line VALUES(1,now()-interval '48 hours')"],[['INSERT',null]],true)
  await trial('truncate',['TRUNCATE erase_line'],[['TRUNCATE',null]],true)
 }finally{await w.close()}
})
it('audit model Date ordering',async()=>{
 const w=await world(4)
 try{
  await w.eyes.query("UPDATE erase_line SET line=date_trunc('milliseconds',clock_timestamp())-interval '48 hours'+interval '900 microseconds'")
  const before=await w.db.snap()
  await w.eyes.query("UPDATE erase_line SET line=line-interval '1 microsecond'")
  const after=await w.db.snap()
  proof([before.get('erase_line').get('1'),after.get('erase_line').get('1')])
  expect(()=>w.m.judge(before,after,w.say)).toThrow('forbidden: erase_line.line')
  expect(()=>w.m.judge(after,before,w.say)).toThrow('forbidden: erase_line.line')
 }finally{await w.close()}
})
