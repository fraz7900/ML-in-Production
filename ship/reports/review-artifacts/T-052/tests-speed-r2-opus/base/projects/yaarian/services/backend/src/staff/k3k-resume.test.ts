import { PassThrough } from "node:stream";
import { expect, it } from "vitest";

import { openTerminal } from "./terminal.js";

it.each([
  { name: "a cleared line", width: 80, clear: true, expected: "Enter:" },
  { name: "cached text in a narrow terminal", width: 18, clear: false, expected: "wider" },
])("696: foregrounding does not replay $name at an unchanged width", async ({ width, clear, expected }) => {
  const input = Object.assign(new PassThrough(), { setRawMode: () => input, isTTY: true });
  const output = Object.assign(new PassThrough(), { columns: width, isTTY: true });
  const written: string[] = [];
  output.on("data", (chunk: Buffer) => { written.push(chunk.toString("utf8")); });
  const signals = ["SIGCONT", "SIGHUP", "SIGTERM"] as const;
  const before = signals.map((signal) => new Set(process.listeners(signal)));
  const term = openTerminal(input as unknown as NodeJS.ReadStream, output as unknown as NodeJS.WriteStream);
  try {
    term.print(["PRIVATE-LINE"]);
    expect(written.join("")).toContain("PRIVATE-LINE");
    if (clear) term.clear();
    const pending = term.ask("Enter: ");
    written.length = 0;
    process.emit("SIGCONT");
    expect(written.join("")).toContain(expected);
    expect(written.join("")).not.toContain("PRIVATE-LINE");
    input.write("\n");
    expect(await pending).toBe("");
  } finally {
    term.close();
    signals.forEach((signal, index) => {
      for (const listener of process.listeners(signal)) {
        if (!before[index]!.has(listener)) process.off(signal, listener);
      }
    });
  }
});
