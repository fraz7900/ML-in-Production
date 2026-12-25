// Runs the slice's own tests with one fault put in while loading; no tracked file changes.
const faults: Record<string, [string, string]> = {
  none: ["", ""],
  // Not a fault: the proposed fix for F-T-053-191.
  proposedFix: ["/\\p{Emoji_Presentation}|", "/\\p{Emoji_Presentation}|\\p{Emoji_Modifier_Base}|"],
  trimLines: ['UNSEEN.test(line) ? "" : line)', 'UNSEEN.test(line) ? "" : line.trim())'],
  wrapEatsSpaces: ["out.push(current);\n      current", "out.push(current.trimEnd());\n      current"],
  collapseSpaces: ['.replaceAll("\\t", " ")', '.replaceAll("\\t", " ").replace(/ +/g, " ")'],
  jamoNoColumn: ["const NO_COLUMN = /", "const NO_COLUMN = /[\\u1161-\\u11ff\\ud7b0-\\ud7fb]|"],
};
const [from, to] = faults[process.env.FAULT ?? "none"]!;
export default {
  // One cache per fault: with a shared one, the second fault is served the first one's file.
  cacheDir: new URL(`./cache-${process.env.FAULT ?? "none"}`, import.meta.url).pathname,
  plugins: [
    {
      name: `fault-${process.env.FAULT ?? "none"}`,
      enforce: "pre",
      transform(code: string, id: string) {
        if (!id.endsWith("/staff/clean-text.ts") || from === "") return null;
        if (!code.includes(from)) throw new Error("fault does not fit");
        console.error("fault in place:", process.env.FAULT);
        return code.replace(from, () => to);
      },
    },
  ],
  test: { include: ["src/staff/clean-text.test.ts"], cache: false },
};
