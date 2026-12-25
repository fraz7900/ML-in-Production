import { appendFileSync, readFileSync } from "node:fs";

const here = import.meta.dirname;
const name = process.env.FAULT!;
const fault = JSON.parse(readFileSync(`${here}/faults.json`, "utf8")).find((f: any) => f.name === name);
if (!fault) throw new Error(`no fault ${name}`);
const loaded = (what: string) => appendFileSync(`${here}/loaded.txt`, `${name} ${what}\n`);
const READ = 'await db.query(await readFile(new URL(file, directory), "utf8"));';

export default {
  root: `${here}/../../projects/yaarian/services/backend`,
  cacheDir: `${here}/cache/${name}`,
  plugins: [{
    name: `k1-opus-${name}`,
    enforce: "pre",
    transform(code: string, id: string) {
      const target = fault.sql ? "/src/db.ts" : fault.file;
      if (!id.split("?")[0].endsWith(target)) return;
      const [from, to] = fault.sql
        ? [READ, `{ let text = await readFile(new URL(file, directory), "utf8");
            if (file.startsWith("037")) { if (!text.includes(${JSON.stringify(fault.from)})) throw new Error("FAULT NOT APPLIED");
              text = text.replace(${JSON.stringify(fault.from)}, () => ${JSON.stringify(fault.to)}); }
            await db.query(text); }`]
        : [fault.from, fault.to];
      if (code.split(from).length !== 2) throw new Error(`FAULT NOT APPLIED ${name}`);
      loaded(target);
      return { code: code.replace(from, () => to), map: null };
    },
  }],
  test: { testTimeout: 15_000, hookTimeout: 30_000 },
};
