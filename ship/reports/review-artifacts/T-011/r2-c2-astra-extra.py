"""Run with same cwd as the replay. Observe real events without printing user data. Old controls should pass except smoke and hostname."""
from pathlib import Path
runner=Path(__file__).with_name(Path(__file__).name.replace('-extra','-replay'))
code=runner.read_text()
code=code.replace("if old else ['npm','run','test:e2e']", "if case not in ('postblock','compact','pending') else ['npm','run','test:e2e']")
code=code.replace('failed=[]\nfor label', '''cases["pending"]=(media, 'await room.connect(liveKitOrigin, peer.access.token,', 'await new Promise<void>(() => {}); await room.connect(liveKitOrigin, peer.access.token,')
failed=[]
for label''')
code=code.replace("    actual=run(label,cmd,d)",'''    if case=="postblock":
        path=d/"scripts/e2e-consent-call.ts"
        marker="    for (const peer of peers) {\\n      assert(peer.events.frames"
        content=path.read_text()
        assert content.count(marker)==1
        path.write_text(content.replace(marker, \'\'\'    const after = peers.flatMap(p => p.events.frames.filter(e => e.type === "chat.message" && e.message.text === "After removal"));
    console.log("OBSERVED fresh chats after removal", after.length);
    assert.equal(after.length,2);
\'\'\'+marker))
    actual=run(label,cmd,d)''')
code=code.replace("('AssertionError',","('OBSERVED','AssertionError',")
exec(code)
