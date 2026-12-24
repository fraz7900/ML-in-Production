// Plants one fault (FAULT=name, from the file FAULTS points to) while a module is loaded: no source file is changed.
const BACKEND = "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-opus/projects/yaarian/services/backend";
const { FAULTS } = await import(process.env.FAULTS);
const fault = process.env.FAULT;
if (fault && !FAULTS[fault]) throw new Error(`unknown fault ${fault}`);

export default {
  root: BACKEND,
  plugins: [{
    name: "planted-fault", enforce: "pre",
    transform(code, id) {
      if (!fault || !id.startsWith(`${BACKEND}/src/`)) return undefined;
      const file = id.slice(`${BACKEND}/src/`.length).split("?")[0];
      let changed = code;
      for (const [target, from, to] of FAULTS[fault].edits) {
        if (target !== file) continue;
        if (changed.split(from).length !== 2) throw new Error(`fault ${fault} does not fit ${file}`);
        changed = changed.replace(from, () => to);
      }
      if (changed === code) return undefined;
      process.stderr.write(`APPLIED ${fault} ${file}\n`);
      return { code: changed, map: null };
    },
  }],
  test: { testTimeout: 15_000, hookTimeout: 90_000 },
};
