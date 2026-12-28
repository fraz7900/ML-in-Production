import {readFileSync} from 'node:fs'
const mode = process.env.REVIEW
const changes = {
  reclass:['if (!call.rowCount) return reclassifyMissingCall(db, locked);','if (!call.rowCount) throw new JoinCheckError();'],
  parties:['if (!parties) return reclassifyMissingCall(db, locked);','if (!parties) throw new JoinCheckError();'],
  limit:['place <= 7','place <= 8'],
  skip:['if (!await probeRoom(services, name)) return true;', 'if ((await probeRoom(services, name))?.sid) return false;'],
  replay:['ON CONFLICT (event_id) DO NOTHING`,\n  [eventId, row.room_name','ON CONFLICT (event_id) DO UPDATE SET state = \'pending\', room_name = EXCLUDED.room_name, room_sid = EXCLUDED.room_sid, completed_at = NULL`,\n  [eventId, row.room_name'],
  clock:['if ((replyAt ?? clock.now()) >= bound) throw new JoinCheckError();',''],
}
export default {
 test:{testTimeout:60000,hookTimeout:30000,silent:false,reporters:['verbose']},
 plugins:[{name:'astra',enforce:'pre',transform(code,id){
   if(id.endsWith('/rooms/erased-call.test.ts')){
     const extra=readFileSync('../../../../data/t052-t3r2-a/extra.ts','utf8')
     return code.replace('  const pending =',()=>extra+'\n  const pending =')
   }
   if(!id.endsWith(mode==='clock'?'/rooms/join-phases.ts':'/rooms/join-check.ts'))return
   let out=code
   if(mode==='base'||mode==='r1'){
     const begin=code.indexOf(' FROM (',code.indexOf('const { rows } = await pool.query<InboxRow>'))
     const end=code.indexOf(' LIMIT 10',begin)
     if(begin<0||end<begin)throw Error('missing selection')
     out=code.slice(0,begin)+(mode==='base'?
     " FROM livekit_inbox WHERE state = 'pending' AND retry_at <= clock_timestamp() ORDER BY retry_at":
     " FROM (SELECT *, row_number() OVER (PARTITION BY work ORDER BY retry_at) AS place FROM livekit_inbox WHERE state = 'pending' AND retry_at <= clock_timestamp()) due ORDER BY CASE WHEN work = 'remove' AND place < 10 THEN 0 WHEN work = 'check' AND place = 1 THEN 1 ELSE 2 END, retry_at")+code.slice(end)
   }else if(mode!=='head'){
     const [from,to]=changes[mode]
     if(code.split(from).length!==2)throw Error('not unique '+mode)
     out=code.replace(from,()=>to)
   }
   return "console.log('LOADED "+mode+"');\n"+out
 }}]
}
