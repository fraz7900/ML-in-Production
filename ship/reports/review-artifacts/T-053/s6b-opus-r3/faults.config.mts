// Runs the slice's own tests with one fault put in while loading; no tracked file changes.
const faults: Record<string, [string, string]> = {
  none: ["", ""],
  // Round 2, F-T-053-192.
  trimLines: ['UNSEEN.test(line) ? "" : line)', 'UNSEEN.test(line) ? "" : line.trim())'],
  collapseSpaces: ['.replaceAll("\\t", " ")', '.replaceAll("\\t", " ").replace(/ +/g, " ")'],
  // New: one more exception far from the listed signs (U+2190 to U+21FF, arrows).
  arrowsNarrow: ["\\u20a0-\\u20cf])", "\\u20a0-\\u20cf\\u2190-\\u21ff])"],
  // New: a line is cut one space short where it is wrapped.
  wrapEatsSpaces: ["out.push(current);\n      current", "out.push(current.trimEnd());\n      current"],
};
const name = process.env.FAULT ?? "none";
const [from, to] = faults[name]!;
export default {
  cacheDir: new URL(`./cache-${name}`, import.meta.url).pathname,
  plugins: [
    {
      name: `fault-${name}`,
      enforce: "pre",
      transform(code: string, id: string) {
        if (!id.endsWith("/staff/clean-text.ts") || from === "") return null;
        if (!code.includes(from)) throw new Error("fault does not fit");
        console.error("fault in place:", name);
        return code.replace(from, () => to);
      },
    },
  ],
  test: { include: ["src/staff/clean-text.test.ts"], cache: false },
};
