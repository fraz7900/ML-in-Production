import {readFileSync as read,writeFileSync as write} from "node:fs";
const dir="data/k3r2s/";
const path=dir+"vitest.config.mjs";
write(path,read(path,"utf8").replace('"stale"', '"g","b","adapt","stale"'));
write(dir+"adapt.probe.test.ts",read(dir+"a5.probe.test.ts","utf8").replace("ORDER BY lower(x.handle)","ORDER BY lower(handle)").replace('toEqual(["running",mode','toEqual(["idle","running",mode'));

