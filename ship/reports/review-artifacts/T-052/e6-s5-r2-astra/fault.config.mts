import config from './probe.config.mts'
export default {...config,root:process.cwd(),plugins:[{
 name:'plant',enforce:'pre',transform(code,id){
  if(!id.endsWith('/src/lock-sites.ts'))return
  const [before,after]=process.env.PLANT==='route'
    ? ['file !== "db.ts" && file !== "safety/erase/call-step.ts"', 'file !== "calls/routes.ts" && file !== "db.ts" && file !== "safety/erase/call-step.ts"']
    : ['.includes(orderedKey)', '.includes("pg_advisory_xact_lock(")']
  if(!code.includes(before))throw new Error('missing plant target')
  return 'console.log("loaded '+process.env.PLANT+'");\n'+code.replace(before,after)
 }
}]}
