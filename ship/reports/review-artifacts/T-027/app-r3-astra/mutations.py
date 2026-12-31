"""Run behind the reviewer B lock. Only the scratch copies are changed, then restored."""
from pathlib import Path
import subprocess
import re

root=Path(__file__).resolve().parent
chat="src/screens/ChatScreen.tsx"
signed="src/SignedInApp.tsx"
store="src/viewmodel/unfriend.ts"
profile="src/screens/ProfileScreen.tsx"
def check(name,path,old,new,selection,fixture="current"):
    app=root/name/"apps/mobile"
    source=app/path
    suite="unfriendAskAgain" if path==profile else "unfriend"
    test=app/"__tests__"/(suite+".test.ts")
    original=source.read_text()
    initial=test.read_text()
    assert original.count(old)==1,old
    try:
        source.write_text(original.replace(old,new))
        if fixture=="original":
            test.write_text(initial.replace("FRIEND as never, 0);","FRIEND as never, 1);"))
        if fixture=="allocated":
            test.write_text(initial.replace('    rememberFriend(a.own, FRIEND as never, 0);',
                '    const number = require("../src/viewmodel/askedRequests").nextAskedReadSeq(a.own);\n    rememberFriend(a.own, FRIEND as never, number);').replace("rememberAsked(a.own, FRIEND as never, 0);","rememberAsked(a.own, FRIEND as never, number);"))
        run=subprocess.run(["npm","test","--","--runInBand","--runTestsByPath",str(test.relative_to(app)),"-t",selection],cwd=app,text=True,capture_output=True,timeout=90)
        out=run.stdout+run.stderr
        print(fixture,old,"=>",new,flush=True)
        print([line.strip() for line in out.splitlines() if "●" in line or "Tests:" in line],flush=True)
        if "Tests:" not in out: print(out[-1200:])
    finally:
        source.write_text(original)
        test.write_text(initial)

check("first",store,"if (canForgetFriend(key, friend, startedAt))","if (canForgetFriend(key, friend, startedAt))","closes the chat, drops","allocated")
check("first",store,"if (canForgetFriend(key, friend, startedAt))","if (canForgetFriend(key, friend, startedAt))","closes the chat, drops","original")
check("second",profile,"session?.reload();","if (!session?.items?.some(f => f.friend === profile.accountId)) session?.reload();","392:")
check("second",profile,"session?.reload();","session?.reload(); if (session?.items?.some(f => f.friend === profile.accountId)) session.reload();",".")
check("first",chat,"if (text === null || closed.current) return;","if (text === null || closed.current || removal !== undefined) return;","368:")
check("second",profile,"const items = read.filter((r) => !removed.some","const items = read.filter((r) => !removed.some","393:")
check("first",chat,"const keptOver = removal?.overAt !== undefined;","const keptOver = false;","368:")
check("first",signed,"friendsAnsweredAt.current > overAt","false","368:")
check("first",signed,"if (!endedAfterAll ||","if (true ||","382:")
check("first",store,"if (canForgetAsked(key, friend, startedAt))","if (true)","383:")
for fixture in ["original","current","allocated"]:
    check("first",store,"forgetFriend(key, friend);","void 0;","closes the chat, drops",fixture)
    check("first",store,"if (canForgetFriend(key, friend, startedAt))","if (canForgetFriend(key, friend, 1))","closes the chat, drops",fixture)
check("second",profile,"acceptedSeen.current?.id !== newest.id","acceptedSeen.current === null","381, 391")
check("second",profile,"session?.reload();","if (!listed) session?.reload();","392:")
check("second",profile,"session?.reload();","session?.reload(); session?.reload();","392:")
check("second",profile,"else show(lastRead.current.items, lastRead.current.readSeq, false, true);","else show([], lastRead.current.readSeq, false, true);","393:")

