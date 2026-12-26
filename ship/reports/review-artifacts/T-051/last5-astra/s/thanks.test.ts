// Review only (258e6b2f): guards of the report form, Back, Block and the late answers, one after the other; and a real suspension after a lift.
import { begin, end, phone2, dice, step, FRIENDS, HISTORY, STATUS } from "../hij/phone2";
import { no, said } from "../hij/app";
import { finger } from "./finger";
import { M, REPORTS, BLOCKS, WORDS, chat } from "./eyes";
beforeEach(() => { begin(); jest.spyOn(Math, "random").mockReturnValue(0.3); said.length = 0; });
afterEach(end);
const THANKS = "Thanks, we received your report.";
type Chat = Awaited<ReturnType<typeof chat>>;
const host = (c: Chat, label: string) => { const one = c.t.s.button(label); if (one === undefined) throw new Error("no " + label); return one.props as Record<string, any>; };


test.each(["chat","Friends","Settings","Find friends","Requests"])("receipt on %s",async tab=>{
 const c=await chat();try{
 c.t.w.wait.set(REPORTS,3000);await c.e.tap("Report message",1);await step(650);await c.e.tap("Harassment");await c.e.type(WORDS,"held");await c.e.tap("Send report");await step(700);await c.e.tap("Back");
 if(tab!=="chat"){await step(750);await c.e.tap("Back");if(tab!=="Friends")await c.e.tap(tab)}
 await step(4000);
 const live=c.t.s.hosts().filter(h=>h.props.accessibilityLiveRegion==="polite"&&c.t.s.words(h).includes(THANKS));
 console.log(tab,c.e.text(),said,live.length);expect(c.e.text().split(THANKS)).toHaveLength(2);
 if(tab==="Settings"){await c.e.tap("Edit your profile");await step(300);console.log("edit",c.e.text());expect(c.e.text()).not.toContain(THANKS)}
 }finally{c.done()}
})
