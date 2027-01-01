it.each([false,true])("434 original request: warning and recovery on one good request read, friends down %s",async (down)=>{
  const a = await app({[REQUESTS]:{items:[OLD]}},true);
  try {
    const finish = await backWhileRemoving(a,ok);
    await a.profile();
    expect(a.text()).toContain(CONNECTED);
    expect(isKnownFriend(a.scope!,FRIEND)).toBe(true);
    await a.press("Back");
    a.no(REQUESTS,503);
    if (down) a.no(LIST,503);
    else a.good(LIST,{items:[OWL]});
    finish();
    await a.pass(200);
    expect(removalsOf(a.scope!).get(FRIENDSHIP)?.done).toBe(true);
    const before = a.sent(REQUESTS);
    await a.press("calm_fox");
    await a.pass(700);
    expect(a.sent(REQUESTS)).toBe(before+1);
    expect(a.text()).toContain(CONNECTED);
    expect(a.offered()).toBe(false);
    await a.press("Block");
    expect(a.text()).toContain(BLOCK_CHAT_TEXT);
    a.good(REQUESTS,{items:[OLD]});
    const reads = a.sent(LIST);
    await a.reconnect();
    expect(a.sent(REQUESTS)).toBe(before+2);
    expect(a.sent(LIST)).toBe(reads+1);
    expect(isKnownFriend(a.scope!,FRIEND)).toBe(false);
    expect(a.text()).not.toContain(CONNECTED);
    expect(a.offered()).toBe(true);
  } finally {a.end();}
});
