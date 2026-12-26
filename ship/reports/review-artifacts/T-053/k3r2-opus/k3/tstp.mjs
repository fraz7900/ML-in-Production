// Can a command that reads with node:readline clear the screen before Ctrl-Z stops it? With `run` it starts itself in tmux.
import { execFileSync } from "node:child_process";
import { createInterface } from "node:readline";

if (process.argv[2] === "run") {
  const tmux = (...args) => execFileSync("tmux", ["-L", "yaarian_k3dopus_z", "-f", "/dev/null", ...args], { encoding: "utf8" });
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  try {
    tmux("new-session", "-d", "-s", "t", "-x", "80", "-y", "20", "bash", "--norc", "--noprofile");
    tmux("send-keys", "-t", "t", "-l", `node ${new URL(import.meta.url).pathname}`);
    tmux("send-keys", "-t", "t", "Enter");
    await wait(1_500);
    const before = tmux("capture-pane", "-p", "-S", "-", "-t", "t").includes("SECRETWORDS");
    tmux("send-keys", "-t", "t", "C-z");
    await wait(1_000);
    const after = tmux("capture-pane", "-p", "-S", "-", "-t", "t");
    console.log(JSON.stringify({ shownBefore: before, stopped: /Stopped/.test(after), leftAfter: after.includes("SECRETWORDS") }));
  } finally {
    tmux("kill-server");
  }
} else {
  const reader = createInterface({ input: process.stdin, output: process.stdout, terminal: true, historySize: 0 });
  reader.on("SIGTSTP", () => {
    process.stdout.write("\x1b[2J\x1b[3J\x1b[H");
    process.stdin.setRawMode(false);
    process.kill(process.pid, "SIGSTOP");
  });
  console.log("SECRETWORDS");
  reader.question("> ", () => reader.close());
}
