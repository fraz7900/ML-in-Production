import {it,expect} from 'vitest'
import {pair,seed,people,removed,line,step,snapshot,sql} from './fixture'
it('parents come last',async()=>{
 const p=await pair(),ids=await seed(p,'ended')
 await removed(p.id,49);await line(-48)
 expect((await snapshot(ids)).map(x=>x.length)).toEqual([1,2,1])
 await expect(step(p.id)).resolves.toEqual({status:'deleted_batch',deleted:1})
 expect((await snapshot(ids)).map(x=>x.length)).toEqual([0,0,1])
})
it('no participant visited after cutoff disappears',async()=>{
 const p=await pair(),ids=await seed(p,'ended')
 await removed(p.id,49);await line(-48)
 const before=await snapshot(ids)
 await sql("CREATE SEQUENCE visited; CREATE FUNCTION seen() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN PERFORM nextval('visited'); RETURN OLD; END $$; CREATE TRIGGER visit BEFORE DELETE ON call_participants FOR EACH ROW EXECUTE FUNCTION seen()")
 const r=await people.whileHeld(db=>db.query('SELECT 1 FROM calls WHERE id=$1 FOR UPDATE',ids),()=>step(p.id),()=>sql('DELETE FROM erase_line'))
 expect(r.status).toBe('not_due')
 expect(await snapshot(ids)).toEqual(before)
 expect((await sql('SELECT is_called FROM visited')).rows[0].is_called).toBe(false)
 await sql("INSERT INTO erase_line VALUES(1,now()-interval '48 hours')")
 expect((await step(p.id)).deleted).toBe(1)
 expect((await sql('SELECT is_called FROM visited')).rows[0].is_called).toBe(true)
})
