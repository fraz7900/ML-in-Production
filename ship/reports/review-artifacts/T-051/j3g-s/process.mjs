import {spawn} from "node:child_process"
import {registerHooks,stripTypeScriptTypes} from "node:module"
import {readFileSync,writeSync} from "node:fs"
import {setTimeout as pause} from "node:timers/promises"
import {createServer} from "node:net"
import {fileURLToPath} from "node:url"
const mode=process.env.J3G_MODE
if(mode){
 registerHooks({load(url,ctx,next){
 if(!url.endsWith('/src/index.ts'))return next(url,ctx)
 let src=readFileSync(new URL(url),'utf8')
 const stop='void app.close().then'
 src=src.replace(stop,`void app.close().then(()=>{process._rawDebug("CLOSED", Date.now()); if("${mode}"!=="healthy")setInterval(()=>{},10000); if("${mode}"==="error")setTimeout(()=>{throw Error("probe")},150); if("${mode}"==="fail")throw Error("close")}).then`)
 src=src.replace("let configMissing", 'process._rawDebug("INIT");let configMissing')
 if(mode==='start')src=src.replace('let configMissing','await new Promise(r=>setTimeout(r,3000));let configMissing')
 if(mode==='noExit')src=src.replace('setTimeout(() => process.exit(code), 2_000).unref();','')
 writeSync(2,'LOADED '+mode+'\n')
 return {format:'module',shortCircuit:true,source:stripTypeScriptTypes(src,{mode:'transform'})}
 }})
}else{
 const {readConfig}=await import('./src/config.ts').catch(()=>import('../../projects/yaarian/services/backend/src/config.ts'))
 const url=new URL(readConfig().DATABASE_URL)
 if(url.hostname!=='127.0.0.1')throw Error()
 url.pathname='/yaarian_j3gs_test'
 for(const name of ['healthy','held','fail','error','second','start','noExit']){
 const server=createServer()
 await new Promise(r=>server.listen(0,'127.0.0.1',r))
 const port=server.address().port
 await new Promise(r=>server.close(r))
 const child=spawn(process.execPath,['--import','tsx','--import',fileURLToPath(import.meta.url),'src/index.ts'],{stdio:['ignore','pipe','pipe'],env:{...process.env,DEPLOY_ENV:'development',DATABASE_URL:url.href,PORT:String(port),J3G_MODE:name}})
 let out=''
 for(const pipe of [child.stdout,child.stderr])pipe.on('data',chunk=>out+=String(chunk))
 const exited=new Promise(r=>child.once('exit',(code,sig)=>r({code,sig})))
 try{
 for(let i=0;!out.includes(name==='start'?'INIT':'commit');i++){if(i>500||child.exitCode!==null)throw Error(out);await pause(20)}
 const t=Date.now()
 child.kill('SIGTERM')
 if(name==='second'){await pause(300);child.kill('SIGINT')}
 const result=await Promise.race([exited,pause(3500,'timeout',{ref:false})])
 console.log(name,result,Date.now()-t,'ms',out.trim(),out.includes('CLOSED')?Date.now()-Number(out.match(/CLOSED (\d+)/)[1]):'-')
 }finally{if(child.exitCode===null&&child.signalCode===null){child.kill('SIGKILL');await exited}}
 }
}
