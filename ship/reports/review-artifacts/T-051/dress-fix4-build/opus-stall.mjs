// In memory only, no product fault. The process stands still for STALL ms, AT ms after a wait begins.
// MODE = stuck: only in "lets go after the time limit where the answer never goes out", in the old and the new file.
// MODE = all: in every call of `within` (new file only). FILE = old: upgrade.test.ts as at fcb7337f, base: as at faa74ed4.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const { MODE = "stuck", FILE = "new", STALL = "0", AT = "200" } = process.env;
const here = fileURLToPath(new URL(".", import.meta.url));
const stall = `setTimeout(() => { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ${Number(STALL)}); process.stderr.write("stalled=${Number(STALL)}\\n"); }, ${Number(AT)});`;
const swap = (source, from, to) => {
  if (source.split(from).length !== 2) throw new Error(`source drift: ${from}`);
  return source.replace(from, () => to);
};

export default {
  test: { testTimeout: 15_000, hookTimeout: 15_000 },
  plugins: [{
    name: "dressfix3-o-stall", enforce: "pre",
    transform(source, id) {
      if (!id.endsWith("/src/upgrade.test.ts")) return;
      process.stderr.write(`file_loaded=upgrade:${FILE}\n`);
      let text = FILE === "new" ? source : readFileSync(`${here}old/upgrade-${FILE}.test.ts`, "utf8");
      if (MODE === "stuck") {
        const line = `client(await startServer(app, 0), upgradeRequest("/v1/test-stuck"), false);`;
        text = swap(text, line, `${line}${Number(STALL) ? ` ${stall}` : ""}`);
        const after = "    expect(after).toBeGreaterThan(TEST_UPGRADE_LIMIT_MS - 1_000);";
        text = swap(text, after, `    process.stderr.write(\`after=\${Math.round(after ?? -1)}\\n\`);\n${after}`);
      } else {
        const line = "  const acceptBy = performance.now() + 5_000;";
        text = swap(text, line, `  ${stall}\n${line}`);
      }
      return text;
    },
  }],
};
