const faults = {
  unrelated:["last-step","a.id IN (${friendship}.account_a, ${friendship}.account_b)","a.id NOT IN (${friendship}.account_a, ${friendship}.account_b)"],
  otherpair:["last-step","WHERE f.id = $1 AND","WHERE $1::text IS NOT NULL AND"],
  waits:["last-step",'if (!pair) return "nothing_left"','if (!pair) return "deleted"'],
  wrongside:["last-step",'x.${column} =','x.${table === "calls" ? "callee" : column} ='],
  globalcode:["invitations","i.after_account_id = ${account}","i.after_account_id IS NOT NULL"],
  allaccounts:["last-step","WHERE a.id = $1 AND","WHERE $1::text IS NOT NULL AND"],
  barred:["last-step","AND ${account}.erased_at IS NULL","AND ${account}.erased_at IS NULL AND ${account}.status = 'closed'"]
};
import probe from "./probe.mjs";
const f=process.env.FAULT;
export default {test:{testTimeout:15000,hookTimeout:15000},plugins:[{
  name:"review",enforce:"pre",transform(code,id) {
    const [file,from,to]=faults[f];
    if(!id.endsWith("/"+file+".ts"))return;
    if(code.split(from).length!==2)throw Error("not unique "+from);
    return 'console.log("LOADED '+f+'");\n'+code.replace(from,to);
  }
},...(process.env.PROBE?probe.plugins:[])]};
