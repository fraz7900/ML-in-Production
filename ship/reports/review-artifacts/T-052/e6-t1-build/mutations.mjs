import { execFileSync } from "node:child_process";

const fault = process.env.T1_FAULT;
const baseModules = new Set([
  "friends.ts", "calls/routes.ts", "consent/confirmation.ts", "consent/facts.ts", "consent/off.ts",
  "consent/ordering.ts", "consent/routes.ts", "consent/v3.ts",
]);

function swap(source, before, after) {
  if (source.split(before).length !== 2) throw Error(`unexpected source for ${fault}: ${before}`);
  return source.replace(before, () => after);
}

const plainRead = `await one<FriendRow>(db, "SELECT * FROM friendships WHERE id = $1", [id]);
  if (!initial) throw new HttpError(404, "not_found");`;
const readOpen = "const initial = await checkedFriendship(db, id, me);";
const first = "const friendship = await checkedFriendship(db, friendshipId, me);";
const legacyPlain = `const friendship = (await db.query<{ account_a: string; account_b: string }>(
    "SELECT account_a, account_b FROM friendships WHERE id = $1", [friendshipId])).rows[0];`;

export default {
  test: { testTimeout: 15_000, hookTimeout: 20_000 },
  plugins: [{
    name: "t052-t1-mutations",
    enforce: "pre",
    transform(source, id) {
      const module = id.split("/services/backend/src/")[1];
      if (fault === "baseline" && baseModules.has(module)) {
        const gitPath = `27f2f4440073a7f1bb05e019b8bc930d3cbaa705:projects/yaarian/services/backend/src/${module}`;
        process.stderr.write(`LOADED BASE: ${module}\n`);
        return execFileSync("git", ["show", gitPath], { encoding: "utf8" });
      }
      let changed = source;
      if (id.endsWith("/src/friends.ts")) {
        if (["chat", "v3"].includes(fault)) {
          changed = swap(source, "keyedActiveFriendship(db: PoolClient, id: string, me: string)",
            "keyedActiveFriendship(db: PoolClient, id: string, me: string, check = true)");
          changed = swap(changed, readOpen, "const initial = check ? await checkedFriendship(db, id, me) : " + plainRead);
        }
        if (fault === "row") {
          changed = swap(source, '  if (!row) throw new HttpError(404, "not_found");\n  const { status_a:',
            "  const { status_a:");
          changed = swap(changed, "...friendship } = row;", "...friendship } = row!;");
        }
      }
      if (fault === "chat" && id.endsWith("/src/chat.ts")) {
        changed = swap(source, 'return change(pool, async (db, deliver) => {\n      const friendship = await keyedActiveFriendship(db, id, me);',
          'return change(pool, async (db, deliver) => {\n      const friendship = await keyedActiveFriendship(db, id, me, false);');
      }
      if (fault === "v3" && id.endsWith("/src/consent/v3.ts")) {
        changed = swap(source, "arrivedAt: number): Promise<PairRequest>", "arrivedAt: number, check = true): Promise<PairRequest>");
        changed = swap(changed, "const friendship = await keyedActiveFriendship(db, id, me);",
          "const friendship = await keyedActiveFriendship(db, id, me, check);");
        changed = swap(changed, "readReply(db, services, await openPairRequest(db, services, id, me, false, timing.arrivedAt), writer)",
          "readReply(db, services, await openPairRequest(db, services, id, me, false, timing.arrivedAt, false), writer)");
      }
      if (["legacy", "inside"].includes(fault) && id.endsWith("/src/consent/off.ts")) {
        changed = swap(source, first, legacyPlain);
        if (fault === "legacy") {
          changed = swap(changed, "me: string): Promise<void> {\n  const friendship",
            "me: string, check = true): Promise<void> {\n  const friendship");
          changed = swap(changed, "me: string): Promise<FriendRow>",
            "me: string, check = true): Promise<FriendRow>");
          changed = swap(changed, "const friendship = (await db.query", "const friendship = check ? await checkedFriendship(db, friendshipId, me) : (await db.query");
          changed = swap(changed, "await lockOffKeys(db, friendshipId, me);", "await lockOffKeys(db, friendshipId, me, check);");
        } else {
          changed = swap(changed, 'await lockPairKeys(db, [friendship.account_a, friendship.account_b], "exclusive");',
            'await lockPairKeys(db, [friendship.account_a, friendship.account_b], "exclusive");\n  await checkedFriendship(db, friendshipId, me);');
        }
      }
      if (fault === "legacy" && id.endsWith("/src/consent/routes.ts")) {
        changed = swap(source, "const friendship = await offFriendship(db, id, me);",
          "const friendship = await offFriendship(db, id, me, v2);");
      }
      if (fault === "create" && id.endsWith("/src/calls/routes.ts")) {
        changed = swap(source, "const initial = await checkedFriendship(db, friendshipId, me);",
          'const initial = (await one<FriendRow>(db, "SELECT * FROM friendships WHERE id = $1", [friendshipId]))!;');
      }
      if (fault.startsWith("forced") && id.endsWith("/src/consent-legacy-rise-stamps.test.ts")) {
        const call = "      return (originalQuery as (...args: unknown[]) => unknown).apply(this, queryArgs) as never;";
        const start = source.indexOf('it("legacy rise authorizer reads both toggles');
        changed = source.slice(0, start) + swap(source.slice(start), call,
          `      if (text.includes("write_stamp") && dispatcherClients.has(this)) await new Promise(r => setTimeout(r, 150));
      if (/UPDATE accounts/.test(text) && /quiet_hours/.test(text)) {
        process.stderr.write("FORCED SETTINGS HOLD\\n");
        await new Promise(r => setTimeout(r, 500));
      }
` + call);
        changed = swap(changed, "      expect(sqlSeen).toHaveLength(1);",
          '      console.error("QUERIES", JSON.stringify(sqlSeen.map(text => text.replace(/\\s+/g, " ").slice(0, 75))));\n      expect(sqlSeen).toHaveLength(1);');
      }
      if (fault === "forced-mutant" && id.endsWith("/src/consent/notice.ts")) {
        changed = swap(source, "    const current = await readNotice(fresh, row.id);\n    if (!current || !mutualAndLive(current) || !sameStamps",
          '    await fresh.query("SELECT write_stamp FROM consent_owners WHERE friendship_id = $1", [row.id]);\n' +
          "    const current = await readNotice(fresh, row.id);\n    if (!current || !mutualAndLive(current) || !sameStamps");
      }
      if (changed !== source) {
        process.stderr.write(`LOADED ${fault}: ${id}\n`);
        return changed;
      }
    },
  }],
};
