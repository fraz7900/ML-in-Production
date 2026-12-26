import {AuthController} from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/src/session/authController"
import {SessionStore} from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/src/session/sessionStore"
import {connectEvents} from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/src/events/eventSocket"
import {memoryStorage,sessionOf,tokenFor} from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/test-support/storageFakes"
import {INSTALL_ID,TOKEN} from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/test-support/fixtures"
beforeEach(()=>jest.useFakeTimers())
afterEach(()=>jest.useRealTimers())
const start=async (fail=true)=>{
 const store=new SessionStore(memoryStorage({"yaarian.installId":INSTALL_ID,"yaarian.session":JSON.stringify(sessionOf("A"))}),()=>INSTALL_ID)
 const times=[]
 const zero=Date.now()
 const auth=new AuthController(store,jest.fn(),undefined,undefined,{chance:()=>0.5,monotonicNow:()=>Date.now()-zero,api:{
 renewSession:async()=>({expiresAt:new Date(Date.now()+30*86400000).toISOString()}),
 accountStatus:async()=>{times.push(Date.now()-zero);if(fail)throw Error("offline");return {status:"active"}}
 } as never})
 await auth.load()
 await jest.advanceTimersByTimeAsync(0)
 return {auth,times}
}
it("D-528 only refusals, no return or acceptance, no second automatic check within five minutes",async()=>{
 const {auth,times}=await start()
 auth.connectionRefused(tokenFor("A"),false)
 await jest.advanceTimersByTimeAsync(299999)
 expect(times).toEqual([5000])
})
it("D-533 first reconnection stays spread when loss and foreground coincide",async()=>{
 let front, socket, attempts=0
 const stop=connectEvents({url:"wss://example.test",token:TOKEN,chance:()=>0.5,onEvent:jest.fn(),onStatus:jest.fn(),onForeground:f=>{front=f;return ()=>{}},createSocket:()=>{attempts++;return socket={protocol:"yaarian.v1",close(){}} as never}})
 socket.onopen()
 await jest.advanceTimersByTimeAsync(120000)
 socket.onclose()
 front()
 await jest.advanceTimersByTimeAsync(1)
 stop()
 expect(attempts).toBe(1)
})
it("one awake day of immediate refusals at midpoint draws, no user actions",async()=>{
 const {auth,times}=await start()
 let attempts=0
 const stop=connectEvents({url:"wss://example.test",token:TOKEN,chance:()=>0.5,onEvent:jest.fn(),onStatus:s=>{if(s==="closed"&&attempts===3)auth.connectionRefused(tokenFor("A"),false)},createSocket:()=>{attempts++;const socket={close(){}};setTimeout(()=>socket.onclose(),1);return socket as never}})
 await jest.advanceTimersByTimeAsync(86400000)
 console.log({attempts,checks:times.length,first:times.slice(0,4)})
 stop()
 auth.connectionOpened()
 expect(attempts).toBeGreaterThan(3800)
})
