export default {
  cacheDir: "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/data/t041-s5a-astra-r1/cache",
  plugins: [{
    name: "omit-late-close-room",
    enforce: "pre",
    transform(source, id) {
      if (!id.endsWith("/src/calls/end.ts")) return
      const changed = source.replace("fresh, await dbNow(db), closeRoom)", "fresh, await dbNow(db))")
      if (changed === source) throw Error("missed replacement")
      console.log("Omitted closeRoom on second expiry")
      return changed
    }
  }]
}
