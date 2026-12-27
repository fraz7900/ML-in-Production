// In memory only: repeats "wait for one row" and says what a parked request waited for when it was first seen waiting.
export default {
  test: { testTimeout: 15000, hookTimeout: 15000 },
  plugins: [{
    name: "tuple",
    enforce: "pre",
    transform(source, id) {
      if (!id.endsWith("/src/talk/block-closing.test.ts")) return;
      const change = (text, from, to) => {
        if (text.split(from).length !== 2) throw Error("source drift: " + from);
        return text.replace(from, () => to);
      };
      process.stderr.write("LOADED tuple\n");
      let out = change(source, "      return (await waitingFor(as)).length > 0;", `
      const seen = await waitingFor(as);
      if (seen.length > 0) {
        const more = (await run(\`SELECT l.locktype, l.relation::regclass::text AS rel, l.classid, l.objid, l.objsubid, l.mode, left(a.query, 90) AS q
          FROM pg_locks l JOIN pg_stat_activity a USING (pid) WHERE NOT l.granted AND a.application_name = $1\`, as.appName)).rows;
        process.stderr.write("PARK " + as.name + " first=" + seen.join("+") + " then=" + JSON.stringify(more) + "\\n");
      }
      return seen.length > 0;`);
      out = change(out, "it.each(ENDERS.flatMap((by) => [[by, \"create\"], [by, \"ender\"]] as const))(",
        "it.each(Array.from({ length: 12 }, () => ENDERS.flatMap((by) => [[by, \"create\"], [by, \"ender\"]] as const)).flat())(");
      return out;
    },
  }],
};
