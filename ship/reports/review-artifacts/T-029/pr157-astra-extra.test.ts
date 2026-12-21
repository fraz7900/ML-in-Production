import {it,expect,vi} from "vitest";
import {NoticeQueue,NOTICE_SWEEP_BATCH as N,NOTICE_PENDING_CAP as cap} from "./consent/notice.js";
import {createLogging,NOTICE_WARN_INTERVAL_MS as T} from "./logging.js";
it("partial and full refusal at nonzero cursor, empty page, wrap", async()=>{
 const ids = Array.from({length:N*2},(_,i)=>"p"+String(i).padStart(4,"0"));
 const ran:string[]=[],cursors:string[]=[];
 const q = new NoticeQueue({find:async c=>{cursors.push(c);return ids.filter(x=>x>c).slice(0,N)},run:async id=>{if(id.startsWith("p")) ran.push(id)},onError:()=>{throw Error()}});
 async function page(room:number){
   q.pause(); for(let i=0;i<cap-room;i++)q.enqueue("x"+i);
   const found=await q.sweep(); q.resume();await q.drain();return found;
 }
 await page(N); expect(await page(0)).toEqual(ids.slice(N));expect(await page(N)).toEqual(ids.slice(N));
 expect(ran).toEqual(ids);expect(await page(0)).toEqual([]);
 await page(5);await page(0);await page(N-5);await page(0);await page(5);await page(0);await page(N);
 expect(cursors).toEqual(["",ids[N-1],ids[N-1],ids.at(-1),"",ids[4],ids[4],ids[N-1],ids[N-1],ids[N+4],ids[N+4]]);
 expect(ran).toEqual([...ids,...ids]);expect(await page(N)).toEqual(ids.slice(0,N));
});
it("independent throttling, precise expiry, unrelated warnings, no extra fields",()=>{
 const out:string[]=[];const l=createLogging(x=>out.push(x)); const clock=vi.spyOn(Date,"now");
 const codes=["notice_job_failed","notice_sweep_failed","notice_dropped"] as const;
 const expected:string[]=[];try{
 for(const now of [0,T-1,T,T+1,2*T]){
 clock.mockReturnValue(now);
 for(const code of codes){l.warnNotice(code);l.warnNotice(code);if(now%T===0)expected.push(code)}
 l.logger.error(new Error("acct_private fshp_private privateHandle"));l.warnDeliveryDropped(); l.warnRoomCleanup();
 expected.push("internal","delivery_dropped","room_cleanup_stuck");
 }
 expect(out).toEqual(expected.map(error=>JSON.stringify({error})+"\n"));
 }finally{clock.mockRestore()}
});
