it.each(["old first", "new first", "new fails"])("481: an earlier omission cannot prove the failure (%s)",async(order)=>{
  const a=await app();
  try {
    await a.press("calm_fox");
    const finish=a.held(REMOVE,failed);
    await a.remove();
    const before=a.sent(LIST);
    const old=a.held(LIST,()=>jsonResponse({items:[OWL]}));
    await a.press("Back");
    expect(a.sent(LIST)).toBe(before+1);
    const fresh=a.held(LIST,order==="new fails"?failed:()=>jsonResponse({items:[FOX,OWL]}));
    finish();
    await a.pass(200);
    expect(a.sent(LIST)).toBe(before+2);
    expect(a.text()).toContain(UNKNOWN);
    if(order==="new first") fresh(); else old();
    await a.pass(200);
    expect(a.text()).toContain(UNKNOWN);
    expect(a.text()).not.toContain(REMOVED);
    if(order==="new first") old(); else fresh();
    await a.pass(200);
    expect(a.text()).toContain(UNKNOWN);
    expect(a.buttons("calm_fox")).toHaveLength(order==="new fails"?0:1);
    a.good(LIST,{items:[OWL]});
    await a.reconnect();
    expect(a.text()).toContain(REMOVED);
    a.good(LIST,{items:[FOX,OWL]});
    await a.reconnect();
    expect(a.text()).not.toContain(REMOVED);
    a.good(LIST,{items:[OWL]});
    await a.reconnect();
    expect(a.text()).not.toContain(REMOVED);
  } finally {a.end();}
});
it("a successful fresh omission wins over late inclusion",async()=>{
  const a=await app();
  try {
    await a.press("calm_fox");
    const finish=a.held(REMOVE,failed);
    await a.remove();
    const old=a.held(LIST,()=>jsonResponse({items:[FOX,OWL]}));
    await a.press("Back");
    a.good(LIST,{items:[OWL]});
    finish();
    await a.pass(200);
    expect(a.text()).toContain(REMOVED);
    old();
    await a.pass(200);
    expect(a.text()).toContain(REMOVED);
    expect(a.buttons("calm_fox")).toHaveLength(0);
  } finally {a.end();}
});
it("two remounts and first success only on second remount",async()=>{
  const a=await app({},true);
  try {
    const finish=await after404(a);
    finish();
    await a.pass(200);
    await a.again();
    expect(removalsOf(a.scope!).get(FRIENDSHIP)?.overAt).toBe(0);
    a.good(LIST,{items:[FOX,OWL]});
    a.good(HISTORY,{items:[makeMessage("back","2026-12-26T00:00:00.000Z",FRIEND)]});
    await a.again();
    await a.press("calm_fox");
    expect(a.text()).toContain("hello back");
  } finally {a.end();}
});
it.each([false,true])("482: remembered later acceptance survives old success when profile was closed, listed %s",async(listed)=>{
  const a=await app({[REQUESTS]:{items:[OLD]}},true);
  try {
    const late=await backWhileRemoving(a,ok);
    a.good(LIST,{items:[OWL]});
    await a.pass(SAFETY_ANSWER_LIMIT_MS);
    expect(a.text()).toContain(REMOVED);
    a.good(REQUESTS,{items:[OLD,{...NEW,status:"accepted"}]});
    if(listed) a.good(LIST,{items:[OWL,FOX_AGAIN]}); else a.no(LIST,503);
    await a.profile();
    expect(a.offered()).toBe(false);
    expect(isKnownFriend(a.scope!,FRIEND)).toBe(true);
    await a.press("Back");
    a.no(REQUESTS,503);
    a.no(LIST,503);
    late();
    await a.pass(200);
    await a.press("calm_fox");
    await a.pass(700);
    const offered=a.offered();
    await a.press("Block");
    const warns=a.text().includes(BLOCK_CHAT_TEXT);
    expect({offered,warns}).toEqual({offered:false,warns:true});
  } finally {a.end();}
});
it("482: send again on this phone, read acceptance, Back, late success, reopen during slow reads",async()=>{
  const a=await app({[REQUESTS]:{items:[OLD]}},true);
  try {
    const late=await backWhileRemoving(a,ok);
    a.good(LIST,{items:[OWL]});
    await a.pass(SAFETY_ANSWER_LIMIT_MS);
    expect(a.text()).toContain(REMOVED);
    await a.profile();
    expect(a.offered()).toBe(true);
    a.good(ASK,NEW);
    await a.press(DISCOVERY_LABELS.sendRequest);
    expect(a.sent(ASK)).toBe(1);
    expect(a.text()).toContain("Friend request sent.");
    await a.pass(5000);
    const accepted={...NEW,status:"accepted"};
    a.good(REQUESTS,{items:[OLD,accepted]});
    const pending: Array<()=>void>=[];
    a.answers.set(LIST,()=>new Promise(resolve=>pending.push(()=>resolve(jsonResponse({items:[FOX_AGAIN,OWL]})))));
    await a.reconnect();
    expect(pending.length).toBeGreaterThan(0);
    expect(a.offered()).toBe(false);
    expect(isKnownFriend(a.scope!,FRIEND)).toBe(true);
    expect(wasAsked(a.scope!,FRIEND)).toBe(false);
    await a.press("Back");
    const reread=a.held(REQUESTS,()=>jsonResponse({items:[OLD,accepted]}));
    late();
    await a.pass(200);
    expect(removalsOf(a.scope!).get(FRIENDSHIP)?.done).toBe(true);
    await a.press("calm_fox");
    await a.pass(700);
    const offered=a.offered();
    await a.press("Block");
    const warns=a.text().includes(BLOCK_CHAT_TEXT);
    a.good(LIST,{items:[FOX_AGAIN,OWL]});
    reread();
    pending.forEach(finish=>finish());
    await a.pass(500);
    const later=a.text().includes(BLOCK_CHAT_TEXT);
    expect({offered,warns,later}).toEqual({offered:false,warns:true,later:true});
  } finally {a.end();}
});
it("491: another removal succeeds after the friendship reappears",async()=>{
  const a=await app();
  try {
    const finish=await backWhileRemoving(a);
    a.good(LIST,{items:[OWL]});
    finish();
    await a.pass(200);
    expect(a.text()).toContain(REMOVED);
    a.good(LIST,{items:[FOX,OWL]});
    await a.reconnect();
    expect(a.buttons("calm_fox")).toHaveLength(1);
    await a.press("calm_fox");
    a.good(LIST,{items:[OWL]});
    await a.remove();
    expect(a.sent(REMOVE)).toBe(2);
    expect(a.buttons("calm_fox")).toHaveLength(0);
    expect(a.text()).toContain(REMOVED);
  } finally {a.end();}
});
