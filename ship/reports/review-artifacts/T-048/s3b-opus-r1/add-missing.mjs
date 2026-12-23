// Puts the two missing tests into the copies that need them.
import { copyFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
for (const name of ["base", "m2_no_for_update", "m4_wait_without_deadline"]) {
  copyFileSync(join(here, "probes/s3b-missing.test.ts"), join(here, "copies", name, "services/backend/src/auth/s3b-missing.test.ts"));
}
