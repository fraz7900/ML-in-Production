export default {plugins:[{ name:"review-copy", enforce:"pre", transform(code,id){
 if(!id.endsWith("/src/calls/routes.ts")) return
 const changes = process.argv.includes("timer") ? [
 ["config.CALL_RING_TIMEOUT_SECONDS * 1000","config.CALL_RING_TIMEOUT_SECONDS * 2000"]
 ] : [
 [" && row.planned_end_at instanceof Date) {",") {"],
 ["ELSE '-infinity'::timestamptz","ELSE 'infinity'::timestamptz"],
 ["ring_expires_at <= clock_timestamp() THEN 'expired'","ring_expires_at <= clock_timestamp() THEN 'ringing'"]
 ]
 for(const [a,b] of changes){
   if (!code.includes(a)) throw Error(a)
   console.log("changed",code.split(a).length-1,a)
   code=code.replaceAll(a,b)
 }
 return code
}}]}
