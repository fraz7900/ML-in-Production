import { execFileSync } from "node:child_process";

const fault = process.env.T1_FIX_FAULT;
const routes = "calls/routes.ts";
const snapshotRead = "      await decideRing(db, services, friendshipId, me);\n      return readProbeTarget";
const callMissing = 'if (!live || (viewerId && !await one(db, "SELECT 1 FROM calls WHERE id = $1", [id]))) {';
const catchMissing = 'if (!(error instanceof HttpError && error.status === 404 && error.code === "not_found")) throw error;';
const faults = {
  snapshot: [routes, snapshotRead, "      await checkedFriendship(db, friendshipId, me);\n" + snapshotRead],
  nonLive: [routes, callMissing, 'if (viewerId && !await one(db, "SELECT 1 FROM calls WHERE id = $1", [id])) {'],
  liveFirst: [routes, "  if (!initial && live && !viewerId) return undefined;\n", ""],
  terminal: [routes, 'if (!result) throw new HttpError(404, "not_found");', 'if (!result) throw new HttpError(409, "conflict");'],
  own404: ["friends.ts", 'if (mine !== "active") throw new HttpError(401, "unauthorized");', 'if (mine !== "active") throw new HttpError(404, "not_found");'],
  catchGone: [routes, catchMissing, "throw error;"],
  catchAll: [routes, catchMissing, "void error;"],
  consent404: ["consent/facts.ts", 'if (!row) throw new HttpError(500, "internal");', 'if (!row) throw new HttpError(404, "not_found");'],
};
// Round 1's `gone`: the viewer's missing-row branch of lockCall taken out, alone and together with the 409 of 1001.
faults.viewerGone = [routes, callMissing, "if (!live) {"];
faults.viewerGoneAnd409 = faults.viewerGone;
const also = { viewerGoneAnd409: faults.terminal };
const baseFiles = new Set([routes, "friends.ts", "consent/confirmation.ts", "consent/facts.ts", "consent/off.ts",
  "consent/ordering.ts", "consent/routes.ts", "consent/v3.ts"]);

export default { plugins: [{
  name: "t1-fix1-proof",
  enforce: "pre",
  transform(source, id) {
    const file = id.split("/services/backend/src/")[1];
    if (fault === "base" && baseFiles.has(file)) {
      process.stderr.write(`LOADED base: ${file}\n`);
      return execFileSync("git", ["show", `27f2f4440073a7f1bb05e019b8bc930d3cbaa705:projects/yaarian/services/backend/src/${file}`], { encoding: "utf8" });
    }
    const [target, from, to] = faults[fault] ?? [];
    if (target === file && from !== undefined) {
      if (source.split(from).length !== 2) throw Error(`source drift for ${fault}: ${from}`);
      process.stderr.write(`LOADED ${fault}: ${file}\n`);
      const planted = source.replace(from, () => to);
      const [, second, instead] = also[fault] ?? [];
      if (second === undefined) return planted;
      if (planted.split(second).length !== 2) throw Error(`source drift for ${fault}: ${second}`);
      return planted.replace(second, () => instead);
    }
  },
}] };
