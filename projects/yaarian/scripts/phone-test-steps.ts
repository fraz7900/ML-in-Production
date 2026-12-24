/** Steps 5 and 6 of a run: the ports of each phone, then the app on it. */
import { randomBytes } from "node:crypto";

import type { PhoneCallTestDeps, PhoneCallTestOptions } from "./phone-call-test-types.js";
import type { StepDef } from "./phone-call-test-messages.js";
import type { CleanupStack, PhoneNoteRecord, RunNote } from "./phone-test-cleanup.js";
import {
  PHONE_PORTS,
  addReverseMapping,
  checkPhoneHealth,
  forceStopAppOnPhone,
  hasReverseMapping,
  phoneFingerprint,
  prepareAppOnPhone,
  readReverseMappings,
  removeReverseMapping,
  verifyReversePortsFree,
  type ExecAdb,
  type PhoneInfo,
} from "./phone-test-phones.js";
import { PHONE_WAY_OUT } from "./phone-test-stop.js";

export const NOTE_FAILED ="could not write the run note, so nothing new is begun. Check permissions on data/.";

/** After Ctrl-C no command is begun; one that is already running is waited for. */
export function untilCtrlC(exec: ExecAdb, signal: AbortSignal): ExecAdb {
  return async (adb, args) =>
    signal.aborted ? { ok: false, stdout: "", stderr: "", code: null, interrupted: true } : exec(adb, args);
}

export interface PhoneStepContext {
  adb: string;
  phones: readonly PhoneInfo[];
  phoneRecords: Map<string, PhoneNoteRecord>;
  note: RunNote;
  saveNote: () => boolean;
  backendBase: URL;
  options: Extract<PhoneCallTestOptions, { mode: "run" }>;
  deps: PhoneCallTestDeps;
  say: (line: string) => void;
  innerCleanup: CleanupStack;
  cleanupTimeoutMs: number;
  signal: AbortSignal;
}

/** What the clean-up says about each phone, and which phone it no longer asks. */
function phoneCleanup(execAdb: ExecAdb, say: (line: string) => void) {
  const announced = new Set<number>();
  const given = new Set<number>();
  /** Phones with a command that has not come back, or that ran out of its time. */
  const silent = new Set<string>();
  return {
    exec: (async (adb, args) => {
      const serial = args[1]!;
      silent.add(serial);
      const res = await execAdb(adb, args);
      if (!res.timedOut) silent.delete(serial);
      return res;
    }) satisfies ExecAdb,
    /** Before each thing on a phone; throws, so that the thing is a leftover, if the phone does not answer. */
    begin(phone: PhoneInfo) {
      if (announced.size === 0) say("Cleaning up the phones: closing the app, removing its port mappings. Unplugging a phone ends its part.");
      if (!announced.has(phone.index)) say(`Cleaning up phone ${phone.index} ...`);
      announced.add(phone.index);
      if (!silent.has(phone.serial)) return;
      if (!given.has(phone.index)) say(`Phone ${phone.index} does not answer, so the rest on it is by hand: close the app and unplug it for a moment.`);
      given.add(phone.index);
      throw new Error("the phone does not answer");
    },
  };
}

export function phoneSteps(context: PhoneStepContext): StepDef[] {
  const { adb, phones, phoneRecords, note, saveNote, backendBase, options, deps, say, innerCleanup, signal } = context;
  const exec = untilCtrlC(deps.execAdb, signal);
  const cleanup = phoneCleanup(deps.execAdb, say);
  return [
    {
      num: 5,
      name: "map ports",
      run: async () => {
        if (!note.phoneSalt) note.phoneSalt = randomBytes(16).toString("hex");
        for (const phone of phones) {
          const busy = await verifyReversePortsFree(adb, phone, exec);
          if (busy) return busy;
          const fp = phoneFingerprint(note.phoneSalt, phone.serial);
          const record: PhoneNoteRecord = { fingerprint: fp, reversePorts: [], appOpened: false };
          phoneRecords.set(phone.serial, record);
          for (const phonePort of PHONE_PORTS) {
            if (signal.aborted) return null;
            const hostPort = phonePort === 3000 ? Number(backendBase.port) : phonePort;
            let added = false;
            let uncertain = false;
            const mark = (state: "made" | "removing") => {
              record.reversePorts = record.reversePorts.map((port) => (port.phonePort === phonePort ? { ...port, state } : port));
              return saveNote();
            };
            const remove = () => innerCleanup.push(`Remove port ${phonePort} on phone ${phone.index}`, async (expired) => {
              if (added || uncertain) {
                cleanup.begin(phone);
                const mappings = await readReverseMappings(adb, phone.serial, cleanup.exec);
                if (mappings === null) {
                  throw new Error(`Could not confirm port ${phonePort} on phone ${phone.index}.`);
                }
                // Only what still leads where this run sent it.
                if (!expired() && hasReverseMapping(mappings, phonePort, hostPort)) {
                  // Goes on when the note cannot be written: this run knows that the mapping is its own.
                  mark("removing");
                  await removeReverseMapping(adb, phone, phonePort, cleanup.exec);
                }
              }
              if (expired()) return;
              record.reversePorts = record.reversePorts.filter((port) => port.phonePort !== phonePort);
              saveNote();
            }, PHONE_WAY_OUT, context.cleanupTimeoutMs);
            const before = record.reversePorts;
            record.reversePorts = [...before, { phonePort, hostPort, state: "planned" }];
            note.phones = [...phoneRecords.values()];
            if (!saveNote()) {
              record.reversePorts = before;
              return NOTE_FAILED;
            }
            remove();
            const answer = await addReverseMapping(adb, phone, phonePort, hostPort, exec);
            added = answer === "added";
            if (answer === "refused") {
              // Not ours, even where it leads where ours would: it is never removed by this run.
              record.reversePorts = before;
              saveNote();
              return `port ${phonePort} on phone ${phone.index} was not mapped: something else mapped it just now. It is left alone.`;
            }
            if (!added) {
              uncertain = true;
              return `could not map port ${phonePort} on phone ${phone.index}.`;
            }
            if (!mark("made")) return NOTE_FAILED;
          }
          const health = await checkPhoneHealth(adb, phone, exec);
          if (health) return health;
        }
        return null;
      },
    },
    {
      num: 6,
      name: "prepare app",
      run: async () => {
        if (!deps.fileExists(options.apkPath)) return "APK file not found.";
        if ((await deps.readFileSha256(options.apkPath)) !== deps.expectedApkSha256) {
          say("Warning: APK SHA-256 differs from the recorded build.");
        }
        for (const phone of phones) {
          if (signal.aborted) return null;
          // Step 5 made a record for every phone.
          const record = phoneRecords.get(phone.serial)!;
          let registered = false;
          // Before each act on the app. What this run never did, it never undoes.
          const before = () => {
            if (signal.aborted) return null;
            const was = { ...record };
            record.appOpened = true;
            record.appState = "planned";
            note.phones = [...phoneRecords.values()];
            if (!saveNote()) {
              record.appOpened = was.appOpened;
              if (!was.appState) delete record.appState;
              return NOTE_FAILED;
            }
            if (!registered) {
              registered = true;
              innerCleanup.push(`Force-stop app on phone ${phone.index}`, async (expired) => {
                cleanup.begin(phone);
                record.appState = "closing";
                saveNote();
                await forceStopAppOnPhone(adb, phone, cleanup.exec);
                if (expired()) return;
                record.appOpened = false;
                delete record.appState;
                saveNote();
              }, PHONE_WAY_OUT, context.cleanupTimeoutMs);
            }
            return undefined;
          };
          // Not even a look at the app when nothing could be begun after it.
          if (!saveNote()) return NOTE_FAILED;
          const err = await prepareAppOnPhone(adb, phone, options.apkPath, exec, { before, say });
          if (err) return err;
          if (signal.aborted) return null;
          record.appState = "made";
          if (!saveNote()) return NOTE_FAILED;
        }
        return null;
      },
    },
  ];
}
