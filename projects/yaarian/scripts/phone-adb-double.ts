/**
 * For tests: an `adb` that treats `adb shell` as the real one does. adb joins the arguments with spaces and the
 * phone's shell reads them again (AOSP adb client/commandline.cpp), so here /bin/sh reads them. The commands of
 * the phone are stand-ins that only write down their words; nothing else can run.
 */
import { spawnSync } from "node:child_process";

import type { ExecAdb } from "./phone-test-phones.js";

const COMMANDS = ["getprop", "date", "pm", "am", "curl", "pidof"];
const STAND_INS = [
  "record() { printf '%s\\037' \"$@\"; printf '\\036'; }",
  ...COMMANDS.map((name) => `${name}() { record ${name} "$@"; }`),
  // Writes down the first line it is sent, so that a request through a pipe can be checked.
  'toybox() { first=; IFS= read -r first; record toybox "$@" "$first"; }',
  "sleep() { :; }",
].join("\n");

export function phoneShell(args: readonly string[]): { commands: string[][]; status: number; stderr: string } {
  const script = `${STAND_INS}\n${args.join(" ")}\nset -- $?; wait; exit $1`;
  const run = spawnSync("/bin/sh", ["-c", script], { env: { PATH: "/nonexistent" }, encoding: "utf8", input: "" });
  const commands = run.stdout.split("\x1e").filter(Boolean).map((words) => words.split("\x1f").slice(0, -1));
  return { commands, status: run.status ?? 1, stderr: run.stderr };
}

export interface LikeAdbOptions {
  /** Some devices end lines with \r\n. */
  crlf?: boolean;
  /** What adb itself says on stderr beside a good answer. */
  warning?: string;
}

/** `answer` is given the words as the phone's shell saw them. */
export function likeAdb(answer: ExecAdb, { crlf = false, warning = "" }: LikeAdbOptions = {}): ExecAdb {
  return async (adb, args) => {
    let words = args;
    if (args[2] === "shell") {
      const run = phoneShell(args.slice(3));
      // More than one command, or a failing one: the words were not one command on the phone.
      if (run.status !== 0 || run.commands.length !== 1) {
        return { ok: false, stdout: "", stderr: run.stderr, code: run.status || 1 };
      }
      words = [...args.slice(0, 3), ...run.commands[0]!];
    }
    const res = await answer(adb, words);
    return {
      ...res,
      stdout: crlf ? res.stdout.replaceAll("\n", "\r\n") : res.stdout,
      stderr: warning ? `${warning}\n${res.stderr}` : res.stderr,
    };
  };
}
