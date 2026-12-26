// Review only: the five changed product files as they were at 2763e844, for FAULT=base.
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const here = path.dirname(fileURLToPath(import.meta.url));
for (const f of ["SignedInApp.tsx", "screens/ProfileScreen.tsx", "ui/ReportPanel.tsx", "viewmodel/askedRequests.ts", "viewmodel/safetyOutbox.ts"]) {
  const to = path.join(here, "base", f);
  mkdirSync(path.dirname(to), { recursive: true });
  const text = execFileSync("git", ["show", `2763e844858103471bc875ec55d253e3600b8046:projects/yaarian/apps/mobile/src/${f}`], { cwd: here });
  writeFileSync(to, text);
  console.log(f, text.length);
}
