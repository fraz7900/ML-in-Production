import {registerHooks} from "node:module"
import {appendFileSync} from "node:fs"
const name=new URL(import.meta.url).searchParams.get('name')
registerHooks({load(url,ctx,next){
 const loaded=next(url,ctx)
 if(!url.split('?')[0].endsWith('/src/staff/main.ts'))return loaded
 const source=String(loaded.source)
 const [from,to]={
 "main-invitation-not-given":[/invitationRequired:\s*config\.INVITATION_REQUIRED,/,""],
 "main-line-when-left-only":[/endedBySignal\s*&&/,""],
 "main-code-unknown-unknown":[/closed_code_unknown:/,"unused_code_unknown:"]
 }[name]
 const changed=source.replace(from,to)
 if(changed===source)throw Error("missed "+name)
 return {...loaded,source:'import {appendFileSync as childMark} from "node:fs";childMark('+JSON.stringify(new URL("marks.txt",import.meta.url).pathname)+',"LOADED '+name+'\\n");'+changed}
}})
