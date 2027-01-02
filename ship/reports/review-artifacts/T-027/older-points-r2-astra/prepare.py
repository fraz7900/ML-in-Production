"""Run in the review worktree root. Creates only new Jest test files."""
from pathlib import Path
import subprocess

mobile = Path("projects/yaarian/apps/mobile")
tests = mobile / "__tests__"

def write(name, body):
    with (tests / ("zz-older-" + name)).open("x") as target:
        target.write(body)

def old(path):
    return subprocess.check_output(["git", "show", f"c7c7ff3a8:{mobile}/{path}"], text=True)

for number, module, suite in [
    (576, "screens/ChatScreen.tsx", "unfriend"),
    (577, "hooks/loaderStore.ts", "loaderStore"),
    (568, "SignedInApp.tsx", "unfriend")
]:
    path = "src/" + module
    if number == 568:
        code = (mobile / path).read_text()
        needle = "removal.said && shownFriends.data"
        assert code.count(needle) == 1
        code = code.replace(needle, "removal.said && friends.data").replace('from "./', 'from "../src/')
    else:
        code = old(path).replace('from "../', 'from "../src/').replace('from "./', 'from "../src/screens/')
    write(f"fault{number}{Path(path).suffix}", code)
    mock = f'jest.mock("../{Path(path).with_suffix("")}", () => jest.requireActual("./zz-older-fault{number}"));\n'
    write(f"red{number}.test.ts", mock + f'require("./{suite}.test");\n')
    if number == 568:
        write("prior535.test.ts", mock + old("__tests__/unfriend.test.ts"))

harness = (tests / "zz-older-send.test.ts").read_text().split('it.each(["remove"')[0]
write("edges.test.ts", harness + Path(__file__).with_name("edges.ts").read_text())
