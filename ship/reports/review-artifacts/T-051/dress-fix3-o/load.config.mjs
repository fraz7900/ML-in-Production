// In memory only, no product fault: "no answer at all" ten times, saying `after` each time. FILE = old: as at fcb7337f.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const { FILE = "new" } = process.env;
const here = fileURLToPath(new URL(".", import.meta.url));
const swap = (source, from, to) => {
  if (source.split(from).length !== 2) throw new Error(`source drift: ${from}`);
  return source.replace(from, () => to);
};

export default {
  test: { testTimeout: 15_000, hookTimeout: 60_000 },
  plugins: [{
    name: "dressfix3-o-load", enforce: "pre",
    transform(source, id) {
      if (!id.endsWith("/src/upgrade.test.ts")) return;
      process.stderr.write(`file_loaded=upgrade:${FILE}\n`);
      const text = FILE === "new" ? source : readFileSync(`${here}old/upgrade-${FILE}.test.ts`, "utf8");
      const row = `    ["no answer at all", undefined],\n`;
      const after = "    expect(after).toBeGreaterThan(TEST_UPGRADE_LIMIT_MS - 1_000);";
      return swap(swap(text, row, row.repeat(10)), after, `    process.stderr.write(\`after=\${Math.round(after ?? -1)}\\n\`);\n${after}`);
    },
  }],
};
