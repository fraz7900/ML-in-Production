// Only use the CLI's own admin psql invocation and its project, never echo its arguments or SQL results except counts.
import cp from "node:child_process";
import {syncBuiltinESMExports} from "node:module";
const spawn=cp.spawn;
const mode=process.argv.at(-1);
let inspect, watching=false, observers=0;
cp.spawn=(bin,args,opts)=>{
  if(bin!=="docker" || args[0]!=="compose") return spawn(bin,args,opts);
  if(args.includes("stop") && args.at(-1)==="redis") {
    inspect("at Redis stop");
    watching=false;
  }
  if(args.includes("stop") && args.at(-1)==="postgres") inspect("at Postgres stop");
  const child=spawn(bin,args,opts);
  if(!args.at(-1).startsWith("psql")) return child;
  inspect=label=>{
    const query=`SELECT
      (SELECT count(*) FROM pg_trigger WHERE tgname='hold'),
      (SELECT count(*) FROM pg_proc WHERE proname='hold'),
      (SELECT count(*) FROM pg_stat_activity WHERE query LIKE 'INSERT INTO messages%' AND wait_event='PgSleep');`;
    const r=cp.spawnSync(bin,args,{...opts,encoding:"utf8",input:query});
    console.log("PROBE trigger | function | sleeping INSERTs",label,/^\d+\|\d+\|\d+$/.test(r.stdout.trim())?r.stdout.trim():"unavailable");
  };
  const end=child.stdin.end.bind(child.stdin);
  child.stdin.end=(sql,...rest)=>{
    if(sql?.includes("CREATE TRIGGER hold")) watching=true;
    if(watching && sql?.includes("SELECT pid FROM pg_stat_activity")) {
      observers++;
      if(mode==="throw") {
        if(observers===2) inspect("while observer fails");
        return end("SELECT 1 WHERE false;\n",...rest);
      }
    }
    if(sql?.includes("pg_cancel_backend")) inspect("before cancel");
    if(sql?.includes("DROP TRIGGER")) {
      if(mode==="drop") return end("SELECT 1/0;\n",...rest);
      child.on("close",()=>inspect("after drop"));
    }
    return end(sql,...rest);
  };
  return child;
};
syncBuiltinESMExports();
