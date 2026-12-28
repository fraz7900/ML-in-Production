// T-053 K3b: the staff command's terminal. No history and no file. A line typed while nothing is asked is dropped, so that
// nothing typed ahead answers a question that was not yet shown.
import { createInterface } from "node:readline";
import { MIN_WIDTH } from "./clean-text.js";
import { TOO_NARROW } from "./screens.js";
export class Left extends Error {
    why;
    constructor(why) {
        super(why);
        this.why = why;
    }
}
export class QuestionResized extends Error {
}
export function openTerminal(input, output) {
    let left;
    // In a terminal that is gone this throws EIO, which would end the process in the middle of whatever runs.
    const setRawMode = input.setRawMode.bind(input);
    input.setRawMode = (mode) => {
        try {
            setRawMode(mode);
        }
        catch {
            // The reader's close event follows, and ends the command the ordinary way.
        }
        return input;
    };
    const reader = createInterface({ input, output, terminal: true, historySize: 0 });
    let waiting;
    const leave = (why) => {
        if (left)
            return;
        left = why;
        waiting?.(new Left(why));
        reader.close();
    };
    const clearScreen = () => { output.write("\x1b[2J\x1b[3J\x1b[H"); };
    let lastLines = [];
    let lastLinesReplayable = false;
    let lastPrompt = "";
    const width = () => output.columns || 80;
    let questionWidth = 0;
    reader.on("SIGINT", () => leave("interrupted"));
    reader.on("SIGTSTP", () => {
        clearScreen();
        input.setRawMode(false);
        process.kill(process.pid, "SIGSTOP");
    });
    process.on("SIGCONT", () => {
        if (left)
            return;
        input.setRawMode(true);
        // Drop any letters typed before Ctrl-Z so they are never submitted unseen (F-T-053-622).
        // readline's write(null, { ctrl: true, name: "u" }) leaves line intact on Node's raw TTY interface.
        Object.assign(reader, { line: "", cursor: 0 });
        // A size refresh can trigger readline to redraw its prompt.
        reader.setPrompt("");
        process.emit("SIGWINCH");
        clearScreen();
        if (!lastLinesReplayable && output.columns !== undefined && output.columns < MIN_WIDTH) {
            questionWidth = 0;
            lastLines = [];
            lastLinesReplayable = false;
            lastPrompt = "";
            output.write(`${TOO_NARROW}\n`);
            return;
        }
        if (!lastLinesReplayable && (lastLines.length > 0 || (waiting && width() !== questionWidth))) {
            questionWidth = 0;
            lastLines = [];
            lastLinesReplayable = false;
            lastPrompt = "";
            output.write("Press Enter to read the page again.\n");
            return;
        }
        reader.setPrompt(lastPrompt);
        if (lastLines.length > 0)
            output.write(`${lastLines.join("\n")}\n`);
        if (lastPrompt)
            output.write(lastPrompt);
    });
    reader.on("close", () => leave("closed"));
    for (const signal of ["SIGHUP", "SIGTERM"])
        process.on(signal, () => leave("closed"));
    // A closed terminal fails the writes and reads that are left.
    for (const stream of [input, output])
        stream.on("error", () => leave("closed"));
    return {
        width,
        print: (lines, opts) => { lastLines = lines; lastLinesReplayable = opts?.replay === true; output.write(`${lines.join("\n")}\n`); },
        // Screen first (2J), scrollback last (3J), so terminals that push 2J into scrollback leave nothing behind (F-T-053-461).
        clear: () => { lastLines = []; lastLinesReplayable = false; lastPrompt = ""; clearScreen(); },
        ask: (prompt, confirmedWord) => new Promise((resolve, reject) => {
            if (left)
                return reject(new Left(left));
            lastPrompt = prompt;
            questionWidth = width();
            waiting = reject;
            reader.question(prompt, (answer) => {
                waiting = undefined;
                lastPrompt = "";
                if (questionWidth === 0 && confirmedWord)
                    reject(new QuestionResized());
                else
                    resolve(questionWidth === 0 ? "" : answer.trim());
            });
        }),
        close: () => { reader.close(); },
        gone: () => left !== undefined,
    };
}
