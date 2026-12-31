from pathlib import Path
import subprocess
import shutil

root=Path(__file__).resolve().parent
for name,head in [("beforefirst","b29fe31a9"),("merge","1fd77a7c3"),("beforeboth","53306a527")]:
    source=root/("first" if name=="beforefirst" else "second")
    folder=root/name
    app=folder/"apps/mobile"
    shutil.copytree(source,folder,symlinks=True,dirs_exist_ok=True,ignore=shutil.ignore_patterns("node_modules"))
    for link in [folder/"node_modules",app/"node_modules"]:
        if not link.exists():
            link.symlink_to((source/link.relative_to(folder)).resolve(),target_is_directory=True)
    for path in ["src/SignedInApp.tsx","src/viewmodel/unfriend.ts","src/screens/ProfileScreen.tsx","src/screens/ChatScreen.tsx"]:
        (app/path).write_bytes(subprocess.check_output(["git","show",head+":projects/yaarian/apps/mobile/"+path]))
    if name!="merge":
        test=app/"__tests__/delta.test.ts"
        test.write_text(test.read_text().replace("expect(removalsOf(a.scope ?? a.own).get(FRIENDSHIP)?.overAt).toBeDefined();","expect(a.sent(HISTORY)).toBe(2);"))

