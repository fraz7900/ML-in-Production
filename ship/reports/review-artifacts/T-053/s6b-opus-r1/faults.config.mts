// Runs the slice's own tests with one fault put in while loading; no tracked file changes.
const faults: Record<string, [string, string]> = {
  none: ["", ""],
  windowHalf: ["first.length > 1 && /[\\ud800-\\udbff]$/.test(first) ? first.slice(0, -1) : first", "first"],
  controlsFirst: [
    'line.replace(SHOWN, numbered).replaceAll("\\t", " ").replace(CONTROL, "")',
    'line.replaceAll("\\t", " ").replace(CONTROL, "").replace(SHOWN, numbered)',
  ],
  joinerEndsPile: ["[\\p{M}\\u200c\\u200d]+", "\\p{M}+"],
  emptyRunUnmarked: ["`${MARK}(${empty}", "`(${empty}"],
  lineSeparatorKept: ["\\u0085\\u2028\\u2029]/u", "\\u0085]/u"],
  fullwidthNarrow: ["\\uff00-\\uff60\\uffe0-\\uffe6", ""],
  kanaNarrow: ["\\u3041-\\u33ff", ""],
};
const [from, to] = faults[process.env.FAULT ?? "none"]!;
export default {
  plugins: [
    {
      name: "fault",
      enforce: "pre",
      transform(code: string, id: string) {
        if (id.includes("clean-text")) console.error("loading", id.split("/").pop(), process.env.FAULT);
        if (!id.endsWith("/staff/clean-text.ts") || from === "") return null;
        if (!code.includes(from)) throw new Error("fault does not fit");
        return code.replace(from, () => to);
      },
    },
  ],
  test: { include: ["src/staff/clean-text.test.ts"], cache: false },
};
