import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
const mode=process.env.CHECK
const dir=resolve('../../../../data/t052-t1-a')
export default {test:{testTimeout:20000,hookTimeout:20000},plugins:[{
  name:'verify', enforce:'pre', transform(source,id){
    let s=source
    const file=id.split('/backend/src/')[1]
    function one(from,to){
      if(s.split(from).length!==2)throw Error('expected one '+from)
      s=s.replace(from,()=>to)
    }
    if(file==='calls/routes.ts'){
      if(mode==='bad')one('if (!live || (viewerId && !await one(db, "SELECT 1 FROM calls WHERE id = $1", [id])))','if (!live)')
      if(mode==='candidate'){
        one('if (!result) throw new HttpError(409, "conflict");','if (!result) throw new HttpError(404, "not_found");')
        one('      await checkedFriendship(db, friendshipId, me);\n      await decideRing(db, services, friendshipId, me);','\n      await decideRing(db, services, friendshipId, me);')
      }
    }
    if(file==='t1-ended-pair.test.ts'){
      if(mode==='candidate')s=s.slice(0,s.lastIndexOf('});'))+readFileSync(dir+'/terminal.ts','utf8')+'\n});'
      one('    const { caller, callee, id } = await people.friendCall("ringing");',[
        '    const {Delivery}=await import("./delivery.js")',
        '    const sent=new Set<string>()',
        '    const orig=Delivery.prototype.voip',
        '    Delivery.prototype.voip=function(account,...args){sent.add(account);return orig.call(this,account,...args)}',
        '    const { caller, callee, id } = await people.friendCall("ringing").then(async result=>{',
        '      for(let i=0;i<300&&!sent.has(result.callee.accountId);i++)await delay(5)',
        '      expect(sent.has(result.callee.accountId)).toBe(true)',
        '      console.error("callee delivery finished before taking holder key")',
        '      return result',
        '    }).finally(()=>{Delivery.prototype.voip=orig});'].join('\n'))
    }
    if(s!==source)return s+'\nconsole.error("LOADED '+mode+' '+file+'");'
  }
}]}
