#!/usr/bin/env bash
# Run at repository root after npm ci --ignore-scripts and npm run build:shared in projects/yaarian.
# Pass a case name. 41 release (passes), 42 sink (1 fails), 43 time (1 fails),
# 44 wsOnly (passes), positive (passes), positiveWss (6 fail).
set -eu
case "${1:-}" in release|sink|time|positive|wsOnly|positiveWss|noDev|noTest|slash) ;; *) exit 2 ;; esac
mkdir -p data
TMPDIR=$(mktemp -d "$PWD/data/astra191-repro-XXXXXXXX")
export TMPDIR NODE_PATH="$PWD/projects/yaarian/node_modules"
mkdir -p "$TMPDIR/copies/__tests__"
cat > "$TMPDIR/make.cjs" <<'JS'
const fs = require("node:fs");
const mobile = process.cwd()+"/projects/yaarian/apps/mobile";
const out=__dirname+"/copies/__tests__/";
const copy = name => fs.readFileSync(mobile+"/__tests__/"+name+".test.ts","utf8").replaceAll('"../','"'+mobile+'/');
const loop=copy("loopbackSignaling");
fs.writeFileSync(out+'time.test.ts', loop.replace('const reply =', 'jest.spyOn(Date, "now").mockReturnValue(clock.now() - 60_000);\n    const reply =').replace("scope.close();","scope.close();").replace("globals.__DEV__ = realDev;", "jest.restoreAllMocks(); globals.__DEV__ = realDev;"));
fs.writeFileSync(out+'positive.test.ts',loop.replace("test.each(LOOPBACK_WS)", "test.each([...LOOPBACK_WS, ...LOOPBACK_WSS])").replace('const reply =', 'jest.spyOn(Date, "now").mockReturnValue(clock.now());\n    const reply =').replace("globals.__DEV__ = realDev;", "jest.restoreAllMocks(); globals.__DEV__ = realDev;"));
fs.writeFileSync(out+'release.test.ts',copy("releaseBundle").replace(/const DATA = .+;/,'const DATA = __dirname;').replace('release.context.__DEV__ = true;', 'expect(release.context.__DEV__).toBe(false);'));
const gate = mobile+"/src/calls/liveKitSignaling";
const src=fs.readFileSync(gate+".ts","utf8").replaceAll('"../config"', '"'+mobile+'/src/config"').replaceAll('"./','"'+mobile+'/src/calls/');
fs.writeFileSync(__dirname+"/copies/slash.ts",src.replace("room.connect(origin,", 'room.connect(origin + "/",'));
fs.writeFileSync(out+"slash.test.ts",loop.replace(gate,'../slash').replace('const reply =','jest.spyOn(Date, "now").mockReturnValue(clock.now()); const reply ='));
fs.writeFileSync(out+"sink.test.ts",copy('liveKitSdkContainment')+`
test("the sink observer records a structured diagnostic marker", () => {
  const world = makeWorld("fail-now");
  console.info({ item: "review-marker" });
  expect(world.sinkOutput.join(" ")).toContain("review-marker");
});
`);
for (const [tag, condition] of [['wsOnly','serverUrl.startsWith("ws://")'],['noTest','environment !== "test"'],['noDev','environment !== "development"']]) {
  fs.writeFileSync(__dirname+"/copies/"+tag+".ts",src.replace("allowsLoopback(environment);", "allowsLoopback(environment) && "+condition+";"));
  fs.writeFileSync(out+tag+".test.ts",loop.replace(gate,'../'+tag));
  if(tag==='wsOnly') fs.writeFileSync(out+'positiveWss.test.ts',fs.readFileSync(out+"positive.test.ts","utf8").replace(gate,'../'+tag));
}
JS
node "$TMPDIR/make.cjs"
cd projects/yaarian/apps/mobile
../../node_modules/.bin/jest --runInBand --roots "$TMPDIR/copies" --runTestsByPath "$TMPDIR/copies/__tests__/$1.test.ts"
