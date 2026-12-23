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
  /** Every adb command goes through this one, so that the run knows what is still out. */
  execAdb: ExecAdb;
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

export function phoneSteps(context: PhoneStepContext): StepDef[] {
  const { adb, phones, phoneRecords, note, saveNote, backendBase, options, deps, say, innerCleanup, signal } = context;
  const exec = untilCtrlC(context.execAdb, signal);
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
            const remove = () => innerCleanup.push(`Remove port ${phonePort} on phone ${phone.index}`, async (expired) => {
              if (added || uncertain) {
                const mappings = await readReverseMappings(adb, phone.serial, context.execAdb);
                if (mappings === null) {
                  throw new Error(`Could not confirm port ${phonePort} on phone ${phone.index}.`);
                }
                // Only what still leads where this run sent it.
                if (!expired() && hasReverseMapping(mappings, phonePort, hostPort)) {
                  await removeReverseMapping(adb, phone, phonePort, context.execAdb);
                }
              }
              if (expired()) return;
              record.reversePorts = record.reversePorts.filter((port) => port.phonePort !== phonePort);
              saveNote();
            }, PHONE_WAY_OUT, context.cleanupTimeoutMs);
            const before = record.reversePorts;
            record.reversePorts = [...before, { phonePort, hostPort }];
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
            const was = record.appOpened;
            record.appOpened = true;
            note.phones = [...phoneRecords.values()];
            if (!saveNote()) {
              record.appOpened = was;
              return NOTE_FAILED;
            }
            if (!registered) {
              registered = true;
              innerCleanup.push(`Force-stop app on phone ${phone.index}`, async (expired) => {
                await forceStopAppOnPhone(adb, phone, context.execAdb);
                if (expired()) return;
                record.appOpened = false;
                saveNote();
              }, PHONE_WAY_OUT, context.cleanupTimeoutMs);
            }
            return undefined;
          };
          // Not even a look at the app when nothing could be begun after it.
          if (!saveNote()) return NOTE_FAILED;
          const err = await prepareAppOnPhone(adb, phone, options.apkPath, exec, { before, say });
          if (err) return err;
        }
        return null;
      },
    },
  ];
}
