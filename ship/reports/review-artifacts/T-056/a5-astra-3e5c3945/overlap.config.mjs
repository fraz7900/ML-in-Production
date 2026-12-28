// Select the two tests only. Hold the existing idle connection long enough for the other worker to observe it.
export default {
  plugins: [{
    name: "astra-overlap", enforce: "pre",
    transform(code, id) {
      const pair = id.endsWith("/src/files-switch.test.ts") ?
        ["expect(files.idleCount).toBe(1);", 'console.log("HELD", own.pid); await new Promise(done=>setTimeout(done, 5000));'] :
        id.endsWith("/src/files-off.test.ts") ?
        ["const names = (await suite.pool.query", `await expect.poll(async () => {
          const result = await suite.pool.query("SELECT pid FROM pg_stat_activity WHERE datname=current_database() AND application_name='yaarian_files'");
          if(result.rows.length) console.log("OBSERVED", result.rows[0].pid);
          return result.rows.length;
        }, {timeout: 10000}).toBe(1);`] : null;
      if (!pair) return;
      const [needle, wait] = pair;
      if(code.split(needle).length!==2) throw Error("source drift");
      console.log("LOADED overlap", id);
      return code.replace(needle, () => needle.startsWith("expect") ? needle+wait : wait+needle);
    }
  }]
};
