// T-053 K3b: the staff command's terminal. No history and no file. A line typed while nothing is asked is dropped, so that
// nothing typed ahead answers a question that was not yet shown.
import { createInterface } from "node:readline";
import { MIN_WIDTH } from "./clean-text.js";
import { TOO_NARROW } from "./screens.js";

export class Left extends Error {
  constructor(readonly why: "interrupted" | "closed") { super(why); }
}

export interface Terminal {
  width(): number;
  print(lines: string[]): void;
  clear(): void;
  ask(prompt: string): Promise<string>;
}

export function openTerminal(input: NodeJS.ReadStream, output: NodeJS.WriteStream): Terminal & { close(): void; gone(): boolean } {
  let left: Left["why"] | undefined;
  // In a terminal that is gone this throws EIO, which would end the process in the middle of whatever runs.
  const setRawMode = input.setRawMode.bind(input);
  input.setRawMode = (mode) => {
    try {
      setRawMode(mode);
    } catch {
      // The reader's close event follows, and ends the command the ordinary way.
    }
    return input;
  };
  const reader = createInterface({ input, output, terminal: true, historySize: 0 });
  let waiting: ((error: Left) => void) | undefined;
  const leave = (why: Left["why"]) => {
    if (left) return;
    left = why;
    waiting?.(new Left(why));
    reader.close();
  };
  const clearScreen = () => { output.write("\x1b[2J\x1b[3J\x1b[H"); };
  let lastLines: string[] = [];
  let lastPrompt = "";
  reader.on("SIGINT", () => leave("interrupted"));
  reader.on("SIGTSTP", () => {
    clearScreen();
    input.setRawMode(false);
    process.kill(process.pid, "SIGSTOP");
  });
  process.on("SIGCONT", () => {
    if (left) return;
    input.setRawMode(true);
    clearScreen();
    // Drop any letters typed before Ctrl-Z so they are never submitted unseen (F-T-053-622).
    // readline's write(null, { ctrl: true, name: "u" }) leaves line intact on Node's raw TTY interface.
    Object.assign(reader, { line: "", cursor: 0 });
    if (output.columns !== undefined && output.columns < MIN_WIDTH) {
      output.write(`${TOO_NARROW}\n`);
      return;
    }
    if (lastLines.length > 0) output.write(`${lastLines.join("\n")}\n`);
    if (lastPrompt) output.write(lastPrompt);
  });
  reader.on("close", () => leave("closed"));
  for (const signal of ["SIGHUP", "SIGTERM"] as const) process.on(signal, () => leave("closed"));
  // A closed terminal fails the writes and reads that are left.
  for (const stream of [input, output]) stream.on("error", () => leave("closed"));
  return {
    width: () => output.columns || 80,
    print: (lines) => { lastLines = lines; output.write(`${lines.join("\n")}\n`); },
    // Screen first (2J), scrollback last (3J), so terminals that push 2J into scrollback leave nothing behind (F-T-053-461).
    clear: () => { lastLines = []; lastPrompt = ""; clearScreen(); },
    ask: (prompt) => new Promise((resolve, reject) => {
      if (left) return reject(new Left(left));
      lastPrompt = prompt;
      waiting = reject;
      reader.question(prompt, (answer) => { waiting = undefined; lastPrompt = ""; resolve(answer.trim()); });
    }),
    close: () => { reader.close(); },
    gone: () => left !== undefined,
  };
}
