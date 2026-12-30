// Searches logs for marked private values, in the forms a log may give them (T-051 H4a; for the front door too).

export type Mark = { kind: string; value: string };
export type Log = { container: string; text: string };
// Never the value and never the line: only what kind of value, where, and how often.
export type Finding = { kind: string; container: string; lines: number };

// Shorter values could stand in a log by chance.
const SHORTEST = 8;

const inJson = (text: string): string => JSON.stringify(text).slice(1, -1);
const inAscii = (text: string): string => text.replace(/[^\x20-\x7e]/g,
  (one) => `\\u${one.charCodeAt(0).toString(16).padStart(4, "0")}`);

// The part of the base64 of a longer text that depends on the value alone, for each place in a group of three bytes.
const inBase64 = (value: string): string[] => [0, 1, 2].flatMap((offset) => {
  const bytes = Buffer.concat([Buffer.alloc(offset), Buffer.from(value)]);
  const own = bytes.toString("base64").slice(Math.ceil((offset * 8) / 6), Math.floor((bytes.length * 8) / 6));
  return [own, own.replaceAll("+", "-").replaceAll("/", "_")];
});

// In small letters: a log may change the case, as a stored handle does.
const forms = (value: string): string[] => [...new Set([
  value, encodeURIComponent(value), new URLSearchParams({ v: value }).toString().slice(2), ...inBase64(value),
  inJson(value), inJson(inJson(value)), inAscii(inJson(value)),
].map((form) => form.toLowerCase()))];

export function findMarks(marks: Mark[], logs: Log[]): Finding[] {
  const short = marks.find((mark) => mark.value.length < SHORTEST);
  if (short) throw new Error(`too short: ${short.kind}`);
  const kinds = [...new Set(marks.map((mark) => mark.kind))];
  return kinds.flatMap((kind) => {
    const wanted = marks.filter((mark) => mark.kind === kind).flatMap((mark) => forms(mark.value));
    return logs.flatMap(({ container, text }) => {
      const lines = text.toLowerCase().split("\n").filter((line) => wanted.some((form) => line.includes(form))).length;
      return lines === 0 ? [] : [{ kind, container, lines }];
    });
  });
}
