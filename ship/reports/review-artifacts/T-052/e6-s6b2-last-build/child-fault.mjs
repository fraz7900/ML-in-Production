// Scratch: plants ONE fault (env FAULT) in the started server as Node loads it. No file under src/ is touched.
import { writeSync } from "node:fs";
import { registerHooks } from "node:module";

const FAULTS = {
  // The loaded source is compacted, so the finds take any spacing.
  "started-server-runs-off": ["/src/index.ts", /config\s*=\s*readConfig\(\)/, 'config={...readConfig(),ERASING:"off"}'],
  "started-server-refuses-all": ["/src/index.ts", /config\s*=\s*readConfig\(\)/,
    'config=(c=>{if(c.ERASING==="all")throw new Error();return c})(readConfig())'],
  "off-runs-as-chats": ["/src/index.ts", /config\s*=\s*readConfig\(\)/,
    'config=(c=>c.ERASING==="off"?{...c,ERASING:"chats"}:c)(readConfig())'],
  "off-keeps-old-reports": ["/src/app.ts", /await\s+deleteExpiredReports\(maintenancePool\)/,
    'config.ERASING!=="off"&&await deleteExpiredReports(maintenancePool)'],
};
const [file, find, replace] = FAULTS[process.env.CHILD_FAULT];

registerHooks({
  load(url, context, next) {
    const loaded = next(url, context);
    if (!url.endsWith(file)) return loaded;
    const code = String(loaded.source);
    const planted = code.replace(find, () => replace);
    if (planted === code) throw new Error("FAULT target text not there");
    writeSync(2, `FAULT LOADED ${process.env.CHILD_FAULT}\n`);
    return { ...loaded, source: planted };
  },
});
