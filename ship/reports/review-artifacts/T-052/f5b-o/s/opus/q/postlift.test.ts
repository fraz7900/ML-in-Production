import {begin,end,step} from "../hij/phone2";
import {chat} from "./eyes";
beforeEach(()=>{begin();jest.spyOn(Math,"random").mockReturnValue(0.3)});
afterEach(end);
test("after known lift another new suspension bars on first real refusal",async()=>{
 const {t,done}=await chat();
 t.w.suspended=true;t.cut();await t.front();await step(350);expect(t.barred()).toBe(true);
 t.w.suspended=false;await t.front();await step(500);expect(t.barred()).toBe(false);
 t.w.suspended=true;await t.front();await step(500);expect(t.barred()).toBe(true);
 done()
})