from pathlib import Path
root = Path(__file__).resolve().parent
for name in ["first","second","beforefirst","merge","beforeboth"]:
    tests = root/name/"apps/mobile/__tests__"
    header = (tests/"zzProbe2O.test.ts").read_text().split('describe("P1 ')[0]
    (tests/"delta.test.ts").write_text(header+(root/"checks.ts").read_text())
    extra = (tests/"extra.test.ts").read_text()
    (tests/"later.test.ts").write_text(extra.replace('...pending,id:"freq_G','...pending,createdAt:"2026-12-04T00:00:00.000Z",id:"freq_G'))

