// Puts the proposed rule for 1901 to 1903 into the COPY under m/scripts (never into the project).
import { readFileSync, writeFileSync } from "node:fs";

const path = new URL("./m/scripts/phone-verdict.ts", import.meta.url);
const text = readFileSync(path, "utf8");
const start = text.indexOf("export function outsideCalls(");
const end = text.indexOf("function onOutside(");
if (start < 0 || end < 0) throw new Error("not found");
const rule = `export function outsideCalls(phone: PhoneEvidence): { looks: number; on: number; perhaps: number } {
  const { lines, gaps } = phone.stream;
  const numbers = [...new Set(lines.flatMap(({ line }) => (line.k === "phase" && line.c !== null ? [line.c] : [])))];
  // The app opens the microphone only after it wrote "connecting"; a ring that nobody accepts never opens it.
  const open = numbers.flatMap((c) => {
    const { phases, ended } = callOf(phone.stream, c);
    const first = phases.find(({ line }) => line.p === "connecting" || line.p === "connected");
    if (!first) return [];
    // Lines lost just before it may have held "connecting": from the line before them on it is not known.
    const lost = first.line.p === "connected" && gaps.some(({ before }) => before === first.place);
    const from = lost ? { from: lines[first.place - 1]?.at.from ?? -Infinity, to: first.at.to } : first.at;
    return [{ from, to: ended ? { from: ended.at.from + RELEASE_MS, to: ended.at.to + RELEASE_MS } : moment(Infinity) }];
  });
  const sure = phone.dumps.filter((d) => open.every(({ from, to }) => d.to <= from.from || d.from >= to.to));
  const maybe = phone.dumps.filter((d) => open.every(({ from, to }) => d.to <= from.to || d.to >= to.from));
  const on = (dumps: readonly Dump[]) => dumps.filter((d) => d.audio.recording === "yes").length;
  return { looks: sure.length, on: on(sure), perhaps: Math.max(0, on(maybe) - on(sure)) };
}

`;
writeFileSync(path, text.slice(0, start) + rule + text.slice(end));
