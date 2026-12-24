import {RoomServiceClient} from 'livekit-server-sdk';
import {it,expect,vi,afterEach} from 'vitest';
import {liveKitMedia,retryRoomCleanup} from './rooms/media.ts';
import * as previous from './rooms/previous.ts';
afterEach(()=>vi.restoreAllMocks());
async function run(path,cut,at,fail=false,version={liveKitMedia,retryRoomCleanup}) {
 let now=0,sign=0,deleted=false,paused,asks=[],pending=path==='pending';
 vi.spyOn(performance,'now').mockImplementation(()=>now);
 const pool={query:async()=>({rows:[{call_id:'c'}]}),connect:async()=>({release(){},async query(sql,args){
  if(sql.includes('FOR NO KEY UPDATE'))now=500;
  if(cut===0 && sql.includes('SELECT identity'))now=500+at;
  if(sql.includes('attempts = attempts'))paused=args.slice(3);
  if(sql.startsWith('DELETE FROM room_provisioning'))pending=false;
  return {rows:sql.includes('SELECT identity')?[{identity:'a'},{identity:'b'}]:
   sql.includes('SELECT stale_sid')?(path==='stale'?[{stale_sid:'sid'}]:[]):
   sql.includes('SELECT nonce')?(pending?[{nonce:'n',state:'sending'}]:[]):
   sql.includes('SELECT 1 FROM calls')&&path==='ended'?[]:[{}]}
 }})};
 vi.spyOn(RoomServiceClient.prototype,'authHeader').mockImplementation(async function(grant){
   if(++sign===cut) now=500+at;
   if(fail && grant.roomCreate)throw new Error('signing failed');
   return {};
 });
 vi.spyOn(globalThis,'fetch').mockImplementation(async url=>{
  const method=url.split('/').pop(); asks.push([method,now]);
  if(method==='DeleteRoom'){deleted=true;return Response.json({code:'not_found'},{status:404})}
  return Response.json(method==='ListRooms'?{rooms:deleted?[]:[{name:'c',sid:'sid',metadata:'n'}]}:{});
 });
 const media=version.liveKitMedia({LIVEKIT_URL:'ws://127.0.0.1',LIVEKIT_API_KEY:'test',LIVEKIT_API_SECRET:'test'});
 await version.retryRoomCleanup({pool,media,config:{},warnRoomCleanup(){}});
 return {asks,paused};
}
for(const [path,n] of [['stale',7],['pending',6],['whole',5]]){
 for(let cut=1;cut<=n;cut++)for(const at of [3499,3500])it(path+' sign '+cut+' at '+at,async()=>{
  const {asks,paused}=await run(path,cut,at);
  expect(asks.every(([,t])=>t<4000)).toBe(true);
  if(at===3499)expect(asks.length).toBe(n);
  else {expect(asks.length).toBeLessThan(n);expect(paused).toEqual([true,5])}
 });
}
it('ended ignores clock',async()=>expect((await run('ended',1,8000)).asks.length).toBe(5));
for(const [name,version] of [['base',previous],['fix',undefined]])it(name+' expiration before close followed by signing error',async()=>{
 const {asks,paused}=await run('whole',0,4100,true,version);
 expect(asks).toEqual([]);
 expect(paused).toEqual([true,5]);
});
it('removal cutoff followed by a signing error still pauses',async()=>{
 const {asks,paused}=await run('whole',1,3500,true);
 expect(asks).toEqual([]);
 expect(paused).toEqual([true,5]);
});
