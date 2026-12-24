import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { readAudioDump, type AudioAnswers } from "./phone-audio-dump.js";
import { parseHarnessLine, readPhoneStream } from "./phone-line.js";

const ON: AudioAnswers = { recording: "yes", mode: "communication", speakerOff: "yes" };

describe("the reader of the line", () => {
  const line = { v: 1, n: 1, t: 0, k: "phase", p: "ready", c: null, why: null };
  const parse = (over: object) => parseHarnessLine(`YHARNESS1 ${JSON.stringify({ ...line, ...over })}`);

  it("takes only the locked words and fields, and counts the rest", () => {
    assert.ok(parse({}));
    for (const bad of [{ handle: "x" }, { p: "other" }, { v: 2 }, { n: 0 }, { why: "lost" }, { p: "ended" }, { t: 1.5 }]) {
      assert.equal(parse(bad), null, JSON.stringify(bad));
    }
    assert.equal(parseHarnessLine(`YHARNESS1 {${" ".repeat(400)}${JSON.stringify(line).slice(1)}`), null);
    assert.equal(parseHarnessLine("something else"), undefined);
    const stream = readPhoneStream(["YHARNESS1 {secret", "noise", `YHARNESS1 ${JSON.stringify(line)}`].map((text) => ({ at: 0, text })));
    assert.deepEqual([stream.invalid, stream.lines.length, stream.restarted], [1, 1, false]);
    // The same number with other words is not the same line.
    const again = readPhoneStream([[2, "ready"], [2, "found"], [3, "ready"]].map(([n, p]) => ({ at: 0, text: `YHARNESS1 ${JSON.stringify({ ...line, n, p })}` })));
    assert.deepEqual([again.lines.length, again.disordered], [1, true]);
  });
});

describe("the audio dump (invented texts, after Android's source; no real dump yet)", () => {
  const dump = (over: { pack?: string; silenced?: boolean; active?: boolean; mode?: string; device?: string; tail?: string } = {}) => [
    "Audio mode: ", "- Requested mode = MODE_NORMAL", `- Actual mode = ${over.mode ?? "MODE_IN_COMMUNICATION"}`, "",
    `  Active communication device: AudioDeviceAttributes: role:output type:${over.device ?? "earpiece"} addr:`, "",
    "RecordActivityMonitor dump time: 1:00:00", `riid 7; active? ${over.active ?? true}`,
    `  session:9 -- source client=VOICE_COMMUNICATION, dev=x -- uid:1 -- patch:2 -- pack:${over.pack ?? "our.app"} -- format client=x -- silenced:${over.silenced ?? false} -- effects client=`,
    ...(over.tail === undefined ? ["", ""] : [over.tail]),
  ].join("\n");

  it("answers yes and no from what it understands, and unknown otherwise", () => {
    assert.deepEqual(readAudioDump(dump(), "our.app"), ON);
    assert.equal(readAudioDump(dump({ pack: "other.app" }), "our.app").recording, "no");
    assert.equal(readAudioDump(dump({ silenced: true }), "our.app").recording, "no");
    assert.equal(readAudioDump(dump({ active: false }), "our.app").recording, "no");
    assert.equal(readAudioDump(dump({ device: "speaker" }), "our.app").speakerOff, "no");
    assert.equal(readAudioDump(dump({ mode: "MODE_NORMAL" }), "our.app").mode, "normal");
    assert.equal(readAudioDump(dump({ pack: "other.app", tail: "riid ?" }), "our.app").recording, "unknown");
    assert.equal(readAudioDump(dump({ pack: "other.app" }).trimEnd(), "our.app").recording, "unknown");
    assert.deepEqual(readAudioDump("error: device offline", "our.app"), { recording: "unknown", mode: "unknown", speakerOff: "unknown" });
  });
});

describe("the readers after review (F-T-039-1101 to 1105)", () => {
  const line = { v: 1, n: 1, t: 5, k: "phase", p: "ready", c: null, why: null };
  const text = (over: object) => `YHARNESS1 ${JSON.stringify({ ...line, ...over })}`;
  const read = (...all: object[]) => readPhoneStream(all.map((over) => ({ at: 0, text: text(over) })));

  it("1102, 1316: the same line twice is one line; only a new number 1 is a restart, other disorder is not known", () => {
    const twice = read({}, { n: 2 }, {}, { n: 2 }, { n: 3 });
    assert.deepEqual([twice.lines.length, twice.restarted, twice.disordered, twice.gaps], [3, false, false, []]);
    const state = (...all: object[]) => [read(...all).restarted, read(...all).disordered];
    assert.deepEqual(state({ n: 2 }, { n: 1 }), [true, false]);
    assert.deepEqual(state({}, { n: 9, t: 4 }), [false, true]);
    assert.deepEqual(state({}, { n: 3 }, { n: 2 }, { n: 4 }), [false, true]);
  });

  it("1314: 400 characters count before trimming, and no name is given twice", () => {
    const bare = text({});
    assert.ok(parseHarnessLine(`${bare}\r\n`));
    for (const raw of [bare + " ".repeat(401 - bare.length), bare.replace('"p":', '"p":"nonsense","p":')]) {
      assert.equal(parseHarnessLine(raw), null, raw);
    }
  });

  it("1244: a tap before the first call has no call number", () => {
    const tap = { k: "tap", p: undefined, why: undefined, c: null, b: "start" };
    assert.ok(parseHarnessLine(text(tap)));
    assert.equal(parseHarnessLine(text({ ...tap, k: "reading" })), null);
  });

  it("1105: the prefix counts only at the beginning of a message", () => {
    for (const raw of [`x${text({})}`, `other app said ${text({})}`]) assert.equal(parseHarnessLine(raw), undefined);
    assert.ok(parseHarnessLine(text({})));
  });

  it("1103: every kind of line is strict", () => {
    const reading = { k: "reading", p: undefined, why: undefined, c: 1, s: 5, up: null, down: null, bytesUp: 1, bytesDown: 1, energy: 0, mic: true };
    const tap = { k: "tap", p: undefined, why: undefined, c: 1, b: "end" };
    for (const good of [reading, tap]) assert.ok(parseHarnessLine(text(good)));
    for (const bad of [
      { ...reading, x: 1 }, { ...reading, energy: -1 }, { ...reading, up: { proto: "tcp", port: 1, x: 1 } },
      { ...tap, x: 1 }, { p: "stopped", why: "local" },
    ]) assert.equal(parseHarnessLine(text(bad)), null, JSON.stringify(bad));
  });

  const config = "session:9 -- source client=VOICE_COMMUNICATION, dev=x -- uid:1 -- patch:2 -- pack:our.app -- format client=x -- silenced:false -- effects client=";
  const dump = (...before: string[]) =>
    ["RecordActivityMonitor dump time: 1:00:00", ...before, "riid 7; active? true", config, "", ""].join("\n");

  it("1101: another app's recorder without a configuration does not hide ours", () => {
    assert.equal(readAudioDump(dump("riid 3; active? false", "  no config"), "our.app").recording, "yes");
    assert.equal(readAudioDump(dump("riid 3; active? true", "  no config"), "our.app").recording, "yes");
    const idle = ["RecordActivityMonitor dump time: 1", "riid 3; active? false", "  no config", "", ""].join("\n");
    assert.equal(readAudioDump(idle, "our.app").recording, "no");
    assert.equal(readAudioDump(idle.replace("false", "true"), "our.app").recording, "unknown");
  });

  it("1301: the actual mode counts, not the one that was asked for", () => {
    const asked = "- Requested mode = MODE_NORMAL";
    assert.equal(readAudioDump(`${asked}\n- Actual mode = MODE_IN_COMMUNICATION`, "our.app").mode, "communication");
    assert.equal(readAudioDump(asked, "our.app").mode, "unknown");
  });

  it("1302, 1303: an empty list needs the line after it, and a recorder without a name could be ours", () => {
    const other = config.replace("our.app", "other.app");
    const list = (entry: string, end: string) => `RecordActivityMonitor dump time: 1\nriid 7; active? true\n${entry}${end}`;
    const answer = (entry: string, end = "\n\n") => readAudioDump(list(entry, end), "our.app").recording;
    assert.equal(answer(other), "no");
    assert.equal(answer(other, "\n"), "unknown");
    assert.equal(readAudioDump("RecordActivityMonitor dump time: 1\n", "our.app").recording, "unknown");
    const unnamed = config.replace("our.app", "");
    assert.equal(answer(unnamed), "unknown");
    assert.equal(answer(unnamed.replace("silenced:false", "silenced:true")), "no");
  });

  it("1103: speaker_safe is the speaker, and a phone call is another mode", () => {
    const answers = readAudioDump("- Actual mode = MODE_IN_CALL\nActive communication device: AudioDeviceAttributes: role:output type:speaker_safe addr:", "our.app");
    assert.deepEqual([answers.mode, answers.speakerOff], ["other", "no"]);
  });
});
