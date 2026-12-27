const mode = process.env.DRESS_FIX3_TUPLE;
const replace = (source, from, to) => {
  if (source.split(from).length !== 2) throw new Error(`source drift: ${from}`);
  return source.replace(from, () => to);
};
const wrongWaits = {
  "accept-beside": [`    const saying = await park("yes", yes(b!, id), "transactionid");`, `role("wrong_kind")`],
  end: [`    const acting = await parkFor(role, () => act(a!, id, "cancel", role), "transactionid");`, `s.role("wrong_kind")`],
  routes: [`    const sweep = await holder([["UPDATE talk_requests SET status = 'expired', closed_at = now() WHERE id = $1", [old]]]);`, `s.role("wrong_kind")`],
};

export default {
  plugins: [{ name: "dress-fix3-tuple", enforce: "pre", transform(source, id) {
    if (["transient", "block-closing"].includes(mode) && id.endsWith("/src/talk/block-closing.test.ts")) {
      source = replace(source, '      const ender = await end(by, c!, a!, ends);', `      const ender = await end(by, c!, a!, ends);
      ${mode === "transient" ? "const temporary = " : ""}await s.hold(role("temporary"), [[
        "SELECT pg_advisory_xact_lock(0, lock_seq) FROM accounts WHERE id = $1", [b!.accountId],
      ]]);
      ${mode === "transient" ? "releaseAfterObservation = temporary.release;" : 'process.stderr.write("tuple_loaded=block-closing\\n");'}`);
      if (mode !== "transient") return source;
      source = replace(source, '  const waitingFor = async (as: Role) => (await run(', `  let releaseAfterObservation: (() => Promise<void>) | undefined;
  const waitingFor = async (as: Role) => {
    const waits = (await run(`);
      source = replace(source, 'as.appName)).rows.map((row) => row.locktype as string);', `as.appName)).rows.map((row) => row.locktype as string);
    if (as.name === "ask" && releaseAfterObservation && waits.includes("advisory")) {
      const release = releaseAfterObservation;
      releaseAfterObservation = undefined;
      await release();
      process.stderr.write("real_wait=advisory released=account_key_B\\n");
    }
    return waits;
  };`);
      process.stderr.write("tuple_loaded=transient\n");
      return source;
    }
    if (mode in wrongWaits && id.endsWith(`/src/talk/${mode}.test.ts`)) {
      const [anchor, role] = wrongWaits[mode];
      return replace(source, anchor, `    await s.hold(${role}, [[
      "SELECT pg_advisory_xact_lock(0, lock_seq) FROM accounts WHERE id = $1", [b!.accountId],
    ]]);
    process.stderr.write("tuple_loaded=${mode}\\n");
${anchor}`);
    }
  } }],
};
