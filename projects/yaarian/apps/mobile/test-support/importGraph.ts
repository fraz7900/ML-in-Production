import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

export interface SourceHost {
  fileExists(path: string): boolean;
  readFile(path: string): string | undefined;
}

export const diskHost: SourceHost = { fileExists: existsSync, readFile: (path) => readFileSync(path, "utf8") };

function resolveImport(from: string, spec: string, host: SourceHost): string | null {
  const base = resolve(from, "..", spec);
  for (const candidate of [`${base}.ts`, `${base}.tsx`, join(base, "index.ts"), join(base, "index.tsx")]) {
    if (host.fileExists(candidate)) return candidate;
  }
  return null;
}

/** Every source file reachable from `entry` through relative imports. */
export function reachableFiles(entry: string, host: SourceHost): Set<string> {
  const seen = new Set<string>();
  const queue = [entry];
  while (queue.length > 0) {
    const file = queue.pop()!;
    if (seen.has(file)) continue;
    seen.add(file);
    for (const match of (host.readFile(file) ?? "").matchAll(/from\s+"(\.[^"]+)"/g)) {
      const target = resolveImport(file, match[1]!, host);
      if (target !== null) queue.push(target);
    }
  }
  return seen;
}
