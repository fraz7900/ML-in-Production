// Writes faults.json: { id: { file: [[from, to], ...] } }. "old-" ids also put back the lines of 618fed9a.
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const T = "j5a-together.test.ts";
const RACE = "await Promise.race([ping.asked, starting]); // a start that fails before the ping shows its error here\n";
const old602 = [`    ${RACE}    await vi.advance`, "    await ping.asked;\n    await vi.advance"];
const old610 = [`    ${RACE}    const closing`, "    await ping.asked;\n    const closing"];
const CLOSE601 = "      await app.close().catch(() => undefined); // it rejects by design: one job's close fails\n";

const HOOK = '    app.addHook("onReady", async () => {\n';
const startFails = ["  app.register(async (scope) => {\n    startup = start();\n",
  '  app.register(async (scope) => {\n    if (options.maintenance) throw new Error("planted: start fails");\n    startup = start();\n'];
const startHangs = ["  app.register(async (scope) => {\n    startup = start();\n",
  "  app.register(async (scope) => {\n    if (options.maintenance) await new Promise(() => undefined);\n    startup = start();\n"];

// 601: count the intervals, and say what is still open after the clean-up of the app.
const count601 = ["    const closed: string[] = [];\n",
  '    const closed: string[] = [];\n    const iv = vi.spyOn(globalThis, "setInterval");\n'];
const throw601 = ["      await app.ready();\n      expect(proxy.clients.size)",
  '      await app.ready();\n      throw new Error("planted half-way");\n      expect(proxy.clients.size)'];
const probe = "      { const live = iv.mock.results.filter((r) => !(r.value as { _destroyed: boolean })._destroyed).length;\n"
  + "        process.stdout.write(`PROBE 601 jobs closed=${closed.length} intervals=${iv.mock.results.length} live=${live} clients=${proxy.clients.size}\\n`); }\n";
const RESTORE601 = `${CLOSE601}      vi.restoreAllMocks();\n`;
const probeNew = [RESTORE601, `${CLOSE601}${probe}      vi.restoreAllMocks();\n`];
const probeOld = [RESTORE601, `${probe}      vi.restoreAllMocks();\n`];
const hangingClose = ["return { close: async () => { await job.close(); told(\"small cleaning\"); } };",
  "return { close: () => new Promise<void>(() => undefined) };"];

const faults = {
  "start-fails": { "app.ts": [startFails] },
  "old-start-fails": { "app.ts": [startFails], [T]: [old602, old610] },
  "start-hangs": { "app.ts": [startHangs] },
  "no-ping": { "app.ts": [["      await redis.ping().catch(() => {\n", "      await Promise.resolve().catch(() => {\n"]] },
  "no-hook": { "app.ts": [[HOOK, '    app.addHook("onReady", async () => {\n      if (options.maintenance) return;\n']] },
  "601-throws": { [T]: [count601, throw601, probeNew] },
  "old-601-throws": { [T]: [count601, throw601, probeOld] },
  "601-clean-probe": { [T]: [count601, probeNew] },
  "601-throws-close-hangs": { [T]: [throw601, hangingClose] },
  "guard-602": { "app.ts": [["      if (closing) return;\n      timer = setInterval", "      timer = setInterval"],
    ["      if (!closeRequested) {\n        mustEnd", "      if (true) {\n        mustEnd"]] },
  "clear-610": { "app.ts": [["    clearInterval(noticeTimer);\n", ""]] },
  "swallow-601": { "app.ts": [['      if (job.status === "rejected") throw job.reason;\n', ""]] },
};
// Second round: the start itself never settles (as a migration that waits for a lock), and the connection count after 200 ms.
const startNeverSettles = ["  const start = async (): Promise<void> => {\n    if (options.maintenance) {\n",
  "  const start = async (): Promise<void> => {\n    if (options.maintenance) {\n      await new Promise(() => undefined);\n"];
faults["start-never-settles"] = { "app.ts": [startNeverSettles] };
faults["old-start-never-settles"] = { "app.ts": [startNeverSettles], [T]: [[CLOSE601, ""], old602, old610] };
faults["old-601-throws-close-hangs"] = { [T]: [throw601, hangingClose, [CLOSE601, ""]] };
faults["601-throws-settled"] = { [T]: [count601, throw601, [RESTORE601, CLOSE601 + "      await pause(200);\n" + probe + "      vi.restoreAllMocks();\n"]] };
faults["old-601-throws-settled"] = { [T]: [count601, throw601, [RESTORE601, "      await pause(200);\n" + probe + "      vi.restoreAllMocks();\n"]] };
writeFileSync(fileURLToPath(new URL("./faults.json", import.meta.url)), `${JSON.stringify(faults, null, 1)}\n`);
