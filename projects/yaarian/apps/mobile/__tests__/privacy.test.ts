import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? sourceFiles(path) : /\.tsx?$/.test(name) ? [path] : [];
  });
}

// Permissions and usage strings are asserted on the GENERATED Expo config in generatedConfig.test.ts.
describe("privacy", () => {
  it("never logs: no console calls in app source, the development harness included", () => {
    const files = sourceFiles(join(__dirname, "../src")).concat(join(__dirname, "../App.tsx"), sourceFiles(join(__dirname, "../dev")));
    const offenders = files.filter((file) => /console\.\w+\(/.test(readFileSync(file, "utf8")));
    expect(offenders).toEqual([]);
  });

  it("does not use any location, contacts or device-id API", () => {
    const files = sourceFiles(join(__dirname, "../src")).concat(join(__dirname, "../App.tsx"));
    const offenders = files.filter((file) => /expo-location|expo-contacts|expo-device|expo-application|getAdvertisingId|getUniqueId/i.test(readFileSync(file, "utf8")));
    expect(offenders).toEqual([]);
  });
});
