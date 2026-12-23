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
    const again = readPhoneStream([2, 2, 3].map((n) => ({ at: 0, text: `YHARNESS1 ${JSON.stringify({ ...line, n })}` })));
    assert.deepEqual([again.lines.length, again.restarted], [1, true]);
  });
});

describe("the audio dump (invented texts, after Android's source; no real dump yet)", () => {
  const dump = (over: { pack?: string; silenced?: boolean; active?: boolean; mode?: string; device?: string; tail?: string } = {}) => [
    "Audio mode: ", `- Requested mode = ${over.mode ?? "MODE_IN_COMMUNICATION"}`, "",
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
