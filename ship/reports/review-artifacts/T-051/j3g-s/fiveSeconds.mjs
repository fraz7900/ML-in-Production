
import {readFileSync,appendFileSync} from 'node:fs'
import {registerHooks,stripTypeScriptTypes} from 'node:module'
registerHooks({load(url,ctx,next){
 if(!url.endsWith('/src/index.ts'))return next(url,ctx)
 let text=readFileSync(new URL(url),'utf8')
 if(!text.includes('setTimeout(() => process.exit(code), 2_000).unref();'))throw Error('target')
 appendFileSync('../../../../data/j3g-S/child.log','fiveSeconds\n')
 return {format:'module',shortCircuit:true,source:stripTypeScriptTypes(text.replace('setTimeout(() => process.exit(code), 2_000).unref();','setTimeout(() => process.exit(code), 5_000).unref();'),{mode:'transform'})}
}})
