import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import appJson from "../app.json";

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? sourceFiles(path) : /\.tsx?$/.test(name) ? [path] : [];
  });
}

describe("privacy", () => {
  it("requests only the microphone: no location, contacts or phone-state permission", () => {
    expect(appJson.expo.android.permissions).toEqual(["android.permission.RECORD_AUDIO"]);
    const infoPlistKeys = Object.keys(appJson.expo.ios.infoPlist);
    expect(infoPlistKeys).toEqual(["NSMicrophoneUsageDescription"]);
    expect(JSON.stringify(appJson)).not.toMatch(/location|contacts|READ_PHONE|READ_SMS/i);
  });

  it("never logs: no console calls in app source", () => {
    const files = sourceFiles(join(__dirname, "../src")).concat(join(__dirname, "../App.tsx"));
    const offenders = files.filter((file) => /console\.\w+\(/.test(readFileSync(file, "utf8")));
    expect(offenders).toEqual([]);
  });

  it("does not use any location, contacts or device-id API", () => {
    const files = sourceFiles(join(__dirname, "../src")).concat(join(__dirname, "../App.tsx"));
    const offenders = files.filter((file) => /expo-location|expo-contacts|expo-device|expo-application|getAdvertisingId|getUniqueId/i.test(readFileSync(file, "utf8")));
    expect(offenders).toEqual([]);
  });
});
