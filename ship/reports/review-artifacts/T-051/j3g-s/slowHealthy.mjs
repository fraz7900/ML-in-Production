
import {readFileSync,appendFileSync} from 'node:fs'
import {registerHooks,stripTypeScriptTypes} from 'node:module'
registerHooks({load(url,ctx,next){
 if(!url.endsWith('/src/app.ts'))return next(url,ctx)
 let text=readFileSync(new URL(url),'utf8')
 if(!text.includes('await notice.close();'))throw Error('target')
 appendFileSync('../../../../data/j3g-S/child.log','slowHealthy\n')
 return {format:'module',shortCircuit:true,source:stripTypeScriptTypes(text.replace('await notice.close();','await new Promise(r=>setTimeout(r,2100)); await notice.close();'),{mode:'transform'})}
}})
