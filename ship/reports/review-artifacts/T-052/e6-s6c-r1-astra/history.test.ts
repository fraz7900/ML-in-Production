import {describe,it,expect} from "vitest";
import {eraseChatStep} from "@src/safety/erase/chat-step.js";
import {eraseConsentStep,consentEraseWorkSql} from "@src/safety/erase/consent-step.js";
import {finishAccountStep,eraseBarePairStep} from "@src/safety/erase/last-step.js";
import {lastStepWorld} from "@src/safety/erase/test-last-step.js";
describe("Astra joins",()=>{
 const w=lastStepWorld({chat:eraseChatStep,consent:eraseConsentStep});
 it("checks the stamp after each step and after the last two holds",async()=>{
  const [d,l]=await w.two(), id=await w.friends(d,l);
  const [other]=await w.two();
  expect((await w.people.send("POST","/v1/reports",other,{targetAccountId:d.accountId,context:"profile",category:"other"})).statusCode).toBe(204);
  await w.remove(d);
  const stamp=async()=> (await w.sql("SELECT erased_at FROM accounts WHERE id=$1",[d.accountId]))[0].erased_at;
  async function check(status){
    expect(await stamp()).toBeNull();
    const result=await finishAccountStep(w.pool,d.accountId);
    console.log(status,result);
    expect(result).toBe(status);
    if(status!=="erased")expect(await stamp()).toBeNull();
  }
  await check("not_due");
  for(const step of Object.values(w.STEPS)){await step(id);await check("not_due")}
  expect(await eraseBarePairStep(w.pool,id)).toBe("waits");
  await check("not_due");
  await w.profile(d);await check("waits");
  expect(await eraseBarePairStep(w.pool,id)).toBe("deleted");
  await check("waits");await w.requestsGone(d);await check("waits");await w.hashesGone();await check("erased");
  const done=await stamp();expect(done).toBeTruthy();
  expect(await finishAccountStep(w.pool,d.accountId)).toBe("already_done");
  expect(await stamp()).toEqual(done);
 });
 it("consent rollback holds bare row, clean row survives no extra time gate",async()=>{
  const [d,l]=await w.two(), id=await w.friends(d,l);
  await w.erased(d);await w.STEPS.chat(id);await w.STEPS.call(id);
  await w.sql("UPDATE friendships SET warmed_up_at=since WHERE id=$1",[id]);
  const [{era}]=await w.sql("SELECT era FROM consent_era");
  let hits=0;
  const tapped=w.justBefore(/UPDATE friendships f SET/,async()=>{hits++;await w.sql("UPDATE erase_line SET line=now()-interval '710 hours'")});
  const result=await eraseConsentStep(tapped,id,Number(era));
  expect(hits).toBe(1);expect(result.status).toBe("not_due");
  const left=async()=> (await w.sql("SELECT "+consentEraseWorkSql("f")+" AS work FROM friendships f WHERE id=$1",[id]))[0].work;
  expect(await left()).toBe(true);
  expect(await eraseBarePairStep(w.pool,id)).toBe("waits");
  await w.sql("UPDATE erase_line SET line=now()+interval '1 hour'");
  await w.STEPS.consent(id);expect(await left()).toBe(false);
  await w.sql("UPDATE erase_line SET line=now()-interval '710 hours'");
  expect(await eraseBarePairStep(w.pool,id)).toBe("deleted");
 })
})
