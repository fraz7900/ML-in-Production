// Test support: what an app logs, kept for a test. A neutral reply does not say why it refused; the log line does.
import { expect } from "vitest";

export function capturedLog() {
  const lines: string[] = [];
  let seen = 0;
  const refused = () => lines.slice(seen)
    .map((line) => JSON.parse(line) as { status?: number; error?: string })
    .filter((entry) => entry.status !== undefined && entry.status >= 400)
    .map((entry) => entry.error);
  return {
    // Given to `buildApp` as its `log`.
    log: (line: string) => { lines.push(line); },
    /** The codes of the refused requests since the last look. Waits for the line, which may follow the reply. */
    async refusals(count = 1): Promise<Array<string | undefined>> {
      await expect.poll(() => refused().length).toBeGreaterThanOrEqual(count);
      const codes = refused();
      seen = lines.length;
      return codes;
    },
    /** Everything logged, to look for what must not be there. */
    text: () => lines.join("\n"),
    /** Forget what was logged so far. */
    skip() { seen = lines.length; },
  };
}
