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
  type PhoneInfo,
} from "./phone-test-phones.js";
import { PHONE_WAY_OUT } from "./phone-test-stop.js";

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
}

export function phoneSteps(context: PhoneStepContext): StepDef[] {
  const { adb, phones, phoneRecords, note, saveNote, backendBase, options, deps, say, innerCleanup } = context;
  return [
    {
      num: 5,
      name: "map ports",
      run: async () => {
        if (!note.phoneSalt) note.phoneSalt = randomBytes(16).toString("hex");
        for (const phone of phones) {
          const busy = await verifyReversePortsFree(adb, phone, deps.execAdb);
          if (busy) return busy;
          const fp = phoneFingerprint(note.phoneSalt, phone.serial);
          const record: PhoneNoteRecord = { fingerprint: fp, reversePorts: [], appOpened: false };
          phoneRecords.set(phone.serial, record);
          note.phones = [...phoneRecords.values()];
          saveNote();
          for (const phonePort of PHONE_PORTS) {
            const hostPort = phonePort === 3000 ? Number(backendBase.port) : phonePort;
            let added = false;
            let uncertain = false;
            innerCleanup.push(`Remove port ${phonePort} on phone ${phone.index}`, async () => {
              if (added) {
                await removeReverseMapping(adb, phone, phonePort, deps.execAdb);
              } else if (uncertain) {
                const mappings = await readReverseMappings(adb, phone.serial, deps.execAdb);
                if (mappings === null) {
                  throw new Error(`Could not confirm port ${phonePort} on phone ${phone.index}.`);
                }
                if (hasReverseMapping(mappings, phonePort, hostPort)) {
                  await removeReverseMapping(adb, phone, phonePort, deps.execAdb);
                }
              }
            }, PHONE_WAY_OUT, context.cleanupTimeoutMs);
            record.reversePorts.push({ phonePort, hostPort });
            note.phones = [...phoneRecords.values()];
            saveNote();
            added = await addReverseMapping(adb, phone, phonePort, hostPort, deps.execAdb);
            if (!added) {
              uncertain = true;
              return `could not map port ${phonePort} on phone ${phone.index}.`;
            }
          }
          if (!(await checkPhoneHealth(adb, phone, deps.execAdb))) {
            return `phone ${phone.index} could not reach /health.`;
          }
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
          const record = phoneRecords.get(phone.serial);
          if (record) {
            record.appOpened = true;
            note.phones = [...phoneRecords.values()];
            saveNote();
          }
          innerCleanup.push(`Force-stop app on phone ${phone.index}`, async () => {
            await forceStopAppOnPhone(adb, phone, deps.execAdb);
          }, PHONE_WAY_OUT, context.cleanupTimeoutMs);
          const err = await prepareAppOnPhone(adb, phone, options.apkPath, deps.execAdb);
          if (err) return err;
        }
        return null;
      },
    },
  ];
}
