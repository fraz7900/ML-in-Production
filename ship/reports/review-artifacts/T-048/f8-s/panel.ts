test.each([WORDS,""])("edited after timeout, original '%s'",async(initial)=>{
  const t=world(), f=t.form();
  f.open();
  f.field().onChange!(initial);
  f.press("Send report");
  expect(t.fetchImpl).toHaveBeenCalledTimes(1);
  await jest.advanceTimersByTimeAsync(SAFETY_ANSWER_LIMIT_MS);
  f.field().onChange!(CHANGED);
  expect(f.field().value).toBe(CHANGED);
  await t.accept(0);
  expect(f.field().value).toBe(CHANGED);
  f.press("Send report");
  expect(t.fetchImpl).toHaveBeenCalledTimes(2);
  await t.accept(1);
});
test.each(["session","late first","second first","reject second"])("two equal requests %s",async(order)=>{
  const t=world(), f=t.form();
  f.open();
  f.field().onChange!(WORDS);
  f.press("Send report");
  await jest.advanceTimersByTimeAsync(SAFETY_ANSWER_LIMIT_MS);
  f.field().onChange!(CHANGED);
  f.field().onChange!(WORDS);
  f.press("Send report");
  expect(t.fetchImpl).toHaveBeenCalledTimes(2);
  expect(t.fetchImpl.mock.calls[0]![1]?.body).toBe(t.fetchImpl.mock.calls[1]![1]?.body);
  f.unmount();
  if(order==="session") t.box.close();
  if(order==="second first") await t.accept(1);
  await t.accept(0);
  if(order==="reject second") await t.refuse(1);
  else if(order!=="second first") await t.accept(1);
  expect(t.box.draftFor(FRIEND,CHAT)).toBe("");
  expect(t.box.getSnapshot()).toEqual([]);
  expect((t.box as any).submittedDrafts.size).toBe(0);
});
test.each(["success","Close","retry"])("changed inherited fallback survives %s",async(order)=>{
  const t=world(), f=t.form();
  t.box.setDraftFor(FRIEND,"profile\0",WORDS);
  f.open();
  expect(f.field().value).toBe(WORDS);
  f.press("Send report");
  await jest.advanceTimersByTimeAsync(SAFETY_ANSWER_LIMIT_MS);
  f.unmount();
  t.box.setDraftFor(FRIEND,"profile\0",CHANGED);
  if(order==="success") await t.accept(0);
  if(order==="Close") t.box.dismiss(FRIEND);
  if(order==="retry") {
    const p=t.box.retry(FRIEND);
    await t.accept(1);
    await p;
  }
  expect(t.box.draft(FRIEND)).toBe(CHANGED);
  expect(t.box.draftFor(FRIEND,"profile\0")).toBe(CHANGED);
  expect((t.box as any).submittedDrafts.size).toBe(0);
});
