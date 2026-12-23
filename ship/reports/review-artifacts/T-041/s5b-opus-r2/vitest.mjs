// SIDE=head|prev|pre5a [SPY_OUT=file] [MUTANT=name] vitest run --config <this file> <tests>. Changes are made in memory only.
const D = "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/data/t041-s5b-opus-r2";
const R = "rooms/routes.ts";
const mutants = {
  undoFix: [R, "await lockCall(db, id, me, true)", "(await lockCall(db, id, me))"],
  // A refused restart that would answer at once instead of reading again.
  noLiveBecomes503: [R, "if (!locked) return { outdated: true as const };", "if (!locked) throw new HttpError(503, \"internal\");"],
  noLockedRefusal: [R, "if (fresh.kind === \"friend\") refuseEndedCall(fresh);", ""],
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
  test: { fsModuleCache: false, include: ["src/**/*.test.ts"], maxWorkers: 1, testTimeout: 20000, hookTimeout: 20000,
    setupFiles: process.env.SPY_OUT ? [`${D}/spy.mjs`] : [] },
};
