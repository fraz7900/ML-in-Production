import { appendFileSync } from "node:fs";
import { registerHooks } from "node:module";

const fault = process.env.F6F_BUILT_FAULT;
const usage = 'process.stdout.write(`${USAGE}\\n`);';
const wrongArg = 'if (!parseEraseArgs(args).ok) {';

registerHooks({
  load(url, context, nextLoad) {
    const loaded = nextLoad(url, context);
    if (!url.endsWith("/dist/safety/erase/main.js")) return loaded;

    const source = Buffer.from(loaded.source).toString("utf8");
    const block = /if \(!parseEraseArgs\(args\)\.ok\) \{\s*process\.stdout\.write\(`\$\{USAGE\}\\n`\);\s*process\.exit\(1\);/g;
    const matches = [...source.matchAll(block)];
    if (!source.includes(wrongArg) || matches.length !== 1) throw new Error("Expected exactly one built usage block");
    const [original] = matches[0];
    const changed = fault === "wrongArgExitZero"
      ? original.replace("process.exit(1);", "process.exit(0);")
      : original.replace(usage, "");
    if (original === changed) throw new Error("Built command fault was not applied");
    appendFileSync(new URL("./fault-loads.log", import.meta.url), `${fault} ${url} ${JSON.stringify(process.argv.slice(2))}\n`);
    return { ...loaded, source: source.replace(original, changed) };
  },
});
