"""Reviewer O: corrects my probes: the history is read again when the socket opens, not by catchUp; words are counted on the screen."""
from pathlib import Path

HERE = Path(__file__).resolve().parent
CASES = HERE / "appCases.ts"
MUTATE = HERE / "mutate.py"


def edit(path: Path, pairs: list[tuple[str, str]]) -> None:
    text = path.read_text()
    for before, after in pairs:
        if before not in text:
            raise SystemExit(f"not found: {before[:70]}")
        text = text.replace(before, after)
    path.write_text(text)


edit(CASES, [
    ("const times = (a: App", "/** The socket opens again: the friends and the open chat are read again. */\nconst reread = async (a: App) => {\n  const reads = a.sent(HISTORY).length;\n  mockSockets.at(-1)!.onStatus(\"open\");\n  await a.shown.pass(200);\n  expect(a.sent(HISTORY).length).toBeGreaterThan(reads);\n};\nconst times = (a: App"),
    ("    a.good(HISTORY, ABC);\n    await a.catchUp();\n    expect(times(a, LOST)).toBe(0);\n", "    a.good(HISTORY, ABC);\n    await reread(a);\n    expect(times(a, LOST)).toBe(0);\n"),
    ("    a.no(HISTORY, 503);\n    await a.catchUp();\n    expect(times(a, LOST)).toBe(0);\n", "    a.no(HISTORY, 503);\n    await reread(a);\n    expect(times(a, LOST)).toBe(0);\n"),
    ("    late();\n    await a.catchUp();\n    await a.catchUp();\n", "    late();\n    await reread(a);\n    await reread(a);\n"),
    ("    a.no(HISTORY, 503);\n    await a.catchUp();\n    older();", "    a.no(HISTORY, 503);\n    await reread(a);\n    older();"),
    ("    a.no(HISTORY, 503);\n    await a.catchUp();\n    expect(times(a, REFUSED)).toBe(1);", "    a.no(HISTORY, 503);\n    await reread(a);\n    expect(times(a, REFUSED)).toBe(1);"),
    ("    const said = spoken();\n", ""),
    ("    expect(said()).toBe(1);\n", ""),
    ("    expect(said()).toBe(2);\n    (order", "    await a.tab(\"Settings\");\n    await a.tab(\"Friends\");\n    expect(a.text()).not.toContain(REMOVED);\n    (order"),
    ("    expect(said()).toBe(2);\n    expect(times(a, REMOVED)).toBe(1);\n", "    expect(a.text()).not.toContain(REMOVED);\n    expect(row(a)).toBe(false);\n"),
    ("  const spoken = () => {\n    jest.replaceProperty(Platform, \"OS\", \"ios\");\n    const said = jest.spyOn(AccessibilityInfo, \"announceForAccessibilityWithOptions\").mockImplementation(() => undefined);\n    return () => said.mock.calls.filter(([line]) => line === REMOVED).length;\n  };\n", ""),
])
edit(MUTATE, [
    ("import subprocess\n", "import subprocess\nimport sys\n"),
    ("def run() ->", "def run(*names: str) ->"),
    ('for name in ("unfriend", "unfriendAskAgain", "f9ProfileLines")]', "for name in names]"),
    ('    print("untouched", run()[2], flush=True)\n    for name, file, before, after in FAULTS:', '    for name, file, before, after in FAULTS:\n        if not name.startswith(tuple(sys.argv[1:])):\n            continue'),
    ("        code, red, count = run()\n", '        own = "f9ProfileLines" if name.startswith("444") else "unfriendAskAgain" if name.startswith("492") else "unfriend"\n        code, red, count = run(own)\n        if code == 0:  # only what its own file lets through needs the others\n            code, red, count = run(*[one for one in ("unfriend", "unfriendAskAgain", "f9ProfileLines") if one != own])\n'),
])
print("corrected")
