from pathlib import Path
import shutil
import sys
import subprocess

scratch = Path(__file__).resolve().parent
yaarian = scratch.parents[1] / 'projects/yaarian'
source = yaarian / 'apps/mobile'
copy = scratch / 'apps/mobile'
copy.mkdir(parents=True, exist_ok=True)
for path in [scratch / 'node_modules', copy / 'node_modules']:
    if not path.exists():
        path.symlink_to(yaarian / path.relative_to(scratch), target_is_directory=True)
for directory in ['src', 'test-support', '__tests__']:
    shutil.copytree(source / directory, copy / directory, dirs_exist_ok=True)
for file in ['package.json', 'App.tsx', 'app.json', 'tsconfig.json']:
    shutil.copyfile(source / file, copy / file)
for name, prefix, marker in [('chat', 'unfriend', 'describe("the question"'), ('profile', 'unfriendAskAgain', 'describe("an accepted'), ('phone', 'f5App', '// An accepted request alone')]:
    spec = scratch / (name + '.ts')
    if spec.exists():
        harness = (source / '__tests__' / (prefix + '.test.ts')).read_text().split(marker)[0]
        (copy / '__tests__' / (name + 'Review.test.ts')).write_text(harness + spec.read_text())
faults = {
    'skip': ('screens/ChatScreen.tsx', 'onPress={() => setAsking(true)}', 'onPress={() => void remove()}'),
    'retain': ('SignedInApp.tsx', 'setRemoved((ids) => new Set(ids).add(friendship.id));', ''),
    'lose': ('SignedInApp.tsx', 'if (step === "unknown") return reloadFriends();', ''),
    'gone': ('SignedInApp.tsx', 'setGoneText(removedText(friendship.friendHandle));', 'setGoneText(CHAT_GONE_TEXT);'),
    'twice': ('screens/ChatScreen.tsx', 'if (sendingRemoval.current) return;', ''),
    'old': ('SignedInApp.tsx', 'return list;', 'setRemoved(new Set()); return list;'),
    'accepted': ('screens/ProfileScreen.tsx', ' && (await stillFriends())', ''),
    'pending': ('screens/ProfileScreen.tsx', 'if (items.some((r) => r.from', 'if (false && items.some((r) => r.from'),
    'late': ('screens/ProfileScreen.tsx', 'if (!stillWanted()) return;', ''),
}
for fault in sys.argv[1:]:
    if fault in ['first', 'base']:
        commit = '58ae7fadc' if fault == 'first' else 'bcc3633a8'
        paths = subprocess.check_output(['git','diff','--name-only',commit,'2bff42b22','--','projects/yaarian/apps/mobile/src'],text=True).splitlines()
        for name in paths:
            if name.endswith('unfriend.ts'):
                continue
            target = copy / Path(name).relative_to('projects/yaarian/apps/mobile')
            target.write_bytes(subprocess.check_output(['git','show',commit+':'+name]))
        continue
    path, before, after = faults[fault]
    file = copy / 'src' / path
    content = file.read_text()
    assert content.count(before) == 1
    file.write_text(content.replace(before, after))
