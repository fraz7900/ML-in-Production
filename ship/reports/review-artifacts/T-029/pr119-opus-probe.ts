// Opus round-1 review probe for PR #119 at 91eed5e (T-029 S0b). Concurrent block / accept / chat / request / call
// races across four accounts, with post-conditions checked after each round. Copy into <worktree>/data/<name>/ and
// run from projects/yaarian/services/backend with the local stack up:
//   NODE_ENV=test ROUNDS=30 npx tsx ../../../../data/<name>/probe.ts
// Result at 91eed5e: 12 + 30 rounds, no 5xx, no deadlock, no post-condition violated.
import { PairLockScenario, type User } from "../../projects/yaarian/services/backend/src/pair-lock-harness.js";
import { isolatedDatabase } from "../../projects/yaarian/services/backend/src/test-db.js";

const ROUNDS = Number(process.env.ROUNDS ?? 15);
type Res = { statusCode: number; body: string };

async function main() {
  const suite = await isolatedDatabase();
  const problems: string[] = [];
  const statuses: Record<string, Record<number, number>> = {};
  const note = (what: string, res: Res) => {
    statuses[what] ??= {};
    statuses[what][res.statusCode] = (statuses[what][res.statusCode] ?? 0) + 1;
    if (res.statusCode >= 500) problems.push(`${what} -> ${res.statusCode} ${res.body.slice(0, 120)}`);
  };
  const q = async (sql: string, args: unknown[]) => Number((await suite.pool.query<{ n: string }>(sql, args)).rows[0]!.n);
  try {
    for (let round = 0; round < ROUNDS; round++) {
      const s = new PairLockScenario(suite);
      try {
        const [v, f, g, h] = await s.users(4) as [User, User, User, User];
        const vf = await s.callEnabled(v, f);
        const vg = await s.befriend(v, g);
        const fg = await s.befriend(f, g);
        // A ringing (odd rounds) or accepted (even rounds) call V -> F.
        const setup = s.role("setup");
        const created = await s.send(setup, "POST", "/v1/calls", v, { friendshipId: vf });
        const callId = (created.json() as { id: string }).id;
        if (round % 2 === 0) {
          const acc = await s.send(setup, "POST", `/v1/calls/${callId}/actions`, f, { callId, action: "accept" });
          if (acc.statusCode !== 200) problems.push(`setup accept ${acc.statusCode} ${acc.body.slice(0, 80)}`);
        }
        // A pending request H -> V for the accept-against-block race.
        const req = await s.send(setup, "POST", "/v1/friend-requests", h, { to: v.accountId, introPromptId: "new_here" });
        const reqId = (req.json() as { id: string }).id;
        const roles = ["r1", "r2", "r3", "r4", "r5", "r6", "r7", "r8"].map((name) => s.role(name));
        const ops: Array<[string, () => Promise<Res>]> = [
          ["block V->F", () => s.send(roles[0]!, "POST", "/v1/blocks", v, { accountId: f.accountId })],
          ["chat V-F", () => s.chat(vf, f, roles[1]!)],
          ["chat V-G", () => s.chat(vg, v, roles[2]!)],
          ["chat F-G", () => s.chat(fg, g, roles[3]!)],
          ["accept H->V", () => s.send(roles[4]!, "POST", `/v1/friend-requests/${reqId}/actions`, v, { requestId: reqId, action: "accept" })],
          ["block H->V", () => s.send(roles[5]!, "POST", "/v1/blocks", h, { accountId: v.accountId })],
          ["request F->H", () => s.send(roles[6]!, "POST", "/v1/friend-requests", f, { to: h.accountId, introPromptId: "new_here" })],
          [round % 2 ? "call accept F" : "call end F", () => s.send(roles[7]!, "POST", `/v1/calls/${callId}/actions`, f,
            { callId, action: round % 2 ? "accept" : "end" })],
        ];
        const order = ops.map((op, i) => ({ op, k: (i * 7 + round * 3) % ops.length })).sort((a, b) => a.k - b.k).map((x) => x.op);
        const results = await Promise.all(order.map(async ([name, run]) => [name, await run()] as const));
        for (const [name, res] of results) note(name, res);
        const pair = [v.accountId, f.accountId].sort();
        const hv = [v.accountId, h.accountId].sort();
        if (await q("SELECT count(*) n FROM friendships WHERE account_a=$1 AND account_b=$2 AND removed_at IS NULL", pair)) problems.push(`r${round}: V-F friendship active after block`);
        if (await q("SELECT count(*) n FROM consents c JOIN friendships f ON f.id=c.friendship_id WHERE f.account_a=$1 AND f.account_b=$2", pair)) problems.push(`r${round}: V-F consent left`);
        if (await q("SELECT count(*) n FROM calls WHERE state IN ('ringing','accepted') AND ((caller=$1 AND callee=$2) OR (caller=$2 AND callee=$1))", pair)) problems.push(`r${round}: live V-F call after block`);
        if (await q("SELECT count(*) n FROM friendships WHERE account_a=$1 AND account_b=$2 AND removed_at IS NULL", hv)) problems.push(`r${round}: H-V friendship active after H blocked V`);
        if (await q("SELECT count(*) n FROM friend_requests WHERE status='pending' AND ((sender=$1 AND recipient=$2) OR (sender=$2 AND recipient=$1))", hv)) problems.push(`r${round}: H-V pending request after block`);
        const later = await s.send(setup, "POST", "/v1/friend-requests", f, { to: v.accountId, introPromptId: "new_here" });
        if (later.statusCode !== 404) problems.push(`r${round}: request after block -> ${later.statusCode}`);
        const reBlock = await s.send(setup, "POST", "/v1/blocks", v, { accountId: f.accountId });
        if (reBlock.statusCode !== 204) problems.push(`r${round}: repeated block -> ${reBlock.statusCode}`);
      } finally {
        await s.finish();
      }
    }
  } finally {
    await suite.close();
  }
  process.stdout.write(`${JSON.stringify({ rounds: ROUNDS, statuses, problems }, null, 1)}\n`);
}

main().catch((error: unknown) => { process.stdout.write(`probe error: ${String(error)}\n`); process.exitCode = 1; });
