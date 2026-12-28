const fault = process.env.T3_FAULT;

function swap(source, before, after) {
  if (source.split(before).length !== 2) throw Error(`source drift for ${fault}: ${before}`);
  return source.replace(before, () => after);
}

export default { plugins: [{
  name: "t3-erased-room-faults",
  enforce: "pre",
  transform(source, id) {
    let mutated = source;
    if (id.endsWith("/rooms/join-check.ts")) {
      if (fault === "webhook") mutated = swap(source, "r.id IS NOT NULL AS known", "false AS known");
      if (fault === "split") {
        const first = source.indexOf("function readRoomCall(");
        const last = source.indexOf("const sameGeneration", first);
        if (first < 0 || last < 0) throw Error("missing room lookup");
        mutated = source.slice(0, first) + `async function readRoomCall(db: Db, name: string) {
  const call = await readGeneration(db, name);
  const ref = await one(db, "SELECT 1 FROM call_refs WHERE id = $1", [name]);
  return call ? { ...call, known: !!ref } : { state: null, known: !!ref };
}

` + source.slice(last);
      }
      if (fault === "early") mutated = swap(source,
        '  if (row.kind === "room_started") return { outcome: "close_erased", roomName: row.room_name };',
        `  if (row.kind === "room_started") {
    await completeRow(db, row.event_id);
    return { outcome: "close_erased", roomName: row.room_name };
  }`);
      if (fault === "unknown") mutated = swap(source, "if (found.state === null && !found.known)", "if (false)");
      const order = "ORDER BY CASE WHEN work = 'remove' AND place < 10 THEN 0 WHEN work = 'check' AND place = 1 THEN 1 ELSE 2 END,\n    retry_at LIMIT 10";
      if (fault === "priority") mutated = swap(source, order, "ORDER BY retry_at LIMIT 10");
      if (fault === "fairness") mutated = swap(source, order, "ORDER BY (work = 'remove') DESC, retry_at LIMIT 10");
    }
    if (fault === "sweep" && id.endsWith("/rooms/sweep.ts")) {
      mutated = swap(source, "\n    UNION SELECT id FROM call_refs WHERE id = ANY($1)", "");
    }
    if (fault === "measure" && id.endsWith("/rooms/erased-call.test.ts")) {
      mutated = swap(source, '    fake.remove = async () => { order.push("remove"); present = false; };',
        `    const startedAt = performance.now();
    fake.remove = async () => {
      process.stderr.write("BACKLOG removal after " + Math.round(performance.now() - startedAt) + " ms in pass 1\\n");
      order.push("remove");
      present = false;
    };`);
    }
    if (mutated !== source) {
      process.stderr.write(`LOADED ${fault}: ${id}\n`);
      return mutated;
    }
  },
}] };
