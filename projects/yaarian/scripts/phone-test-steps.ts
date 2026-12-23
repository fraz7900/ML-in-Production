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

const NOTE_FAILED = "could not write the run note, so nothing new is begun. Check permissions on data/.";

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

export function phoneSteps(context: PhoneStepContext): StepDef[] {
  const { adb, phones, phoneRecords, note, saveNote, backendBase, options, deps, say, innerCleanup, signal } = context;
  const exec = untilCtrlC(deps.execAdb, signal);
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
            innerCleanup.push(`Remove port ${phonePort} on phone ${phone.index}`, async () => {
              if (added || uncertain) {
                const mappings = await readReverseMappings(adb, phone.serial, deps.execAdb);
                if (mappings === null) {
                  throw new Error(`Could not confirm port ${phonePort} on phone ${phone.index}.`);
                }
                // Only what still leads where this run sent it.
                if (hasReverseMapping(mappings, phonePort, hostPort)) {
                  await removeReverseMapping(adb, phone, phonePort, deps.execAdb);
                }
              }
              record.reversePorts = record.reversePorts.filter((port) => port.phonePort !== phonePort);
              saveNote();
            }, PHONE_WAY_OUT, context.cleanupTimeoutMs);
            record.reversePorts.push({ phonePort, hostPort });
            note.phones = [...phoneRecords.values()];
            if (!saveNote()) return NOTE_FAILED;
            added = await addReverseMapping(adb, phone, phonePort, hostPort, exec);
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
          const record = phoneRecords.get(phone.serial);
          if (record) {
            record.appOpened = true;
            note.phones = [...phoneRecords.values()];
            if (!saveNote()) return NOTE_FAILED;
          }
          innerCleanup.push(`Force-stop app on phone ${phone.index}`, async () => {
            await forceStopAppOnPhone(adb, phone, deps.execAdb);
            if (record) record.appOpened = false;
            saveNote();
          }, PHONE_WAY_OUT, context.cleanupTimeoutMs);
          const err = await prepareAppOnPhone(adb, phone, options.apkPath, exec);
          if (err) return err;
        }
        return null;
      },
    },
  ];
}
