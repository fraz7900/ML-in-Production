import fs from 'node:fs'
const dir='data/f6d-s/'
function adapt(from,to,fn){fs.writeFileSync(dir+to+'.mts',fn(fs.readFileSync(dir+from+'.mts','utf8')))}
adapt('overflow','full',s=>s.replace('sover','sfull').replace('list.push([args[0],page])','list.push([args.slice(0,-1),page])').replace('if(id!==\'05501\')','if(id==="05501" && !list.at(-1).second){list.at(-1).second=true;list.at(-1)[1].unshift(id)}\n if(id!=="05501")').replace('failed IDs so far\',seen.size','failed IDs so far\',seen.size,(await p.query("SELECT chat_erased_at IS NOT NULL AS stamped FROM friendships WHERE id=\'05501\'")).rows'))
adapt('holds','traced',s=>s.replace('sholds','strace').replace('BEGIN PERFORM pg_sleep(0.81)','BEGIN RAISE NOTICE \'deferred cap %\',current_setting(\'statement_timeout\'); PERFORM pg_sleep(0.81)').replace('const step=eraseChatStep(p',`console.log((await q("select version()")).rows)
const trace={async connect(){
 const c=await p.connect()
 c.once('notice',n=>console.log(n.message))
 return new Proxy(c,{get(t,k){
 if(k==='query')return r=>{console.log(elapsed(),r.text.trim().split("\\n")[0],r.query_timeout);return t.query(r)}
 if(k==='release')return err=>{console.log('release',err?.message);t.release(err)}
 return t[k]
 }})
}}
const step=eraseChatStep(trace`))
