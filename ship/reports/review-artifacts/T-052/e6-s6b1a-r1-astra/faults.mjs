// Vite pre-transform, memory only. Choose one by config filename.
const faults=[
 ["queue","if (more && !queue.drain) list.items.push(item);","if (false) list.items.push(item);"],
 ["queue","let must = first && turns.everyKind","let must = false"],
 ["all-queues",'result === "try_again"','result === "nothing_due"'],
 ["all-queues",'options.consentEra);','1);'],
 ["ended","WHERE account_b IN","WHERE account_a IN"],
 ["ended","UNION SELECT account_id FROM account_erasures",""]
]
export function mutant(n){
 const [file,from,to]=faults[n-1]
 return {plugins:[{name:"local-fault",enforce:"pre",transform(code,id){
  if(!id.endsWith("/safety/erase/"+file+".ts"))return
  if(!code.includes(from))throw Error("missing target")
  console.log("Injected",n,file,from,"=>",to)
  return {code:code.replace(from,to),map:null}
 }}],test:{testTimeout:60000,hookTimeout:15000}}
}
