// Review probe (T-039 S4.6, Opus R2): the plain delay, once more. Loopback only.
import { once } from "node:events";
import { Agent, createServer as createHttp, request } from "node:http";
import { setTimeout as sleep } from "node:timers/promises";
import { fromRoundTrip } from "../../projects/yaarian/scripts/phone-test-delay.ts";
import { HOST, end, lanes, listen, log, startDelay, stats, when } from "./lib.mts";

for (const oneWay of [0, 50, 150, 500]) {
  const { lanes: [a] } = await lanes(1, { delayMsPerDirection: oneWay });
  const up: number[] = [], down: number[] = [];
  for (let i = 0; i < (oneWay === 500 ? 6 : 25); i++) {
    for (const [from, to, out] of [[a!.near, a!.far, up], [a!.far, a!.near, down]] as const) {
      const t = performance.now();
      from.write("x");
      await once(to, "data");
      out.push(performance.now() - t);
    }
  }
  console.log(`one way ${oneWay}: to target ${stats(up)} | back ${stats(down)}`);
  await end();
}

for (const gap of [0, 5]) {
  const { lanes: [a] } = await lanes(1, { delayMsPerDirection: 150 });
  const seen = log(a!.far);
  const sent: number[] = [];
  for (let i = 0; i < 200; i++) {
    sent.push(performance.now());
    a!.near.write(Buffer.alloc(8));
    if (gap) await sleep(gap);
  }
  while ((seen.at(-1)?.[1] ?? 0) < 1600) await sleep(5);
  console.log(`200 small pieces, gap ${gap}, one way 150: ${stats(sent.map((t, i) => when(seen, (i + 1) * 8) - t))}`);
  await end();
}

{ // a large body: how long after its first byte does its last byte arrive, without a rate limit
  const { lanes: [a] } = await lanes(1, { delayMsPerDirection: 150 });
  const seen = log(a!.far);
  const size = 4_000_000;
  const t = performance.now();
  a!.near.write(Buffer.alloc(size));
  while ((seen.at(-1)?.[1] ?? 0) < size) await sleep(2);
  console.log(`4 MB, one way 150: first ${(seen[0]![0] - t).toFixed(0)} ms, last ${(seen.at(-1)![0] - t).toFixed(0)} ms`);
  await end();
}

const httpPort = await listen(createHttp((_q, r) => r.end("ok")));
for (const rtt of [0, 100, 300, 1000]) {
  const slow = await startDelay({ ports: [{ listenPort: 0, targetPort: httpPort }], ...fromRoundTrip(rtt) });
  const agent = new Agent({ keepAlive: true, maxSockets: 1 });
  const ask = async () => {
    const t = performance.now();
    const [r] = await once(request({ host: HOST, port: slow.ports[0], agent }).end(), "response");
    r.resume();
    await once(r, "end");
    return (performance.now() - t).toFixed(0);
  };
  console.log(`HTTP at round trip ${rtt}: new ${await ask()}, kept ${await ask()}, kept ${await ask()} ms`);
  agent.destroy();
  await slow.close();
}

{ // F-T-039-565: two writes 3 ms apart and an answer, no delay
  const { lanes: [a] } = await lanes(1);
  const out: number[] = [];
  for (let i = 0; i < 30; i++) {
    let seen = 0;
    const t = performance.now();
    const all = new Promise<void>((r) => {
      const on = (d: Buffer) => { if ((seen += d.length) >= 20) { a!.far.off("data", on); r(); } };
      a!.far.on("data", on);
    });
    a!.near.write("header----");
    await sleep(3);
    a!.near.write("body------");
    await all;
    a!.far.write("a");
    await once(a!.near, "data");
    out.push(performance.now() - t);
  }
  console.log(`565, two writes and answer: ${stats(out)}`);
  await end();
}
await end();
