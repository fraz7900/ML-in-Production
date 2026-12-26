// Says on stderr what still keeps the program alive some seconds after SIGTERM. Its own timers are unref'd.
import { writeSync } from "node:fs";
process.on("SIGTERM", () => {
  for (const after of [1, 20, 35]) {
    setTimeout(() => {
      const kept = process._getActiveHandles().filter((h) => h.constructor.name === "Socket" && h.remotePort)
        .map((h) => `${h.remotePort === Number(new URL(process.env.DATABASE_URL).port) ? "db" : h.remotePort}${h.writableEnded ? ":ended by us" : ""}${h.destroyed ? ":destroyed" : ""}`);
      const counts = {};
      for (const one of kept) counts[one] = (counts[one] ?? 0) + 1;
      writeSync(2, `DIAG +${after}s sockets ${JSON.stringify(counts)} all ${JSON.stringify([...new Set(process.getActiveResourcesInfo())])}\n`);
    }, after * 1000).unref();
  }
});
