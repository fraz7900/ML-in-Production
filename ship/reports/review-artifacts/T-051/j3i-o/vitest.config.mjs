import { readFileSync } from "node:fs";

const fault = JSON.parse(process.env.J3IO_FAULT ?? "{}");
export default {
  test: { fsModuleCache: false, testTimeout: 15_000, hookTimeout: 15_000 },
  plugins: [{
    name: "j3io-fault",
    enforce: "pre",
    transform(source, id) {
      const short = id.split("/src/")[1];
      if (!id.includes("/services/backend/src/")) return;
      const whole = (fault.whole ?? {})[short];
      const edits = (fault.files ?? {})[short];
      if (!edits && !whole) return;
      let text = whole ? readFileSync(whole, "utf8") : source;
      for (const [from, to] of edits ?? []) {
        if (text.split(from).length !== 2) throw new Error(`fault target missing or twice: ${fault.name}: ${from}`);
        text = text.replace(from, () => to);
      }
      return `import { appendFileSync as j3ioMark } from "node:fs";j3ioMark(${JSON.stringify(fault.mark)}, ${JSON.stringify(`${fault.name}\n`)});${text}`;
    },
  }],
};
