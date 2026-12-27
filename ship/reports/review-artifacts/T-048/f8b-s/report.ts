test("Astra retry after sign-out cannot restore report text", async()=>{
 const {t,form}=sent("chat");
 await t.timeout();form.unmount();
 expect(t.box.getSnapshot()).toHaveLength(1);
 const retry=t.box.retry(FRIEND);
 expect(t.fetchImpl).toHaveBeenCalledTimes(2);
 t.box.close();
 const retained=()=>Object.entries(t.box).filter(([name,v])=>v instanceof Map && JSON.stringify([...v]).includes(WORDS)).map(([name])=>name);
 expect(retained()).toEqual([]);
 await t.answer(1,false); await retry;
 expect(t.box.getSnapshot()).toEqual([]);
 expect(retained()).toEqual([]);
});
test.each([true,false])("Astra second attempt ends after retype, accepted=%s",async accepted=>{
 const {t,form}=sent("m1");
 await t.timeout();form.press("Send report");
 expect(t.fetchImpl).toHaveBeenCalledTimes(2);
 await t.answer(0);
 expect(t.draft("m1")).toBe("");
 form.unmount();
 const fresh=t.form("m1");
 fresh.type(WORDS);
 expect(t.draft("m1")).toBe(WORDS);
 await t.answer(1,accepted);
 expect(t.draft("m1")).toBe(accepted?"":WORDS);
});
test.each([true,false])("Astra 579 another open message and equal fallback, changed=%s",async changed=>{
 const {t,form}=sent("m1");
 await t.timeout();form.unmount();
 const other=t.form("m2");
 expect(other.words()).toBe(WORDS);
 if(changed){other.type(CHANGED);other.type(WORDS)}
 await t.answer(0);
 expect([other.words(),t.draft("m1"),t.box.draft(FRIEND)]).toEqual([WORDS,"",WORDS]);
});
test.each(PLACES)("Astra changed unsent draft stays through Close and late reply %s",async at=>{
 const {t,form}=sent(at);await t.timeout();form.type(CHANGED);form.unmount();t.box.dismiss(FRIEND);
 await t.answer(0);
 expect([t.draft(at),t.box.draft(FRIEND)]).toEqual([CHANGED,CHANGED]);
});
