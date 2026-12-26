import {startApp} from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/test-support/realApp/world"
import {ApiClient} from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/src/api/client"
import {StyleSheet,useColorScheme} from "react-native"
import {KEEP_ACCOUNT,DELETE_ENTRY,DELETE_FOR_GOOD} from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/src/viewmodel/deletionTexts"
import {UPDATE_LINE} from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/src/viewmodel/updateTexts"
let a
beforeEach(async()=>{jest.useFakeTimers();useColorScheme.mockReturnValue("dark");a=startApp();await a.pass();await a.online()})
afterEach(()=>{a.unmount();jest.restoreAllMocks();jest.useRealTimers()})
const host=()=>a.drawn().filter(x=>typeof x.type==="string")
const text=w=>host().find(x=>x.type.endsWith("Text")&&x.words===w)
const style=x=>StyleSheet.flatten(x.props.style)||{}
const button=w=>host().find(x=>x.props.onClick&&x.words===w)
async function tap(w){
 button(w).props.onClick({nativeEvent:{},persist(){},stopPropagation(){},preventDefault(){}})
 await a.pass()
}
it("lifted update line fits above title at double size, even assuming one line of one em",async()=>{
 a.server.refusal="client_too_old"
 await tap("Requests")
 await tap("Not now")
 const banner=host().find(x=>x.words===UPDATE_LINE&&style(x).position==="absolute")
 const header=host().find(x=>x.words==="Requests"&&style(x).paddingTop)
 expect(style(banner).top+2*style(text(UPDATE_LINE)).fontSize).toBeLessThanOrEqual(style(header).paddingTop)
})
it("dark selected languages remain readable while saving",async()=>{
 await tap("Settings")
 await tap("Edit your profile")
 const save=jest.spyOn(ApiClient.prototype,"saveMyProfile").mockImplementation(()=>new Promise(()=>{}))
 await tap("Save profile")
 expect(save).toHaveBeenCalledTimes(1)
 expect(button("English").props.accessibilityState).toMatchObject({selected:true,disabled:true})
 const lum=hex=>[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)/255).reduce((s,c,i)=>s+[.2126,.7152,.0722][i]*(c<=.04045?c/12.92:((c+.055)/1.055)**2.4),0)
 const pair=[style(text("English")).color,style(button("English")).backgroundColor]
 console.log(pair)
 const [low,high]=pair.map(lum).sort((a,b)=>a-b)
 expect((high+.05)/(low+.05)).toBeGreaterThanOrEqual(4.5)
})
it("keep account changes visually beyond colour while deletion pending",async()=>{
 await tap("Settings")
 await tap(DELETE_ENTRY)
 await a.pass(1500)
 const nonColour=o=>Object.fromEntries(Object.entries(o).filter(([k])=>!/color/i.test(k)))
 const look=()=>[nonColour(style(button(KEEP_ACCOUNT))),nonColour(style(text(KEEP_ACCOUNT))),button(KEEP_ACCOUNT).words]
 const before=look()
 jest.spyOn(ApiClient.prototype,"deleteAccount").mockImplementation(()=>new Promise(()=>{}))
 await tap(DELETE_FOR_GOOD)
 expect(button(KEEP_ACCOUNT).props.accessibilityState.disabled).toBe(true)
 expect(look()).not.toEqual(before)
})
