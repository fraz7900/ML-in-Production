import { spawnSync } from "node:child_process";
import { join } from "node:path";

/** The generated native config (what the build will contain), not the raw app.json. */
interface Introspected {
  android: { permissions: string[]; blockedPermissions?: string[] };
  ios: { infoPlist: Record<string, unknown> };
}

function generatedConfig(): Introspected {
  const result = spawnSync("npx", ["--no-install", "expo", "config", "--type", "introspect", "--json"], {
    cwd: join(__dirname, ".."),
    encoding: "utf8",
    env: { ...process.env, CI: "1", EXPO_NO_TELEMETRY: "1", EXPO_OFFLINE: "1" },
  });
  if (result.status !== 0) throw new Error("expo config --type introspect failed");
  return JSON.parse(result.stdout) as Introspected;
}

const config = generatedConfig();

/** Permissions that are needed, or that come from the dev client; anything else must be justified here. */
const ALLOWED_ANDROID = new Set([
  "android.permission.RECORD_AUDIO", // calls
  "android.permission.MODIFY_AUDIO_SETTINGS", // speaker / earpiece routing
  "android.permission.INTERNET",
  "android.permission.ACCESS_NETWORK_STATE",
  "android.permission.WAKE_LOCK", // keeps a call alive with the screen off
  "android.permission.BLUETOOTH", // headset routing
  "android.permission.SYSTEM_ALERT_WINDOW", // added by the webrtc plugin and the dev client overlay; not removed
]);

describe("generated Expo config", () => {
  it("asks Android for no camera, storage, location, contacts or phone permission", () => {
    const unexpected = config.android.permissions.filter((permission) => !ALLOWED_ANDROID.has(permission));
    expect(unexpected).toEqual([]);
    expect(config.android.blockedPermissions).toEqual(
      expect.arrayContaining([
        "android.permission.CAMERA",
        "android.permission.READ_EXTERNAL_STORAGE",
        "android.permission.WRITE_EXTERNAL_STORAGE",
      ]),
    );
  });

  it("gives iOS the microphone string, a truthful neutral camera string, and the dev-launcher local-network keys", () => {
    const usageKeys = Object.keys(config.ios.infoPlist).filter((key) => /UsageDescription$/.test(key));
    expect(usageKeys.sort()).toEqual(["NSCameraUsageDescription", "NSLocalNetworkUsageDescription", "NSMicrophoneUsageDescription"]);
    // PROJECT.md (2026-12-17): the calling library references camera APIs, so a neutral string stays; the camera is never used.
    expect(String(config.ios.infoPlist.NSCameraUsageDescription)).toMatch(/never uses the camera/);
    expect(config.ios.infoPlist.NSFaceIDUsageDescription).toBeUndefined();
    // The local-network string and the Bonjour entry come from expo-dev-launcher, which strips them from release builds.
    expect(String(config.ios.infoPlist.NSLocalNetworkUsageDescription)).toMatch(/Expo Dev Launcher/);
    expect(config.ios.infoPlist.NSBonjourServices).toEqual(["_expo._tcp"]);
  });
});
