# In archived apps/mobile, use r2-mutations.py's generator and test runner.
from pathlib import Path
exec(Path(__file__).with_name('r2-mutations.py').read_text().split("run('plain'")[0])
# Simulate a duplicate socket. Only the first is driven by the foreground and reconnect suite.
two=once(plain, 'return { friends, screen };', '''const sock=mockSockets[0]!;
    sock.onStatus = s => { if(s==="open") friends.reload() };
    mockSockets.push({onStatus: () => {}});
    return { friends, screen };''')
run('twoSockets',two,'A3a ',0)
run('twoSocketsChecked',once(two,'const beforeOpen = reloads();','expect(mockSockets).toHaveLength(1); const beforeOpen = reloads();'),'A3a ',1)
# Old A2 had two postconditions. Model an implementation sending OFF but failing to publish OFF.
end='    stillBroken(() => expect(t.puts.map((put) => put.enabled)).toEqual([true, false]));\n  });\n\n  it.todo("A2b'
bad=once(plain,'    t.gets[1]!.reject','    t.sync.onEvent(consent(true));\n    t.gets[1]!.reject')
bad=once(bad, 'puts.push({ enabled: input.enabled, answer });', """puts.push({ enabled: input.enabled, answer });
      if (!input.enabled) void answer.promise.then(() => setImmediate(() => sync.onEvent(consent(true))));""")
run('unsettled',bad,'A2 an ambiguous',0)
run('unsettledChecked',once(bad,end,end.replace('\n  });',''' 
    t.puts[1]!.answer.resolve(consent(false));
    await settle();
    expect(t.sync.getSnapshot().view.checked).toBe(false);
    expect(t.sync.getSnapshot().server?.mine).toBe(false);
  });''')),'A2 an ambiguous',1)
