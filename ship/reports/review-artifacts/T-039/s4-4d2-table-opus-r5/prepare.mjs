/** Copies the test files of both heads without running a test, and exports their record sets. */
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
for (const head of ["old", "new"]) {
  for (const [file, name] of [["phone-show", "CASES"], ["phone-rows", "ROWS"]]) {
    const text = readFileSync(join(here, head, "scripts", `${file}.test.ts`), "utf8");
    const quiet = text.replace(/import \{([^}]*)\} from "node:test";/, "const [after, describe, it] = [() => {}, () => {}, () => {}] as any[];");
    writeFileSync(join(here, head, "scripts", `set-${file}.ts`), `// @ts-nocheck\n${quiet}\nexport { ${name} };\n`);
  }
}
