const fault = JSON.parse(process.env.FAULT);

export default {
  test: { testTimeout: 15_000, hookTimeout: 15_000 },
  plugins: [{
    name: "fault",
    enforce: "pre",
    transform(code, id) {
      const file = Object.keys(fault.files).find((name) => id.endsWith(name));
      if (!file) return undefined;
      let changed = code;
      for (const [from, to] of fault.files[file]) {
        if (changed.split(from).length !== 2) throw new Error(`fault text not found once: ${from}`);
        changed = changed.replace(from, () => to);
      }
      process.stderr.write(`FAULT LOADED ${fault.name} in ${file}\n`);
      return changed;
    },
  }],
};
