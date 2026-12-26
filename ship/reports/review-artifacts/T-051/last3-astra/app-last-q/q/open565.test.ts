import {begin,end,step,FRIENDS,HISTORY,STATUS} from "../hij/phone2";
import {chat,WORDS} from "./eyes";
beforeEach(()=>{begin();jest.spyOn(Math,"random").mockReturnValue(0.3)});
afterEach(end);
test("accepted reconnect after lift, older refusals cannot close the open report",async()=>{
 const {t,e,done}=await chat();await e.tap("Report message",1);await step(650);await e.type(WORDS,"still writing");
 t.w.wait.set(FRIENDS,6000);t.w.wait.set(HISTORY,6000);t.w.wait.set(STATUS,6500);t.w.suspended=true;t.cut();await t.front();await step(100);
 t.w.wait.delete(STATUS);t.w.suspended=false;t.w.wait.delete(FRIENDS);t.w.wait.delete(HISTORY);
 await t.run(4500,()=>{},100);console.log("before",t.online(),t.all.slice(-6),e.text());expect(t.online()).toBe(true);expect(e.field(WORDS)?.props.value).toBe("still writing");
 await t.run(3000,()=>{},50);console.log("after",t.asked,t.all.slice(-6),e.text());expect(e.field(WORDS)?.props.value).toBe("still writing");done()
})
