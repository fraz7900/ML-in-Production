"""Adds the missing refusals to a scratch copy of phoneTestLiveKit.test.ts (a proposal, not production code).

Usage: python3 proposed-tests.py <scratch tree>. Green on bef88086; then run mutants2.py on the same tree.
"""
import pathlib
import sys

f = pathlib.Path(sys.argv[1]) / "apps/mobile/__tests__/phoneTestLiveKit.test.ts"
t = f.read_text()
anchor = "  '  *) echo \"UNEXPECTED_DOCKER_VERB"
hook = "  'case \"$sub\" in',\n"
assert hook in t and anchor in t
t = t.replace(hook, "  'if [[ \"${FAKE_FAIL:-}\" == \"$sub\" ]]; then echo \"docker does not answer\" >&2; exit 1; fi',\n" + hook, 1)
t = t.replace('  if [[ -n "${FAKE_TAKEN_PORT:-}"', '  if [[ "${FAKE_PORT_PROBE_ERROR:-}" == 1 ]]; then exit 2; fi\',\n  \'  if [[ -n "${FAKE_TAKEN_PORT:-}"', 1)
new = '''
  it.each(["ps", "inspect", "port", "logs", "stop"])("stop never claims success when docker %s fails", (verb) => {
    putContainer(FAKE_ID);
    const res = runScript(["stop"], { FAKE_FAIL: verb });
    expect(res.status).not.toBe(0);
    expect(res.output).not.toMatch(/nothing runs|stopped container/i);
    expect(readContainerRunning(FAKE_ID)).toBe(true);
  });

  it("stop refuses a container of project yaarian even if docker ps returns it", () => {
    putContainer(OTHER_ID, { project: "yaarian" });
    const res = runScript(["stop"], { FAKE_FORCE_PS_ID: OTHER_ID });
    expect(res.status).not.toBe(0);
    expect(res.output).toMatch(/project label/i);
    expect(readContainerRunning(OTHER_ID)).toBe(true);
  });

  it("stop stops an unhealthy container", () => {
    putContainer(FAKE_ID, { health: "unhealthy" });
    expect(runScript(["stop"]).status).toBe(0);
    expect(readContainerRunning(FAKE_ID)).toBe(false);
  });

  it("check refuses when nothing runs, and start when compose or the port probe fails", () => {
    expect(runScript(["check"]).status).not.toBe(0);
    const probe = runScript(["start"], { FAKE_PORT_PROBE_ERROR: "1" });
    expect(probe.status).not.toBe(0);
    expect(probe.trace).toEqual([psProject]);
    const up = runScript(["start"], { FAKE_UP_FAIL: "1" });
    expect(up.status).not.toBe(0);
    expect(up.trace).toHaveLength(2);
  });
'''
end = '});\n\ndescribe("infra/docker-compose.phone-test.yml'
assert end in t
f.write_text(t.replace(end, new + end, 1))
