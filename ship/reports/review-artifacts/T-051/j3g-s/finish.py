from run import *
s='src/stop-shutdown.test.ts'
i='src/index-shutdown.test.ts'
def fault(name,file,a,b,pattern):
 os.environ['CASE']=json.dumps(dict(name=name,file=file,a=a,b=b))
 run(name,vit+['--config',str(d/'config.mjs'),file,'-t',pattern])
 assert name in (d/'loaded.log').read_text().splitlines()
try:
 fault('noResponse',s,'"x".repeat(4 * 1024 * 1024)','new Promise(() => {})','481/451')
 for mode in ['slowHealthy','fiveSeconds','noFallback']:
  # Load this hook only into the real index child.
  hook=d/(mode+'.mjs')
  before,after=('await notice.close();','await new Promise(r=>setTimeout(r,2100)); await notice.close();') if mode=='slowHealthy' else ('setTimeout(() => process.exit(code), 2_000).unref();','' if mode=='noFallback' else 'setTimeout(() => process.exit(code), 5_000).unref();')
  src='app' if mode=='slowHealthy' else 'index'
  hook.write_text(f"""
import {{readFileSync,appendFileSync}} from 'node:fs'
import {{registerHooks,stripTypeScriptTypes}} from 'node:module'
registerHooks({{load(url,ctx,next){{
 if(!url.endsWith('/src/{src}.ts'))return next(url,ctx)
 let text=readFileSync(new URL(url),'utf8')
 if(!text.includes('{before}'))throw Error('target')
 appendFileSync('../../../../data/j3g-S/child.log','{mode}\\n')
 return {{format:'module',shortCircuit:true,source:stripTypeScriptTypes(text.replace('{before}','{after}'),{{mode:'transform'}})}}
}}}})
""")
  key='"tsx", "src/index.ts"'
  fault(mode,i,key,'"tsx", "--import", "'+str(hook)+'", "src/index.ts"','healthy SIGTERM' if mode=='slowHealthy' else 'falls silent')
  assert mode in (d/'child.log').read_text().splitlines()
finally:
 sp.run(['python3',str(d/'run.py'),'drop'],check=True)
