import { startApp } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/test-support/realApp/world"
import { ApiClient } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/src/api/client"
import { ApiError } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/src/api/errors"
import { PROFILE_GONE_TEXT } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/src/viewmodel/goneTexts"
beforeEach(()=>jest.useFakeTimers())
afterEach(()=>{jest.restoreAllMocks();jest.useRealTimers()})
it("a prior tap's late not-found cannot close the newly verified same profile and report",async()=>{
 const a=startApp()
 try {
 await a.pass()
 await a.online()
 async function press(label:string){
 const b=a.drawn().find(x=>typeof x.type==="string"&&x.touchable&&x.props.onClick&&x.words.startsWith(label))
 if(!b) throw Error("missing "+label+" "+a.text())
 b.props.onClick({nativeEvent:{},persist(){},stopPropagation(){},preventDefault(){}})
 await a.pass()
 }
 for(const label of ["Find friends","Music","Browse","Show more"]) await press(label)
 let release
 const get=jest.spyOn(ApiClient.prototype,"getProfile").mockImplementationOnce(()=>new Promise((_,reject)=>release=()=>reject(new ApiError("not_found",404))))
 await press("quiet_owl")
 await press("Back")
 await press("quiet_owl")
 expect(get).toHaveBeenCalledTimes(2)
 await expect(get.mock.results[1].value).resolves.toMatchObject({handle:"quiet_owl"})
 await press("Report")
 expect(a.text()).toContain("Send report")
 release()
 await a.pass()
 expect(a.text()).not.toContain(PROFILE_GONE_TEXT)
 expect(a.text()).toContain("Send report")
 } finally {a.unmount()}
})
