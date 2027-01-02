"""Reviewer O: adds W12 to the probes, and lets mutate.py run the probes ("probes" as first word) for the faults that survived."""
from pathlib import Path

HERE = Path(__file__).resolve().parent
CASES = HERE / "appCases.ts"
MUTATE = HERE / "mutate.py"
W12 = '''
  it("W12 the very next list after the chat closed, holding the friend, takes the words", async () => {
    const a = await app();
    a.no(REMOVE, 503);
    await a.open();
    await a.remove();
    a.no(HISTORY, 404);
    mockSockets.at(-1)!.onStatus("open");
    await a.shown.pass(200);
    expect(a.sent(HISTORY).length).toBeGreaterThan(1);
    expect(row(a)).toBe(true);
    expect(a.text()).not.toContain(REMOVED);
    a.shown.unmount();
  });
});
'''

text = CASES.read_text()
assert text.endswith("  });\n});\n") and "W12" not in text
CASES.write_text(text[: -len("});\n")] + W12)

text = MUTATE.read_text()
pairs = [
    ("if not name.startswith(tuple(sys.argv[1:])):", "if not name.startswith(tuple(WANTED)):"),
    ("\ndef run(", '\nPROBES = sys.argv[1:2] == ["probes"]\nWANTED = sys.argv[2:] if PROBES else sys.argv[1:]\n\n\ndef run('),
    ("        code, red, count = run(own)\n        if code == 0:", '        if PROBES:\n            own = "probeProfile" if name.startswith("444") else "probeApp"\n        code, red, count = run(own)\n        if code == 0 and not PROBES:'),
]
for before, after in pairs:
    assert text.count(before) == 1, before
    text = text.replace(before, after)
MUTATE.write_text(text)
print("added")
