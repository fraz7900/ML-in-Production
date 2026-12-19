# Run only in an archived apps/mobile containing the 1dc3f57 acceptance test.
# ../../node_modules/.bin/jest --runInBand --verbose astra-<mode>
from pathlib import Path
d=Path('__tests__')
raw=(d/'clientSync.acceptance.test.ts').read_text()
red=raw.replace('it.failing(', 'it(')
assert raw.count('it.failing(')==5
def write(mode, source):
    (d/('astra-'+mode+'.test.ts')).write_text(source)
write('red',red)
# A1 keep queue alive. A2 GET observes enable. A4 remove local save delay.
# A3 use positive-control test doubles that reload for the named triggers.
green=red.replace('t.sync.dispose();','t.sync.attach();').replace('t.gets[1]!.reject(new Error("offline"));','t.gets[1]!.resolve(consent(true));').replace('await saveGate.promise;', 'await Promise.resolve();')
write('control',green.replace('return { friends, screen };','''const socket = mockSockets[0]!;
    const previous = socket.onStatus;
    socket.onStatus = status => { previous(status); if (status === "open") friends.reload(); };
    AppState.addEventListener("change", status => { if (status === "active") friends.reload(); });
    return { friends, screen };'''))
# A3 negative control. A reload on mount and another on CLOSE only.
write('missed',red.replace('return { friends, screen };','''friends.reload();
    const socket = mockSockets[0]!;
    const previous = socket.onStatus;
    socket.onStatus = status => { previous(status); if (status === "closed") friends.reload(); };
    return { friends, screen };'''))
# A2 missing verification: emulate a missing GET record just before its unchecked use.
write('missingGet',raw.replace('t.gets[1]!.reject','t.gets.length = 1; t.gets[1]!.reject'))
write('missingGetRed',red.replace('t.gets[1]!.reject','t.gets.length = 1; t.gets[1]!.reject'))
# Inspection control: show each it.failing reports unexpected success on the positive control.
write('inverted', (d/'astra-control.test.ts').read_text().replace('  it("A', '  it.failing("A'))
# A2: simulate a working follow-up PUT by directly issuing it through the same fake.
# The final OFF snapshot is already cached. None of the existing checks require a successful GET.
a2=red.replace('return { sync, puts, gets };','return { sync, puts, gets, api };').replace('    t.gets[1]!.reject', '    void t.api.setCallConsent({enabled:false});\n    t.gets[1]!.reject')
write('noRead',a2)
write('noReadCheck',a2.replace('    expect(t.sync.getSnapshot().view.checked)', '    expect(t.gets.length).toBeGreaterThan(2);\n    expect(t.sync.getSnapshot().view.checked)'))
