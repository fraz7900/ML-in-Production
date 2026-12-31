from pathlib import Path
import subprocess
mobile=Path(__file__).resolve().parent/'apps/mobile'
signed='SignedInApp.tsx'
chat='screens/ChatScreen.tsx'
profile='screens/ProfileScreen.tsx'
store='viewmodel/unfriend.ts'
faults=[
('no reload on success',signed,'setTab("friends");\n      leaveChat();','setTab("friends");\n      setChatWith(null);'),
('raw call list',signed,'friends={shownFriends.data?.items ?? []}','friends={friends.data?.items ?? []}'),
('raw landing',signed,'const created = shownFriends.data','const created = friends.data'),
('ignore later pending outgoing',profile,'items.some((r) => r.to === profile.accountId && r.status === "pending")','items.find((r) => r.to === profile.accountId)?.status === "pending"'),
('ignore later pending incoming',profile,'items.some((r) => r.from === profile.accountId && r.status === "pending")','items.find((r) => r.from === profile.accountId)?.status === "pending"'),
('drop cover guard',chat,'if (covered()) return;',''),
('allow running removal',store,'before?.running || before?.done','before?.done'),
('ignore answer threshold',profile,'friends.answered > (acceptedSeen.current ?? 0)','friends.answered > 0'),
('lose prior failure on Back',signed,'if (onFriends && entry?.failure)','if (false && entry?.failure)'),
('ignore earlier definitive loss',chat,'if (over) closed.current = true;', 'if (goneLater(over, removing)) closed.current = true; function goneLater(over, removing) {return over && !removing;}'),
('remove date cutoff',profile,'Date.parse(r.createdAt) <= Date.parse(removal.since)','false'),
('delete memory fallback',profile,'isFriend || (knownFriend && !notFriend)','isFriend'),
]
for label,name,old,new in faults:
    file=mobile/'src'/name
    saved=file.read_text()
    assert old in saved, label
    tests=['unfriend','unfriendAskAgain']
    if label=='delete memory fallback':
        tests=['f5App','f5bApp','f5cApp','f9ProfileLines']
    try:
        file.write_text(saved.replace(old,new))
        result=subprocess.run(['npm','test','--','--runInBand','--runTestsByPath',*['__tests__/'+name+'.test.ts' for name in tests]],cwd=mobile,text=True,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,timeout=100)
        print(label, result.returncode, [line.strip() for line in result.stdout.splitlines() if '●' in line or line.startswith('Tests:')],flush=True)
    finally:
        file.write_text(saved)

