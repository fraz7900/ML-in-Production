"""One changed copy of the scratch app per breakage; runs the named tests in each. HERE must point at this folder."""
import re
import shutil
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

HERE = Path("/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/s5d-opus-r2")
BASE = HERE / "apps" / "mobile"
R1 = "__tests__/s5dOpusR1.test.ts"
R2 = "__tests__/s5dOpusR2.test.ts"
AUTHOR = "__tests__/signedInAppCallLayer.test.ts"
LABEL_TEST = "__tests__/peerLabel.test.ts"
APP = "src/SignedInApp.tsx"
LAYER = "src/ui/CallLayer.tsx"

KEY = '<CallLayer key="calls" scope'
RELOAD = 'if (accepted || event.type === "block.applied") reloadFriends();'
SHOWN_NULL = "if (!shown) return null;"
LEAVE = "  const leaveChat = () => {"
ENDS = ' || event.type === "call.ended" || event.type === "call.declined" || event.type === "call.cancelled"'
KEPT_REF = "const keptPeer = useRef<PeerLabel | null>(null);"

# name: (file, [(old, new), ...], tests)
MUTANTS = {
    "no-key": (APP, [(KEY, "<CallLayer scope")], [R1, R2, AUTHOR, "__tests__/authorB2Late.test.ts"]),
    # a key that is there but differs between the two views
    "key-changes": (APP, [(KEY, '<CallLayer key={chatWith === null ? "tabs" : "chat"} scope')], [R1, AUTHOR]),
    # the key stays, but one view puts the layer one level deeper
    "one-level-deeper": (APP, [("        {banner}\n        {callLayer}", "        {banner}\n        <View>{callLayer}</View>")], [R1, AUTHOR]),
    "resync-in-app": (APP, [(RELOAD, RELOAD.replace(") reload", ENDS + ") reload"))], [R1, AUTHOR, LABEL_TEST]),
    "resync-effect-in-layer": (
        LAYER,
        [(SHOWN_NULL, 'const over = snapshot?.phase === "ended";\n  useEffect(() => { if (over) void api.listFriends(); }, [over, api]);\n  ' + SHOWN_NULL)],
        [R1, AUTHOR, LABEL_TEST],
    ),
    # the harmful form: it reloads the list the person sees
    "resync-effect-in-app": (
        APP,
        [(LEAVE, '  const over = runtime?.controller.snapshot().phase === "ended";\n  useEffect(() => { if (over) reloadFriends(); }, [over, reloadFriends]);\n' + LEAVE),
         ("onEvent: (event) => {", "onEvent: (event) => {\n          setSeen((n) => n + 1);"),
         ('  const [tab, setTab]', '  const [, setSeen] = useState(0);\n  const [tab, setTab]')],
        [R1, AUTHOR, LABEL_TEST],
    ),
    # a possible repair for a rebuilt screen: the name belongs to the call's runtime, not to the component
    "try-name-with-runtime": (
        LAYER,
        [("const noop = (): void => undefined;", "const noop = (): void => undefined;\nconst keptNames = new WeakMap<object, { current: PeerLabel | null }>();\nconst noRuntime: { current: PeerLabel | null } = { current: null };\nfunction keptFor(runtime: CallRuntime | null): { current: PeerLabel | null } {\n  if (runtime === null) return noRuntime;\n  const kept = keptNames.get(runtime) ?? { current: null };\n  keptNames.set(runtime, kept);\n  return kept;\n}"),
         (KEPT_REF, "const keptPeer = keptFor(runtime);")],
        [R1, R2, "__tests__/s5dOpusR2Root.test.ts", AUTHOR, LABEL_TEST, "__tests__/callLayer.test.ts"],
    ),
}


def run(name: str) -> str:
    path, changes, tests = MUTANTS[name]
    copy = HERE / "apps" / f"m-{name}"
    if not copy.exists():
        shutil.copytree(BASE, copy, symlinks=True)
    source = (BASE / path).read_text()
    for old, new in changes:
        if source.count(old) != 1:
            return f"== {name}: PATTERN COUNT {source.count(old)} for {old!r}"
        source = source.replace(old, new)
    (copy / path).write_text(source)
    for test in {R1, R2, "__tests__/s5dOpusR2Root.test.ts"}:
        (copy / test).write_text((BASE / test).read_text())
    done = subprocess.run(
        ["node", str(HERE / "node_modules/jest/bin/jest.js"), "--config", "jest.config.js", "--maxWorkers=1", *tests],
        cwd=copy, capture_output=True, text=True, timeout=280,
    )
    lines = [line[:210] for line in (done.stdout + done.stderr).splitlines() if re.match(r"^(PASS|FAIL|Tests:|  ● )", line)]
    return "\n".join([f"== {name} (exit {done.returncode})", *dict.fromkeys(lines)])


names = sys.argv[1:] or list(MUTANTS)
with ThreadPoolExecutor(2) as pool:
    for result in pool.map(run, names):
        print(result, flush=True)
