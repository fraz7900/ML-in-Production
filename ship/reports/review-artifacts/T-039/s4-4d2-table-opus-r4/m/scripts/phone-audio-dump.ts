/**
 * Three answers from the text of `adb shell dumpsys audio`. No text of the dump leaves this file.
 * The wording is Android's own, the same in platform_frameworks_base android12-release to android16-release.
 * Not yet compared with a dump of a real phone.
 */

export type Answer = "yes" | "no" | "unknown";

export interface AudioAnswers {
  /** A recording of our app that is active and not silenced. */
  recording: Answer;
  mode: "communication" | "normal" | "other" | "unknown";
  speakerOff: Answer;
}

// RecordingActivityMonitor.dump() writes this head, then per recorder RecordingState.dump().
const RECORD_HEAD = /^RecordActivityMonitor dump time:/;
// RecordingState.dump(): "riid N; active? B", then one line.
const RECORDER = /^riid -?\d+; active\? (true|false)$/;
// AudioRecordingConfiguration.toLogFriendlyString(): "... -- pack:NAME -- ... -- silenced:B -- ...".
const CONFIG = /^session:-?\d+ -- source client=.* -- pack:(\S*) -- .* -- silenced:(true|false) -- /;

function recording(lines: readonly string[], pack: string): Answer {
  let at = lines.findIndex((line) => RECORD_HEAD.test(line));
  if (at < 0) return "unknown";
  let unread = false;
  for (at += 1; at < lines.length && lines[at] !== ""; at += 2) {
    const active = RECORDER.exec(lines[at]!)?.[1];
    const next = lines[at + 1] ?? "";
    // A recorder that was made and never started has this line instead. An active one like it could be ours.
    if (active !== undefined && next === "no config") {
      if (active === "true") unread = true;
      continue;
    }
    const config = CONFIG.exec(next);
    if (active === undefined || !config) {
      unread = true;
      break;
    }
    const records = active === "true" && config[2] === "false";
    if (records && config[1] === pack) return "yes";
    // Android writes an empty name when it cannot tell whose recorder it is.
    if (records && config[1] === "") unread = true;
  }
  // The list is seen to end only by the line after its empty line: a cut dump proves nothing.
  return unread || at >= lines.length - 1 ? "unknown" : "no";
}

// AudioService.dumpAudioMode() writes "- Requested mode = X" and "- Actual mode = Y" (Android 12 to 16). Only
// the actual mode says what the phone does.
function mode(lines: readonly string[]): AudioAnswers["mode"] {
  const found = lines.map((line) => /^- Actual mode = (MODE_[A-Z_]+)$/.exec(line)?.[1]).find(Boolean);
  if (found === "MODE_IN_COMMUNICATION") return "communication";
  if (found === "MODE_NORMAL") return "normal";
  return found === "MODE_IN_CALL" || found === "MODE_RINGTONE" ? "other" : "unknown";
}

// AudioDeviceBroker.dump(): "Active communication device: " + "None" or AudioDeviceAttributes.toString(),
// which begins "AudioDeviceAttributes: role:output type:"; the type names are AudioSystem.DEVICE_OUT_*_NAME.
function speakerOff(lines: readonly string[]): Answer {
  const found = lines.map((line) => /Active communication device: AudioDeviceAttributes: role:output type:(\w+) /.exec(line)?.[1]).find(Boolean);
  if (found === "speaker" || found === "speaker_safe") return "no";
  return found && ["earpiece", "headset", "headphone", "bt_sco_hs", "bt_sco", "usb_headset"].includes(found) ? "yes" : "unknown";
}

export function readAudioDump(text: string, pack: string): AudioAnswers {
  const lines = text.split("\n").map((line) => line.trim());
  return { recording: recording(lines, pack), mode: mode(lines), speakerOff: speakerOff(lines) };
}
