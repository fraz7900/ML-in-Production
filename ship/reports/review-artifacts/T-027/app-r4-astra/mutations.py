"""Use the B lock around this script, one in-band test at a time."""
from pathlib import Path
import subprocess
import json
import sys

root=Path(__file__).resolve().parent
signed="src/SignedInApp.tsx"
store="src/viewmodel/unfriend.ts"
chat="src/screens/ChatScreen.tsx"
profile="src/screens/ProfileScreen.tsx"
faults=[
 ("445 fixed cutoff",store,"canForgetAsked(key, friend, startedAt)", "canForgetAsked(key, friend, 1)","closes the chat, drops"),
 ("446 disabled send",chat,"if (text === null || closed.current) return;","if (text === null || closed.current || removal !== undefined) return;","368:"),
 ("447 listed twice",profile,"session?.reload();","session?.reload(); if (session?.items?.some(f => f.friend === profile.accountId)) session.reload();","392:"),
 ("447 repeated acceptance",profile,"else if (acceptedSeen.current?.id !== newest.id)","else if (newest !== undefined)","392:"),
 ("382 full",signed,"friends.data.items.length < MAX_LIST_ITEMS && !friends.data.items.some","!friends.data.items.some","382:"),
 ("382 not said",signed,"markRemovalSaid(removalKey, failedFor.id);","void 0;","382:"),
 ("431 reset to one",store,"{ overAt: 0 }","{ overAt: 1 }","431:"),
 ("432 silent",chat,"if (wasKept.current && !keptOver && !seenOver) void reload();","if (wasKept.current && !keptOver && !seenOver) void reload({ silent: true });","432:"),
 ("434 conditional",store,"forgetFriend(key, friend);","if (canForgetAsked(key, friend, startedAt)) forgetFriend(key, friend);","383:"),
 ("441 omitted",signed,"about: friendship, asked }","about: friendship }","441:"),
 ("441 too late",signed,"about: friendship, asked }","about: friendship, asked: friendsAsked.current }","441:"),
 ("441 beside friend",signed," || said?.text === removedText(item.friendHandle)","","441:"),
 ("441 equal accepted",signed,"friendsAnsweredAt.current > (said?.asked ?? 0)","friendsAnsweredAt.current >= (said?.asked ?? 0)","."),
 ("441 previous answer as cutoff",signed,"const asked = friendsAsked.current;","const asked = friendsAnsweredAt.current;","."),
]
results=[]
for name,path,before,after,pattern in faults:
    app=root/("second" if path==profile else "first")/"apps/mobile"
    suite="unfriendAskAgain" if path==profile else "unfriend"
    source=app/path
    original=source.read_text()
    assert original.count(before)==1, name
    try:
        source.write_text(original.replace(before,after))
        proc=subprocess.run(["npm","test","--","--runInBand","--runTestsByPath",f"__tests__/{suite}.test.ts","-t",pattern],cwd=app,text=True,capture_output=True,timeout=90)
        report=proc.stderr+proc.stdout
        assert "Tests:" in report,report[-900:]
        result=[name,proc.returncode,[row.strip() for row in report.splitlines() if "●" in row or "Tests:" in row]]
        print(result,flush=True)
        results.append(result)
        (root/"faults.json").write_text(json.dumps(results,indent=2))
    finally:
        source.write_text(original)
