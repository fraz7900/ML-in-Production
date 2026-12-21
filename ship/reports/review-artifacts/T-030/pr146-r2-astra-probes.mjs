// Run from services/backend using MODE=<mode> ../../node_modules/.bin/vitest run src/pr141-opus-1221-1223.test.ts -t '1221: GET answers' --config <absolute path to this file>
import original from "./pr146-astra-repro.mjs";
import {execFileSync} from "node:child_process";
const mode = process.env.MODE;
const transform = original.plugins[0].transform;
function edit(s, a, b) {
  if (!s.includes(a)) throw Error('Missing anchor ' + a);
  return s.replace(a, () => b);
}
original.plugins[0].transform = (s,id) => {
  if (!id.endsWith('/pr141-opus-1221-1223.test.ts')) return transform(s,id);
  if (mode === "first") return execFileSync("git", ["show", "f0446b1:projects/yaarian/services/backend/src/pr141-opus-1221-1223.test.ts"], {encoding:"utf8"});
  if (["foreign","isolation"].includes(mode)) {
    // Reuse the original fixture and assertions after the local holder PID becomes available.
    const anchor = "const f = await friends(false, 4);";
    s = edit(s, anchor, "const f = await friends(false,4);");
    s = edit(s, "const holderPid = await hold.ready;", "const holderPid = await hold.ready;\n"+anchor);
    s = transform(s,id);
    return edit(s, anchor, "").replaceAll("ownerLockWaiters()", "blockedBy(holderPid)");
  }
  if (mode === "miss") {
    s = edit(s,'await awaitBlockedBy(holderPid, "the GET");','await sleep(1300); await awaitBlockedBy(holderPid, "the GET");');
    return edit(s, "await suite?.close();", `
      const result = await suite.pool.query("SELECT count(*)::int AS n FROM pg_stat_activity WHERE application_name=current_setting('application_name') AND state='idle in transaction'");
      console.log('idle transactions at teardown', result.rows[0].n);
      await suite.close();
      expect(result.rows[0].n).toBe(0);`);
  }
  if (mode === "partial") {
    // One successful connection and a failed peer. Rescue the former only after observing cleanup.
    s = edit(s, 'await Promise.all([holder.connect(), waiter.connect()]);', `
      const connected = holder.connect();
      let ended = false;
      const end = holder.end.bind(holder);
      holder.end = () => { ended = true; return end(); };
      waiter.connect = async () => { await connected; throw new Error("peer failed"); };
      afterProbe = async () => {
        console.log("holder ended after peer failure", ended);
        if (!ended) await end();
        expect(ended).toBe(true);
      };
      await Promise.all([connected, waiter.connect()]);`);
    return edit(s, 'async function parkForeignWaiter() {', `
      let afterProbe;
      it("partial setup cleanup", async () => {
        await expect(parkForeignWaiter()).rejects.toThrow("peer failed");
        await afterProbe();
      });
      async function parkForeignWaiter() {`);
  }
  return transform(s,id);
};
export default original;
