import fs from 'node:fs'
import {stripTypeScriptTypes} from 'node:module'
import {pathToFileURL} from 'node:url'
const url=new URL('../../projects/yaarian/scripts/check-image.ts',import.meta.url)
const src=stripTypeScriptTypes(fs.readFileSync(url,'utf8')).replaceAll('import.meta.url',JSON.stringify(url.href))
const fake=`const sample=execFileSync("git",["rev-parse",process.env.REV],{encoding:"utf8"}).trim()
const pkgs=JSON.parse(readFileSync(new URL("../package-lock.json",${JSON.stringify(url.href)}),"utf8")).packages
const dirs=runtimePackages(pkgs)
const docker=(...args)=>{
if(args.includes("find"))return [...dirs.map(p=>"/app/"+p),...missingEntries(ENTRIES,[])].join("\\n")
if(args.includes("{{.Size}}"))return "1"
if(args.includes("{{json .Config}}"))return JSON.stringify({Labels:{"org.opencontainers.image.revision":sample},Env:["YAARIAN_COMMIT="+sample]})
if(args.includes(name+"-versions"))return JSON.stringify(Object.fromEntries(dirs.map(p=>[p,pkgs[p].version])))
if(args.includes(name+"-migrations"))return JSON.stringify(committedMigrations("unknown"))
throw Error()
};`
let code=src.replace(/const docker = .*?;\n/,fake+'\n')
if(code===src||code.includes('execFileSync("docker"'))throw Error('no substitution')
if(process.env.BAD){
 const changed=code.replace('committedMigrations(label), applied','committedMigrations("unknown"), applied')
 if(code===changed)throw Error('no target')
 code='console.log("LOADED wrong revision");'+changed
}
try{await import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'))}
catch(e){console.log(e.message,e.actual);process.exitCode=1}
