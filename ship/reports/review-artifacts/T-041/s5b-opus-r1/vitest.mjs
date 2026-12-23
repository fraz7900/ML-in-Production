// SIDE=base|head [MUTANT=<name>] vitest run --config <this file> <tests>. Breakages are applied in memory only.
const D = "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/data/t041-s5b-opus-r1b";
const E = "rooms/eligibility.ts", P = "rooms/mint-precheck.ts", R = "rooms/routes.ts", C = "calls/routes.ts";
const mutants = {
  practiceOnly: [P, "  refuseEndedCall(call);", "  if (call.kind === \"practice\") refuseEndedCall(call);"],
  noEarly: [P, "  refuseEndedCall(call);", ""],
  noLockedRefusal: [R, "if (fresh.kind === \"friend\") refuseEndedCall(fresh);", ""],
  acceptNamesReason: [C, "new HttpError(409, \"not_accepted\", true, reason)", "new HttpError(409, reason, true)"],
  acceptConflict: [C, "new HttpError(409, \"not_accepted\", true, reason)", "new HttpError(409, \"conflict\", true, reason)"],
  acceptLogLost: [C, "new HttpError(409, \"not_accepted\", true, reason)", "new HttpError(409, \"not_accepted\", true)"],
  acceptHidesQuiet: [C, "reason === \"receiving_off\" || reason === \"quiet_hours\"", "reason === \"receiving_off\""],
  tokenNamesReason: [E, "new HttpError(403, \"not_accepted\", true, reason)", "new HttpError(403, reason, true)"],
  tokenLogLost: [E, "new HttpError(403, \"not_accepted\", true, reason)", "new HttpError(403, \"not_accepted\", true)"],
  anySuspension: [E, " && requester.status !== \"active\"", ""],
  ownSuspensionHidden: [E, "kind === \"friend\" && reason === \"suspended\" && requester.status !== \"active\"", "false"],
  fixLive: [R, "const { call, accounts, friendship, now } = await lockCall(db, id, me);", "const locked = await lockCall(db, id, me, true); if (!locked) return { outdated: true as const }; const { call, accounts, friendship, now } = locked;"],
  lateEarly: [P, "  refuseEndedCall(call);\n", "  await one(db, \"SELECT 1 FROM calls WHERE id = $1\", [callId]); refuseEndedCall(call);\n"],
  commitLost: [E, "throw new HttpError(403, \"ring_expired\", true)", "throw new HttpError(403, \"ring_expired\")"],
  ranOutHidden: [E, "if (call.kind === \"friend\" && call.state === \"expired\") throw new HttpError(403, \"ring_expired\", true);", ""],
};
const name = process.env.MUTANT;
const plugins = [];
if (name) {
  const [file, from, to] = mutants[name];
  plugins.push({ name: "mutant", enforce: "pre", transform(code, id) {
    if (!id.split("?")[0].endsWith(`/src/${file}`)) return undefined;
    if (code.split(from).length !== 2) throw new Error(`mutant ${name}: text not found once`);
    console.log(`MUTANT ${name} applied`);
    return { code: code.replace(from, () => to), map: null };
  } });
}
export default {
  root: `${D}/${process.env.SIDE}/projects/yaarian/services/backend`,
  cacheDir: `${D}/cache-${process.env.SIDE}-${name ?? "plain"}`,
  plugins,
  test: { fsModuleCache: false, include: ["src/**/*.test.ts"], maxWorkers: 1, testTimeout: 15000, hookTimeout: 15000 },
};
