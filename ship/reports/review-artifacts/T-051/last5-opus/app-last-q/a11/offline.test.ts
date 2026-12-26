import {startApp} from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/test-support/realApp/world"
it("an unread inbox is unknown rather than empty",async()=>{
 jest.useFakeTimers()
 const a=startApp()
 try{
 await a.pass()
 await a.online()
 expect(a.server.requests.length).toBeGreaterThan(0)
 a.server.offline=true
 const requests=a.drawn().find(x=>typeof x.type==="string"&&x.props.onClick&&x.words==="Requests")
 requests.props.onClick({nativeEvent:{},persist(){},preventDefault(){},stopPropagation(){}})
 await a.pass()
 expect(a.text()).toContain("Check your connection")
 expect(a.text()).not.toContain("No requests waiting.")
 } finally {a.unmount();jest.useRealTimers()}
})
