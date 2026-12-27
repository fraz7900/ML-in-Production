// faults.config.mjs, plus the smallest repair of the two cases, in memory: wait for the answer, then look at the connection
// after the same moment as at faa74ed4 (300 ms and 1 s).
import base from "./faults.config.mjs";

const REPAIRS = [
  ['toContain("HTTP/1.1 200 OK");\n    expect(await held(app)).toBe(1);', 'toContain("HTTP/1.1 200 OK");\n    await pause(300);\n    expect(await held(app)).toBe(1);'],
  ['toContain("HTTP/1.1 101 ");\n    expect(await held(app)).toBe(1);', 'toContain("HTTP/1.1 101 ");\n    await pause(1_000);\n    expect(await held(app)).toBe(1);'],
];

export default {
  ...base,
  plugins: [...base.plugins, {
    name: "dressfix2-o-repair",
    enforce: "pre",
    transform(source, id) {
      if (!id.endsWith("/src/upgrade.test.ts")) return;
      process.stderr.write("repair_loaded\n");
      return REPAIRS.reduce((text, [from, to]) => {
        if (text.split(from).length !== 2) throw new Error("repair does not fit");
        return text.replace(from, () => to);
      }, source);
    },
  }],
};
