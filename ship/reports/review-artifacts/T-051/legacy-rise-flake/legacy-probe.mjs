// In memory only. MODE: plain | forced | forced-fix | forced-fix-mutant | plain-fix-mutant
const mode = process.env.MODE;
const one = (s, a, b) => { if (s.split(a).length !== 2) throw Error("drift " + a); return s.replace(a, () => b); };
const call = "      return (originalQuery as (...args: unknown[]) => unknown).apply(this, queryArgs) as never;";
export default { test: { testTimeout: 90000, hookTimeout: 20000 }, plugins: [{ name: "probe", enforce: "pre", transform(src, id) {
  if (id.endsWith("/src/consent-legacy-rise-stamps.test.ts")) {
    if (mode.startsWith("forced")) {
      // The rise is still on its connection while the call-settings request takes another one and gives it back later.
      src = one(src, call, `      if (text.includes("write_stamp") && authorizerClients.has(this)) await new Promise(r => setTimeout(r, 150));
      if (/UPDATE accounts/.test(text) && /quiet_hours/.test(text)) { console.error("PROBE settings held"); await new Promise(r => setTimeout(r, 500)); }
` + call);
    }
    if (mode.includes("fix")) src = one(src, "} else if (authorizerClients.has(this) && text.includes(\"FROM sessions\")) {", "} else if (dispatcherClients.has(this) && text.includes(\"FROM sessions\")) {");
    src = one(src, "      expect(sqlSeen).toHaveLength(1);", "      console.error(\"PROBE seen\", JSON.stringify(sqlSeen.map(s => s.replace(/\\s+/g, \" \").slice(0, 70))));\n      expect(sqlSeen).toHaveLength(1);");
    return src + `\nconsole.error("TEST LOADED ${mode}");`;
  }
  if (id.endsWith("/src/consent/notice.ts") && mode.endsWith("mutant")) {
    return one(src, "    const current = await readNotice(fresh, row.id);\n    if (!current || !mutualAndLive(current) || !sameStamps",
      "    await fresh.query(\"SELECT write_stamp FROM consent_owners WHERE friendship_id = $1\", [row.id]);\n    const current = await readNotice(fresh, row.id);\n    if (!current || !mutualAndLive(current) || !sameStamps") + "\nconsole.error(\"MUTANT LOADED\");";
  }
} }] };
