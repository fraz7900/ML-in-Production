export default {plugins:[{name:"omit-cleanup-insert",enforce:"pre",transform(code,id){
 if(!id.endsWith("/rooms/media.ts"))return;
 const target='await db.query("INSERT INTO room_cleanup (call_id) VALUES ($1) ON CONFLICT DO NOTHING", [callId]);';
 if(!code.includes(target)) throw Error("missing INSERT");
 console.log("Applied INSERT omission");
 return code.replace(target,"");
}}]}
