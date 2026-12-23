// Review probe (T-039 S4.6, Opus R1): are the extra 40 ms for a message in two writes caused by the program's sockets
// (no setNoDelay)? The same exchange directly, through the program, and through a copy with setNoDelay on both sockets.
import { once } from "node:events";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { connect, createServer, type AddressInfo, type Socket } from "node:net";
import { setTimeout as sleep } from "node:timers/promises";
import { startDelay } from "../../projects/yaarian/scripts/phone-test-delay.ts";

const url = new URL("../../projects/yaarian/scripts/phone-test-delay.ts", import.meta.url);
const text = readFileSync(url, "utf8");
const line = "  const acceptedAt = performance.now();\n";
const patchedText = text.replace(line, `${line}  near.setNoDelay(true);\n`).replace("  const stops = [\n", "  far.setNoDelay(true);\n  const stops = [\n");
if (patchedText.split("setNoDelay").length !== 3) throw new Error("patch did not apply");
mkdirSync(new URL("./nodelay/", import.meta.url), { recursive: true });
writeFileSync(new URL("./nodelay/delay.mts", import.meta.url), patchedText);
const patched = (await import("./nodelay/delay.mts")) as { startDelay: typeof startDelay };

async function measure(name: string, start: typeof startDelay | null): Promise<void> {
  let accept!: (s: Socket) => void;
  const got = new Promise<Socket>((r) => (accept = r));
  const server = createServer(accept);
  await once(server.listen(0, "127.0.0.1"), "listening");
  const targetPort = (server.address() as AddressInfo).port;
  const slow = start ? await start({ listenPort: 0, targetPort, delayMsPerDirection: 0 }) : null;
  const near = connect({ host: "127.0.0.1", port: slow?.port ?? targetPort });
  near.setNoDelay(true);
  const far = await got;
  far.setNoDelay(true);
  const times: number[] = [];
  for (let i = 0; i < 30; i++) {
    let seen = 0;
    const from = performance.now();
    const all = new Promise<void>((r) => {
      const on = (d: Buffer) => { seen += d.length; if (seen >= 20) { far.off("data", on); r(); } };
      far.on("data", on);
    });
    near.write("header----");
    await sleep(3);
    near.write("body------");
    await all;
    far.write("a");
    await once(near, "data");
    times.push(performance.now() - from);
  }
  times.sort((a, b) => a - b);
  console.log(`${name}: request in two writes and answer, median ${times[15]!.toFixed(1)} ms, max ${times[29]!.toFixed(1)} ms`);
  near.destroy(); far.destroy(); await slow?.close(); server.close();
}
await measure("direct", null);
await measure("program", startDelay);
await measure("copy with setNoDelay", patched.startDelay);
