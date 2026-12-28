export default {
  plugins: [{
    name: "omit-s5-erase-key-rule",
    enforce: "pre",
    transform(source: string, id: string) {
      if (!id.endsWith("/src/lock-sites.ts")) return;
      const first = source.indexOf("  // T-052 S6c (F-T-052-1361): the key of the erasing call step.");
      const last = source.indexOf("  // S0-13 (T-041 S6, design section 9): the talk keys.", first);
      if (first < 0 || last <= first) throw new Error("S5 fault did not find the rule");
      process.stdout.write("S5 fault loaded: no erasure key rule\n");
      return source.slice(0, first) + source.slice(last);
    },
  }],
};
