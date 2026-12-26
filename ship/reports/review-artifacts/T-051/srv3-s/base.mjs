import {registerHooks,stripTypeScriptTypes} from 'node:module'
import {execFileSync} from 'node:child_process'
registerHooks({load(url,context,next){
 const name=url.match(/projects\/yaarian\/services\/backend\/src\/(app|delivery|auth\/revocations)\.ts(?:\?.*)?$/)
 if(!name)return next(url,context)
 const path=name[0].split('?')[0]
 console.log('BASE d4c1ef37',path)
 const ts=execFileSync('git',['show','d4c1ef37:'+path],{encoding:'utf8'})
 return {format:'module',source:stripTypeScriptTypes(ts,{mode:'transform'}),shortCircuit:true}
}})
